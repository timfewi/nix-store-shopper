import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, symlinkSync, rmSync } from 'node:fs'
import { restrict } from '../build/lib/tools/files.mjs'
import { createEditTool } from '../build/lib/pi/dist/core/tools/index.js'

test('shopper reserves panes for interactive local or offline sessions', () => {
  for (const [args, reason] of [
    [[], /require a terminal/],
    [['remote'], /Usage/],
    [['offline', '--edit'], /Usage/],
  ]) {
    const run = spawnSync('build/shopper', ['panes', ...args], { encoding: 'utf8' })
    assert.equal(run.status, 2)
    assert.match(run.stderr, reason)
  }
})

test('two turns use Pi read tools and report separate usage without live credentials', () => {
  for (const flags of [[], ['--plain']]) {
    const run = spawnSync('build/nix-store-shopper', ['chat', 'offline', ...flags, 'README.md'], {
      input: 'First\nSecond\n/quit\n', encoding: 'utf8', timeout: 15000,
    })
    assert.equal(run.status, 0, run.stderr)
    assert.match(run.stdout, /Offline turn 2/)
    const records = run.stderr.trim().split('\n').map(line => JSON.parse(line.slice('MEASURE '.length)))
    assert.equal(records.length, 2)
    for (const record of records) {
      assert.equal(record.modelCompleted, true)
      assert.equal(record.toolFailures, 0)
      assert.deepEqual(record.tools, ['host/read'])
      assert.equal(record.baseline, flags.length > 0)
      assert.equal(record.estimatedUSD, null)
    }
  }
})

test('bridge reports failed turns at EOF and only receives selected credentials', t => {
  const dir = mkdtempSync('build/bridge-test-')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cli = dir + '/nix-store-shopper'
  copyFileSync('build/nix-store-shopper', cli)
  mkdirSync(dir + '/lib')
  symlinkSync(process.execPath, dir + '/lib/node')
  writeFileSync(dir + '/lib/agent.mjs', `
    import { createInterface } from 'node:readline'
    const names = Object.keys(process.env).filter(key => key.endsWith('_TOKEN') || key.endsWith('_API_KEY')).sort()
    let ready = false
    for await (const line of createInterface({ input: process.stdin })) {
      if (!ready) {
        console.log(JSON.stringify({ ok: true, more: false, text: 'Ready ' + names.join(',') }))
        ready = true
      } else {
        if (JSON.parse(line) === 'stream') {
          const parts = ['first', ' second', ' last'].map((text, i) =>
            JSON.stringify({ ok: true, text, more: i < 2 }))
          console.log(parts.join('\\n'))
          continue
        }
        const ok = JSON.parse(line) === 'success'
        console.log(JSON.stringify({ ok, more: false, text: ok ? 'Error: sample text' : 'failed turn' }))
        if (!ok) break
      }
    }
  `)
  const env = { PATH: process.env.PATH, SPRITE_TOKEN: 'test', FLY_API_TOKEN: 'test',
    FLY_ACCESS_TOKEN: 'test', OPENAI_API_KEY: 'test', ANTHROPIC_API_KEY: 'test' }
  const invoke = (args, input) => spawnSync(cli, ['chat', ...args, '--plain'], {
    env, input, encoding: 'utf8', timeout: 5000,
  })
  const failure = invoke(['offline'], 'fail\n')
  assert.equal(failure.status, 1)
  assert.equal(failure.stdout, 'Ready \n')
  assert.match(failure.stderr, /failed turn/)
  const success = invoke(['claude-test', '--fly'], 'success\n')
  assert.equal(success.status, 0, success.stderr)
  assert.equal(success.stdout, 'Ready ANTHROPIC_API_KEY,SPRITE_TOKEN\nError: sample text\n')
  assert.equal(invoke(['example'], '').stdout, 'Ready OPENAI_API_KEY\n')
  const local = invoke(['local'], 'stream\n')
  assert.equal(local.status, 0, local.stderr)
  assert.equal(local.stdout, 'Ready \nfirst second last\n')
})

test('real Pi edits are limited to explicitly selected files', async t => {
  const dir = mkdtempSync('build/edit-test-')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = dir + '/example.txt'
  const link = dir + '/alias.txt'
  writeFileSync(file, 'original\n')
  symlinkSync('example.txt', link)
  const edit = restrict(createEditTool(process.cwd()), [file, link])
  const apply = path => edit.execute('trial', { path, edits: [{ oldText: 'original', newText: 'changed' }] })
  await assert.rejects(apply('README.md'), /outside/)
  await assert.rejects(apply(link), /symlinks/)
  await apply(file)
  assert.equal(readFileSync(file, 'utf8'), 'changed\n')
})

test('Fly.io topics use fixed read-only commands and filter unrelated names', async () => {
  const { flyTool } = await import('../build/lib/tools/fly.mjs')
  const seen = []
  const tool = flyTool(args => {
    seen.push(args)
    return 'unrelated\nnix-store-shopper-lab\n'
  })
  await assert.rejects(tool.execute('test', { topic: 'sprites destroy' }), /Unsupported/)
  await tool.execute('test', { topic: 'sprites exec' })
  const names = await tool.execute('test', { topic: 'project-sprites' })
  assert.equal(names.content[0].text, '["nix-store-shopper-lab"]')
  assert.deepEqual(seen, [
    ['sprites', 'exec', '--help'],
    ['sprites', 'list', '--org', process.env.FLY_ORG || 'personal', '--prefix', 'nix-store-shopper-', '--quiet'],
  ])
  const help = await flyTool().execute('test', { topic: 'sprites' })
  assert.match(help.content[0].text, /flyctl sprites/)
})
