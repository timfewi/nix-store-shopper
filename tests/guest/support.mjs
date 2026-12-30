import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { seedProject } from '../../build/lib/shell.mjs'

export const shopper = resolve('build/shopper')
export const check = 'test "$(cat value)" = good'

export const hits = [
  '@derive(std.Json)',
  'pub struct Hit { line: u64, text: str }',
  'pub fn hits(text: str, needle: str) -> Vec<Hit> {',
  '    let found: Vec<Hit> = []',
  '    let number: u64 = 0',
  '    for line in text.split("\\n") {',
  '        number += 1',
  '        if line.contains(needle) { found.push(Hit { line: number, text: line.clone() }) }',
  '    }',
  '    found',
  '}',
  'test "hits count lines" { assert hits("a\\nerror b", "error")[0].line == 2 }',
].join('\n')

export const cells = bash => (command, code, seconds = 60) => bash(`cell ${command} <<'END'\n${code}\nEND`, { seconds })

export const nixCells = bash => async code => (await bash(`nixr <<'END'\n${code}\nEND`)).text.replace(/\[exit (\d+) · .*/, '[$1]')

export function project(t, files = { value: 'bad\n', '.gitignore': 'secret\n' }) {
  const root = resolve(mkdtempSync('build/guest-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const directory = join(root, 'project')
  mkdirSync(directory)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, name)), { recursive: true })
    writeFileSync(join(directory, name), text)
  }
  execFileSync('git', ['init', '--quiet'], { cwd: directory })
  execFileSync('git', ['add', '--all'], { cwd: directory })
  return { root, directory }
}

/** A process can end while its children are read. It has none then. */
export function descendants(pid) {
  const path = `/proc/${pid}/task/${pid}/children`
  const children = existsSync(path) ? readFileSync(path, 'utf8').split(' ').filter(Boolean).map(Number) : []
  return children.flatMap(child => [child, ...descendants(child)])
}

export function running(pid) {
  return existsSync(`/proc/${pid}`) && !/^State:\tZ/m.test(readFileSync(`/proc/${pid}/status`, 'utf8'))
}

export async function kernel(t, command = check) {
  const { root, directory } = project(t)
  const session = join(root, 'session-test')
  mkdirSync(join(session, 'context/modules'), { recursive: true })
  mkdirSync(join(session, 'seed'))
  writeFileSync(join(session, 'owner'), String(process.pid))
  seedProject(directory, join(session, 'seed'))
  const child = spawn(shopper, ['kernel', session, command], { stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = new Promise(done => child.once('close', done))
  t.after(async () => { child.stdin.end(); await closed })
  const frames = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const receive = async () => JSON.parse((await frames.next()).value)
  const prompts = []
  async function send(op, text = '', options = {}) {
    child.stdin.write(JSON.stringify({ op, text, seconds: 60, limit: 2000, ...options }) + '\n')
    for (;;) {
      const report = await receive()
      if (report.kind !== 'ask') return report
      prompts.push(report.text)
      child.stdin.write(JSON.stringify({ op: 'answer', text: 'answer ' + prompts.length, code: 0 }) + '\n')
    }
  }
  const { tree } = await receive()
  await send('turn')
  return { child, directory, session, prompts, send, tree, bash: (text, options) => send('bash', text, options) }
}

export function chat(root, directory, cli, args, input, env = {}) {
  return spawnSync(cli, ['chat', ...args], {
    cwd: directory, input, encoding: 'utf8', timeout: 45000,
    env: { PATH: process.env.PATH, HOME: root, XDG_STATE_HOME: join(root, 'state'), ...env },
  })
}
