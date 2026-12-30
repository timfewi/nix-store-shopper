import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'

const file = 'cli/package.blood'
const version = readFileSync(file, 'utf8').match(/toolchain:\s*"([^"]+)"/)[1]
const prompts = [
  'Use the read tool on cli/package.blood. What value is set for toolchain? Answer only with the version.',
  'What is 4+4? Reply with just the number.',
]

async function trial() {
  const started = performance.now()
  const child = spawn('build/nix-store-shopper', ['chat', 'local', file])
  let stdout = '', stderr = '', readyMs
  child.stdout.setEncoding('utf8').on('data', chunk => {
    stdout += chunk
    if (stdout.includes('\n')) readyMs ??= Math.round(performance.now() - started)
  })
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
  child.stdin.on('error', error => { if (error.code !== 'EPIPE') throw error })
  child.stdin.end(prompts.join('\n') + '\n/quit\n')
  const [code] = await once(child, 'close')
  const turns = stderr.split('\n').filter(line => line.startsWith('MEASURE '))
    .map(line => JSON.parse(line.slice(8)))
  const [, answer, followup] = stdout.trim().split('\n')
  const ok = code === 0 && turns.length === 2 && turns.every(t => t.modelCompleted && !t.toolFailures)
    && turns[0].tools.join(',') === 'host/read' && turns[1].tools.length === 0
    && answer?.trim() === '[read] ' + version && followup?.trim() === '8'
  return { ok, readyMs, turns, wallMs: Math.round(performance.now() - started) }
}

const trials = []
for (let run = 1; run <= 3; run++) {
  const result = await trial()
  trials.push(result)
  console.log(JSON.stringify({ run, ...result }))
}
const passed = trials.filter(t => t.ok).length
const totalMs = trials.reduce((sum, t) => sum + t.wallMs, 0)
console.log(JSON.stringify({ passed, trials: trials.length, totalMs,
  msPerSuccess: passed ? Math.round(totalMs / passed) : null }))
if (passed !== trials.length) process.exitCode = 1
