import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { availableParallelism, homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { Agent as SocketAgent, fetch } from 'undici'
import { normalizeContext } from '@earendil-works/pi-ai'
import { stream } from '@earendil-works/pi-ai/api/openai-completions'

const model = {
  id: 'local', name: 'Local GGUF', provider: 'llama.cpp', api: 'openai-completions',
  baseUrl: 'http://localhost/v1', reasoning: false, input: ['text'],
  contextWindow: 8192, maxTokens: 512,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  compat: { supportsStore: false, supportsDeveloperRole: false, maxTokensField: 'max_tokens' },
}

export function localConfig(env, available = availableParallelism()) {
  const data = env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  const path = resolve(env.SHOPPER_MODEL || join(data, 'nix-store-shopper', 'model.gguf'))
  const threads = Number(env.SHOPPER_THREADS ?? Math.min(6, available))
  if (!Number.isInteger(threads) || threads < 1 || threads > available) {
    throw new Error('SHOPPER_THREADS must be between 1 and ' + available)
  }
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('Local model missing. Set SHOPPER_MODEL to a trusted GGUF file.')
  }
  return { path, threads }
}

// A private socket keeps both inference and the server lifecycle local to this chat.
export async function startLocal() {
  const { path, threads } = localConfig(process.env)
  const server = fileURLToPath(new URL('../llama-server', import.meta.url))
  const dir = mkdtempSync(join(process.env.XDG_RUNTIME_DIR || tmpdir(), 'shopper-'))
  const socketPath = join(dir, 'llama.sock')
  const dispatcher = new SocketAgent({ socketPath, connections: 1 })
  const child = spawn(server, [
    '--model', path, '--alias', model.id, '--host', socketPath,
    '--offline', '--no-webui', '--no-agent', '--jinja', '--reasoning', 'off',
    '--ctx-size', String(model.contextWindow), '--parallel', '1',
    '--threads', String(threads), '--ubatch-size', '16', '--cache-ram', '64',
    '--cache-prompt', '--no-warmup',
  ], {
    env: { OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  const closed = new Promise(resolve => child.once('close', resolve))
  function stop() {
    child.kill('SIGTERM')
  }
  function discard() {
    child.kill('SIGKILL')
    rmSync(dir, { recursive: true, force: true })
  }
  process.once('exit', discard)
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  process.stdin.once('end', stop)

  async function close() {
    stop()
    const kill = setTimeout(() => child.kill('SIGKILL'), 1500)
    await closed
    clearTimeout(kill)
    await dispatcher.destroy()
    process.off('exit', discard)
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    process.stdin.off('end', stop)
    rmSync(dir, { recursive: true, force: true })
  }

  try {
    await new Promise((resolve, reject) => {
      const fail = () => reject(new Error('Local llama-server failed to start. Check the GGUF and available memory.'))
      const timer = setTimeout(fail, 30000)
      child.once('error', fail)
      child.once('close', () => { clearTimeout(timer); fail() })
      const log = createInterface({ input: child.stderr })
      log.on('line', line => {
        if (line.includes('listening on unix://')) {
          clearTimeout(timer)
          resolve()
        }
      })
    })
  } catch (error) {
    await close()
    throw error
  }

  return {
    model, close,
    streamFn(current, context, options) {
      return stream(current, normalizeContext(context), {
        ...options, apiKey: 'local', temperature: 0, maxTokens: model.maxTokens, maxRetries: 0,
        fetch: (url, init) => fetch(url, { ...init, dispatcher, redirect: 'error' }),
      })
    },
  }
}
