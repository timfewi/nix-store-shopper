import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { Type } from 'typebox'
import { helperEnvironment } from './evidence.mjs'

export function summarizeInputs(text) {
  if (text.length <= 4096) return text
  const notice = '[Truncated flake inputs. Omitted pins may exist. Check the full flake.lock.]'
  const limit = 4096 - notice.length - 1
  const boundary = text.lastIndexOf('\n\n', limit)
  const end = boundary > 0 ? boundary : text.lastIndexOf('\n', limit)
  return end > 0 ? text.slice(0, end) + '\n' + notice : notice
}

// A single, fixed MCP operation. The model cannot select a path or a command.
export async function lockedInputs() {
  const command = fileURLToPath(new URL('../mcp-nixos', import.meta.url))
  const child = spawn(command, [], {
    env: helperEnvironment(process.env), stdio: ['pipe', 'pipe', 'ignore'],
  })
  const lines = createInterface({ input: child.stdout })
  const closed = new Promise(resolve => child.once('close', resolve))
  child.on('error', () => lines.close())
  child.stdin.on('error', () => lines.close())
  const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
  function send(message) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }
  try {
    send({ id: 1, method: 'initialize', params: {
      protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: 'nix-store-shopper', version: '0.1.0' },
    } })
    for await (const line of lines) {
      const { id, result, error } = JSON.parse(line)
      if (error || result?.isError) break
      if (id === 1) {
        send({ method: 'notifications/initialized' })
        send({ id: 2, method: 'tools/call', params: {
          name: 'nix', arguments: { action: 'flake-inputs', type: 'lock', flake_dir: '.' },
        } })
      }
      if (id === 2) {
        const text = result.content.filter(p => p.type === 'text').map(p => p.text).join('\n')
        if (text) return summarizeInputs(text)
        break
      }
    }
    throw new Error('Unable to read locked inputs with mcp-nixos. Check flake.lock.')
  } finally {
    lines.close()
    child.stdin.end()
    child.kill()
    await closed
    clearTimeout(timer)
  }
}

export function nixTool() {
  return {
    name: 'nix_inputs', label: 'Nix inputs',
    description: 'Read locked flake inputs for this checkout using the Rust NixOS MCP server.',
    parameters: Type.Object({}, { additionalProperties: false }),
    async execute() {
      return { content: [{ type: 'text', text: await lockedInputs() }], details: {} }
    },
  }
}
