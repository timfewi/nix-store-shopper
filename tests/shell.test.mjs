import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openShell, seedProject, selectGuest } from '../build/lib/shell.mjs'

const fixture = readFileSync(new URL('./fixtures/shell-kernel.mjs', import.meta.url), 'utf8')

function project(t, name = 'project') {
  const root = mkdtempSync(join(tmpdir(), 'shopper-shell-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const directory = join(root, name)
  mkdirSync(join(directory, 'nested'), { recursive: true })
  for (const name of ['kept', 'edited', 'deleted', 'nested/tracked file']) writeFileSync(join(directory, name), 'old\n')
  writeFileSync(join(directory, '.gitignore'), 'ignored\n')
  symlinkSync('/outside/target', join(directory, 'link'))
  execFileSync('git', ['init', '--quiet'], { cwd: directory })
  execFileSync('git', ['add', '--all'], { cwd: directory })
  return { root, directory }
}

async function open(t, check, options = {}) {
  const { root, directory } = project(t, options.start ? 'my project' : 'project')
  const stub = join(root, 'kernel.mjs')
  writeFileSync(stub, '#!' + process.execPath + '\n' + fixture)
  chmodSync(stub, 0o700)
  const previous = { cwd: process.cwd(), state: process.env.XDG_STATE_HOME }
  mkdirSync(join(directory, options.start ?? ''), { recursive: true })
  process.chdir(join(directory, options.start ?? ''))
  process.env.XDG_STATE_HOME = join(root, 'state')
  process.env.SHOPPER_KERNEL = stub
  for (const [name, source] of Object.entries(options.library ?? {})) {
    mkdirSync(join(root, 'state/nix-store-shopper/library'), { recursive: true })
    writeFileSync(join(root, 'state/nix-store-shopper/library', name + '.blood'), source)
  }
  let shell
  t.after(async () => {
    await shell?.close()
    process.chdir(previous.cwd)
    delete process.env.SHOPPER_KERNEL
    if (previous.state === undefined) delete process.env.XDG_STATE_HOME
    else process.env.XDG_STATE_HOME = previous.state
  })
  shell = await openShell({ check, budget: 'budget', memory: false, limit: 100, ask: async () => ({ text: 'reply', code: 0 }), ...options })
  const run = async (name, args = {}) => {
    const result = await shell.tools.find(tool => tool.name === name).execute('id', args)
    return result.content[0].text
  }
  return { shell, directory, state: join(root, 'state/nix-store-shopper'), bash: command => run('bash', { command }), run }
}

test('a check needs the shell and an explicit command', () => {
  assert.deepEqual(selectGuest(['--shell', '--check', 'just check', 'file']), { options: ['--shell', 'file'], check: 'just check', blood: false })
  assert.deepEqual(selectGuest(['--shell']), { options: ['--shell'], check: '', blood: false })
  assert.deepEqual(selectGuest(['--memory', '--blood']), { options: ['--shell', '--memory'], check: '', blood: true })
  assert.throws(() => selectGuest(['--blood', '--edit']), /without --edit or --fly/)
  for (const tool of ['--edit', '--fly']) assert.throws(() => selectGuest(['--shell', tool]), /without --edit or --fly/)
  assert.deepEqual(selectGuest(['--edit', 'file']).options, ['--edit', 'file'])
  for (const bad of [['--check', 'x'], ['--shell', '--check'], ['--check', '--shell']]) {
    assert.throws(() => selectGuest(bad), /with --check COMMAND/)
  }
})

test('the seed holds current tracked files and never untracked or ignored ones', t => {
  const { root, directory } = project(t)
  writeFileSync(join(directory, 'edited'), 'new\n')
  rmSync(join(directory, 'deleted'))
  writeFileSync(join(directory, 'untracked'), 'private\n')
  writeFileSync(join(directory, 'ignored'), 'secret\n')
  const target = Buffer.from([0x2f, 0xff])
  rmSync(join(directory, 'link'))
  symlinkSync(target, join(directory, 'link'))
  const seed = join(root, 'seed')
  mkdirSync(seed)
  const { untracked } = seedProject(join(directory, 'nested'), seed)
  assert.equal(untracked, 1)
  assert.deepEqual(readdirSync(seed).sort(), ['.gitignore', 'edited', 'kept', 'link', 'nested'])
  assert.equal(readFileSync(join(seed, 'edited'), 'utf8'), 'new\n')
  assert.ok(lstatSync(join(seed, 'link')).isSymbolicLink())
  assert.deepEqual(readlinkSync(join(seed, 'link'), 'buffer'), target)
  assert.throws(() => seedProject('/', seed), /needs a Git checkout/)

  const outside = join(root, 'outside')
  mkdirSync(outside)
  writeFileSync(join(outside, 'tracked file'), 'private\n')
  rmSync(join(directory, 'nested'), { recursive: true })
  symlinkSync(outside, join(directory, 'nested'))
  rmSync(join(directory, 'kept'))
  execFileSync('mkfifo', [join(directory, 'kept')])
  const replaced = join(root, 'replaced')
  mkdirSync(replaced)
  seedProject(directory, replaced)
  assert.deepEqual(readdirSync(replaced).sort(), ['.gitignore', 'edited', 'link'])
})

test('file names that are not UTF-8 cannot select a different file', t => {
  const { root, directory } = project(t)
  writeFileSync(Buffer.concat([Buffer.from(directory + '/name'), Buffer.from([0xff])]), 'tracked\n')
  execFileSync('git', ['add', '--all'], { cwd: directory })
  writeFileSync(join(directory, 'name\uFFFD'), 'private\n')
  assert.throws(() => seedProject(directory, join(root, 'seed')), /only UTF-8 file names/)
})

test('failed later edits never replace or hide an accepted patch', async t => {
  const { shell, state, bash, run } = await open(t, 'good')
  await shell.begin('message')
  await bash('good one')
  assert.match(await run('check'), /check run 1/)
  await bash('broken')
  const outcome = await shell.finish()
  assert.match(outcome, /^check run 2\nThe latest edits did not pass the check and were left out\.\nPatch · check passed · value · git -C \S+ apply/)
  const path = /git -C \S+ apply (\S+)$/.exec(outcome)[1]
  assert.match(readFileSync(path, 'utf8'), /good one/)
  assert.equal(await shell.finish(), 'The latest edits did not pass the check and were left out.')
  await run('rollback')
  assert.equal(await shell.finish(), '')
  await bash('good two')
  assert.match(await shell.finish(), /^Patch · check passed/)
  assert.match(readFileSync(path, 'utf8'), /good one/)
  assert.equal(readdirSync(join(state, 'patches')).length, 2)
  await shell.close()
  assert.deepEqual(readdirSync(state).sort(), ['library', 'patches'])
})

test('a check that could not run is repeated in the next turn', async t => {
  const { shell, bash } = await open(t, 'good')
  await bash('unlucky')
  assert.match(await shell.finish(), /^no check guest\nThe latest edits did not pass/)
  await shell.begin('next')
  assert.match(await shell.finish(), /^Patch · check passed/)
})

test('the apply command works from a subdirectory and a verdict only counts for its own tree', async t => {
  const { shell, directory, bash } = await open(t, 'good', { start: 'nested dir' })
  await bash('moving')
  assert.match(await shell.finish(), /^check run 1/)
  await bash('moving')
  assert.match(await shell.finish(), /^check run 2/)
  await bash('moved')
  assert.equal(await shell.finish(), 'The latest edits did not pass the check and were left out.')
  await bash('moving good one')
  const changed = await shell.finish()
  assert.match(changed, /^The workspace changed while the turn ended\. The patch holds the checked state\.\nPatch · check passed/)
  assert.doesNotMatch(changed, /left out/)
  await bash('good')
  const command = /(git -C '.*' apply \S+)$/.exec(await shell.finish())[1]
  assert.ok(command.startsWith("git -C '" + directory + "' apply "))
})

test('only modules that pass in a fresh guest are offered and the library is loaded at startup', async t => {
  const { shell, state, run } = await open(t, '', { library: { shared: 'fn shared() {}', 'Not a module': 'x' } })
  const [session] = readdirSync(state).filter(name => name.startsWith('session-'))
  const modules = () => readdirSync(join(state, session, 'context/modules')).sort()
  assert.deepEqual(modules(), ['shared.blood'])

  assert.match(await run('blood', { code: 'say("$$HOME")?' }), /^cell run <<'(CELL_\w+)'\nsay\("\$\$HOME"\)\?\n\1\n/)
  await run('define', { name: 'rejected', source: 'broken' })
  assert.deepEqual(modules(), ['shared.blood'])
  assert.equal(await shell.finish(), '')

  await run('define', { name: 'logs', source: 'fn hits() {}\ntest "hits" { }' })
  await run('define', { name: 'plain', source: 'fn plain() {}' })
  assert.deepEqual(modules(), ['logs.blood', 'plain.blood', 'shared.blood'])
  const offer = await shell.finish()
  assert.match(offer, /^Module · tests passed · logs · cp (\S+) \S+library\/\nModule · compiles, no tests · plain · cp /)
  assert.equal(readFileSync(/cp (\S+)/.exec(offer)[1], 'utf8'), 'fn hits() {}\ntest "hits" { }\n')
  assert.equal(await shell.finish(), '')

  await run('define', { name: 'later', source: 'unlucky' })
  assert.equal(await shell.finish(), 'Module · compiles, no tests · later · cp ' + join(state, 'modules', session.slice(-6), 'later.blood') + ' ' + join(state, 'library') + '/')
  await run('define', { name: 'spoofed', source: 'faked' })
  assert.match(await shell.finish(), /vetted 5(\n.*not offered\.)?$/)
  assert.deepEqual(readdirSync(join(state, 'library')).sort(), ['Not a module.blood', 'shared.blood'])
})

test('a lost guest or a stopped kernel still exports the accepted patch', async t => {
  const { shell, bash, run } = await open(t, 'good')
  await bash('good one')
  await run('check')
  await bash('unreadable')
  const outcome = await shell.finish()
  assert.match(outcome, /^snapshot failed\nThe latest edits did not pass the check and were left out\.\nPatch · check passed/)
  assert.match(readFileSync(/git -C \S+ apply (\S+)$/.exec(outcome)[1], 'utf8'), /good one/)
  await bash('good two')
  await run('check')
  await assert.rejects(bash('stop'), /kernel stopped/)
  assert.match(await shell.finish(), /^The shell kernel stopped\n[^]*Patch · check passed/)
})

test('without a check the patch is labelled and an undone edit exports nothing new', async t => {
  const { shell, bash, run } = await open(t, '')
  assert.deepEqual(shell.tools.map(tool => tool.name), ['bash', 'blood', 'define', 'rollback'])
  assert.equal(await shell.finish(), '')
  await bash('edit')
  const outcome = await shell.finish()
  assert.match(outcome, /^Patch · unchecked · value · git -C \S+ apply/)
  await run('rollback')
  assert.match(await shell.finish(), /matches the original again/)
  assert.ok(existsSync(/git -C \S+ apply (\S+)$/.exec(outcome)[1]))
})

test('sub-queries, refusals and unavailable memory reach the model as results', async t => {
  let fail
  const ask = async () => {
    if (fail) throw new Error('provider down')
    return { text: 'reply', code: 0 }
  }
  const { shell, bash } = await open(t, '', { memory: true, ask })
  fail = true
  assert.match(await bash('ask'), /^answered ask: provider down\n/)
  fail = false
  assert.match(await bash('ask'), /^answered reply\n\[9 steps, 9 sub-queries left\]$/)
  await assert.rejects(bash('refuse'), /No shell steps left/)
  await shell.begin('remember this')
  for (const expected of [/^\n/, /^\n/, /^\[Run 3 of the same command with unchanged output/]) {
    assert.match(await bash('repeat'), expected)
  }
  await shell.begin('again')
  assert.match(await bash('repeat'), /^\n/)
  assert.match(await bash('context'), /"available"/)
})
