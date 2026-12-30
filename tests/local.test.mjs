import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { localConfig } from '../build/lib/providers/local.mjs'
import { pagedRead } from '../build/lib/tools/files.mjs'
import { createReadTool } from '../build/lib/pi/dist/core/tools/index.js'
import { summarizeInputs } from '../build/lib/tools/nix.mjs'

test('a Pi continuation notice at the page boundary never skips source line 61', async t => {
  const dir = mkdtempSync('build/page-')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = dir + '/source.txt'
  const lines = Array.from({ length: 100 }, (_, i) => String(i + 1).padStart(67, 'x'))
  writeFileSync(path, lines.join('\n'))
  const tool = pagedRead(createReadTool(process.cwd()))
  const first = await tool.execute('first', { path })
  assert.equal(first.content[0].text, lines.slice(0, 60).join('\n') + '\n[next offset 61]')
  const next = await tool.execute('next', { path, offset: 61 })
  assert.equal(next.content[0].text, lines.slice(60).join('\n'))
})

test('long lock reports retain whole entries and disclose missing results', () => {
  const entry = 'Input: package\nLock revision: ' + 'a'.repeat(40)
  assert.equal(summarizeInputs(entry), entry)
  const full = Array(80).fill(entry).join('\n\n')
  const page = summarizeInputs(full)
  assert.ok(page.length <= 4096)
  assert.match(page, /a{40}\n\[Truncated flake inputs\./)
  assert.match(summarizeInputs('z'.repeat(6000)), /^\[Truncated flake inputs\./)
})

test('local threads respect the available CPU count and explicit limits', () => {
  const env = { SHOPPER_MODEL: 'README.md' }
  assert.equal(localConfig(env, 16).threads, 6)
  assert.equal(localConfig(env, 2).threads, 2)
  assert.equal(localConfig({ ...env, SHOPPER_THREADS: '3' }, 4).threads, 3)
  for (const value of ['0', '1.5', '-2', 'auto', '5']) {
    assert.throws(() => localConfig({ ...env, SHOPPER_THREADS: value }, 4), /SHOPPER_THREADS/)
  }
})

test('real Pi uses the private socket for tools and text and bounds repeated calls', t => {
  const dir = resolve(mkdtempSync('build/socket-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cli = dir + '/nix-store-shopper'
  copyFileSync('build/nix-store-shopper', cli)
  cpSync('bridge', dir + '/lib', { recursive: true })
  for (const name of ['node', 'pi', 'skills', 'node_modules']) {
    symlinkSync(resolve('build/lib', name), dir + '/lib/' + name)
  }
  const stub = readFileSync('tests/fixtures/model-server.mjs', 'utf8')
  writeFileSync(dir + '/lib/llama-server', '#!' + process.execPath + '\n' + stub, { mode: 0o700 })
  function run(message) {
    const result = spawnSync(cli, ['chat', 'local', '--plain', '--skill', 'blood', 'cli/package.blood'], {
      env: { PATH: process.env.PATH, XDG_RUNTIME_DIR: dir, SHOPPER_MODEL: 'README.md' },
      input: message + '\n/quit\n', encoding: 'utf8', timeout: 10000,
    })
    assert.deepEqual(readdirSync(dir).sort(), ['lib', 'nix-store-shopper'])
    return result
  }
  const answer = run('read')
  assert.equal(answer.status, 0, answer.stderr)
  assert.match(answer.stdout, /\[read\] socket verified\n$/)
  assert.match(answer.stderr, /"modelCalls":2/)
  const loop = run('loop')
  assert.equal(loop.status, 1)
  assert.match(loop.stderr, /"modelCalls":4/)
  assert.match(loop.stderr, /model call limit/)
})

test('local mode fails closed on missing and invalid models and cleans its socket', t => {
  const dir = resolve(mkdtempSync('build/runtime-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = dir + '/test.gguf'
  const run = () => spawnSync('build/nix-store-shopper', ['chat', 'local', '--plain'], {
    env: { PATH: process.env.PATH, XDG_RUNTIME_DIR: dir, SHOPPER_MODEL: file },
    input: '/quit\n', encoding: 'utf8', timeout: 10000,
  })
  const missing = run()
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /Local model missing/)
  writeFileSync(file, 'invalid')
  const invalid = run()
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /llama-server failed/)
  assert.deepEqual(readdirSync(dir), ['test.gguf'])
})

test('local reads cap both long files and single long lines', async () => {
  const read = pagedRead({
    execute(id, args) {
      assert.deepEqual(args, { path: 'example', offset: 61, limit: 60 })
      return { content: [{ type: 'text', text: 'a'.repeat(5000) }] }
    },
  })
  const result = await read.execute('test', { path: 'example', offset: 61, limit: 1000 })
  assert.equal(result.content[0].text, 'a'.repeat(4096) + '\n[long line truncated, next offset 62]')
  const lines = pagedRead({ execute: () => ({ content: [{ text: 'a\nb\n' + 'x'.repeat(4096) }] }) })
  const page = await lines.execute('test', { path: 'example', offset: 3 })
  assert.equal(page.content[0].text, 'a\nb\n[next offset 5]')
})
