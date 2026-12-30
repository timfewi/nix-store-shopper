import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { openShell, seedProject, selectGuest } from '../build/lib/shell.mjs'
import { sessionTools } from '../build/lib/tools/index.mjs'
import { selectEffort, subQuery } from '../build/lib/chat.mjs'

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
    writeFileSync(join(root, 'state/nix-store-shopper/library', name + '.blood'), source, { mode: options.readOnly ? 0o400 : 0o600 })
  }
  for (const name of options.abandoned ?? []) mkdirSync(join(root, 'state/nix-store-shopper', name), { recursive: true })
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

test('the thinking effort is a known level and stays apart from the other options', () => {
  assert.deepEqual(selectEffort(['--shell', '--effort', 'medium', 'file']), { options: ['--shell', 'file'], effort: 'medium' })
  assert.deepEqual(selectEffort(['--shell']), { options: ['--shell'] })
  for (const bad of [['--effort'], ['--effort', 'most'], ['--effort', '--shell']]) assert.throws(() => selectEffort(bad), /Use --effort with low/)
})

test('a check needs the shell and an explicit command', () => {
  assert.deepEqual(selectGuest(['--shell', '--check', 'just check', 'file']), { options: ['--shell', 'file'], check: 'just check', mode: '--shell' })
  assert.deepEqual(selectGuest(['--shell']), { options: ['--shell'], check: '', mode: '--shell' })
  for (const mode of ['--blood', '--nix-rlm']) {
    assert.deepEqual(selectGuest(['--memory', mode]), { options: ['--memory', '--shell'], check: '', mode })
    assert.throws(() => selectGuest([mode, '--edit']), /without --edit or --fly/)
    assert.throws(() => selectGuest([mode, '--shell']), /Choose one of --shell and/)
    assert.throws(() => selectGuest([mode, '--plain']), /--plain with --shell/)
  }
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
  const outcome = (await shell.finish()).text
  assert.match(outcome, /^check run 2\nThe latest edits did not pass the check and were left out\.\nPatch · check passed · value · git -C \S+ apply/)
  const path = /git -C \S+ apply (\S+)$/.exec(outcome)[1]
  assert.match(readFileSync(path, 'utf8'), /good one/)
  assert.equal((await shell.finish()).text, 'The latest edits did not pass the check and were left out.')
  await run('rollback')
  assert.equal((await shell.finish()).text, '')
  await bash('good two')
  assert.match((await shell.finish()).text, /^Patch · check passed/)
  assert.match(readFileSync(path, 'utf8'), /good one/)
  assert.equal(readdirSync(join(state, 'patches')).length, 2)
  await shell.close()
  assert.deepEqual(readdirSync(state).sort(), ['library', 'patches'])
})

test('a tree that passed and then failed the check is not exported as checked', async t => {
  const { shell, bash, run } = await open(t, 'good')
  await bash('good flaky')
  await run('check')
  await run('check')
  const outcome = await shell.finish()
  assert.equal(outcome.text, 'The latest edits did not pass the check and were left out.')
  assert.deepEqual([outcome.verificationPassed, outcome.patchExported], [false, false])
  await bash('broken')
  const later = await shell.finish()
  assert.match(later.text, /^check run 3\nThe latest edits did not pass the check and were left out\.$/)
  assert.deepEqual([later.verificationPassed, later.patchExported], [false, false])
})

test('a tree that failed and then passed is checked again after another one was accepted', async t => {
  const { shell, bash, run } = await open(t, 'good')
  await bash('good two')
  await run('check')
  await bash('good flaky')
  await run('check')
  await run('check')
  await bash('good other')
  await run('check')
  await bash('good flaky')
  const outcome = await shell.finish()
  assert.match(outcome.text, /^Patch · check passed/)
  assert.match(readFileSync(/git -C \S+ apply (\S+)$/.exec(outcome.text)[1], 'utf8'), /good flaky/)
})

test('a failed check without edits leaves nothing out', async t => {
  const { shell, bash, run } = await open(t, 'good')
  await run('check')
  assert.deepEqual([(await shell.finish()).text], [''])
  await bash('good one')
  await shell.finish()
  await bash('seed')
  assert.match((await shell.finish()).text, /The latest edits did not pass the check and were left out\.$/)
})

test('a check that could not run is repeated in the next turn', async t => {
  const { shell, bash } = await open(t, 'good')
  await bash('unlucky')
  const lost = await shell.finish()
  assert.match(lost.text, /^no check guest\nThe latest edits did not pass/)
  assert.deepEqual([lost.verificationPassed, lost.verificationInterrupted, lost.patchExported], [null, true, false])
  await shell.begin('next')
  const passed = await shell.finish()
  assert.match(passed.text, /^Patch · check passed/)
  assert.deepEqual([passed.verificationPassed, passed.verificationInterrupted, passed.patchExported], [true, false, true])
})

test('the apply command works from a subdirectory and a verdict only counts for its own tree', async t => {
  const { shell, directory, bash } = await open(t, 'good', { start: 'nested dir' })
  await bash('moving')
  const failed = await shell.finish()
  assert.match(failed.text, /^check run 1/)
  assert.equal(failed.verificationPassed, false)
  await bash('moving')
  assert.match((await shell.finish()).text, /^check run 2/)
  await bash('moved')
  assert.equal((await shell.finish()).text, 'The latest edits did not pass the check and were left out.')
  await bash('moving seed')
  assert.equal((await shell.finish()).verificationPassed, null)
  await bash('moving good one')
  const changed = (await shell.finish()).text
  assert.match(changed, /^The workspace changed while the turn ended\. The patch holds the checked state\.\nPatch · check passed/)
  assert.doesNotMatch(changed, /left out/)
  await bash('good')
  const command = /(git -C '.*' apply \S+)$/.exec((await shell.finish()).text)[1]
  assert.ok(command.startsWith("git -C '" + directory + "' apply "))
})

for (const [mode, names] of [
  ['--shell', 'bash blood define rollback check'], ['--blood', 'blood define rollback check'], ['--nix-rlm', 'nix rollback check'],
]) {
  test(mode + ' offers only its own languages', async t => {
    const { shell } = await open(t, 'good', { mode })
    assert.equal(shell.tools.map(tool => tool.name).join(' '), names)
  })
}

test('a plain guest session has only Bash and results carry their exit status', async t => {
  const { shell } = await open(t, 'good', { plain: true })
  assert.deepEqual(shell.tools.map(tool => [tool.place, tool.name]), [['guest', 'bash']])
  assert.doesNotMatch(shell.prompt, /ask|nixr|rollback/)
  const result = await shell.tools[0].execute('id', { command: 'bad' })
  assert.deepEqual(result, { content: [{ type: 'text', text: '' }], details: { code: 0, interrupted: false } })
  const { verificationPassed, patchExported } = await shell.finish()
  assert.deepEqual({ verificationPassed, patchExported }, { verificationPassed: false, patchExported: false })
})

test('a sub-query without an answer counts as failed whatever the command does with it', async () => {
  const usage = { input: 1, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: 0.5 } }
  const replies = [{ stopReason: 'error', errorMessage: 'down', usage, content: [] }, { stopReason: 'stop', usage, content: [{ type: 'text', text: 'yes' }] }]
  const requests = []
  const query = subQuery({ model: {}, streamFn: async () => ({ result: async () => replies.shift() ?? setTimeout(30).then(() => { throw new Error('lost') }) }) }, requests)
  assert.deepEqual(await query('question'), { text: 'ask: down', code: 1 })
  assert.deepEqual(await query('question'), { text: 'yes', code: 0 })
  await assert.rejects(query('question'), /lost/)
  assert.deepEqual(requests.map(({ failed, usage }) => [failed, usage.cost.total]), [[true, 0.5], [false, 0.5], [true, 0]])
  assert.ok(requests[2].ms > 20, 'the time of a rejected request counts')

  const offline = []
  await assert.rejects(subQuery({ complete() { throw new Error('broken') } }, offline)('question'), /broken/)
  await subQuery({ complete: () => 'yes' }, offline)('question')
  assert.deepEqual(offline.map(({ failed }) => failed), [true, false])
})

test('host tools join a guest session only on request', () => {
  const places = args => sessionTools(args, false).tools.map(tool => tool.place + '/' + tool.name)
  const linux = process.platform === 'linux'
  assert.deepEqual(places(['--shell']), [])
  assert.deepEqual(places(['--shell', '--host', 'README.md']), linux ? ['host/read', 'host/service_snapshot'] : ['host/read'])
  assert.deepEqual(places([]), linux ? ['host/service_snapshot'] : [])
  assert.throws(() => selectGuest(['--host']), /with a guest mode/)
})

test('Nix cells reach the REPL and sessions of dead bridges are removed', { skip: process.platform !== 'linux' && 'reads /proc' }, async t => {
  const started = pid => readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ')[19]
  const parent = spawn('sh', ['-c', 'sleep 0.3 & echo $!; exec sleep 20'], { stdio: ['ignore', 'pipe', 'ignore'] })
  t.after(() => parent.kill())
  const zombie = Number(await new Promise(done => parent.stdout.once('data', done)))
  while (!readFileSync(`/proc/${zombie}/stat`, 'utf8').includes(') Z ')) await setTimeout(20)
  const abandoned = {
    'session-4194305-1-dead00': false, [`session-${process.pid}-1-reused`]: false, [`session-${zombie}-${started(zombie)}-zombie`]: false,
    [`session-${process.pid}-${started(process.pid)}-alive0`]: true, 'session-important': true, 'session-0-1-group0': true,
  }
  const { state, run } = await open(t, '', { mode: '--nix-rlm', abandoned: Object.keys(abandoned) })
  assert.match(await run('nix', { code: 'x = 1;\nx' }), /^nixr <<'(CELL_\w+)'\nx = 1;\nx\n\1\n/)
  assert.deepEqual(Object.fromEntries(Object.keys(abandoned).map(name => [name, existsSync(join(state, name))])), abandoned)
})

test('a checked patch that could not be saved keeps its verdict and is offered again', async t => {
  const { shell, bash, state } = await open(t, 'good')
  await bash('good')
  writeFileSync(join(state, 'patches'), 'in the way')
  const blocked = await shell.finish()
  assert.match(blocked.text, /^The patch could not be saved\. The next turn offers it again\./)
  assert.deepEqual([blocked.verificationPassed, blocked.patchExported, blocked.exportFailed], [true, false, true])
  rmSync(join(state, 'patches'))
  await shell.begin('again')
  const saved = await shell.finish()
  assert.match(saved.text, /^Patch · check passed/)
  assert.deepEqual([saved.verificationPassed, saved.patchExported, saved.exportFailed], [true, true, false])
})

test('a failed restoration affects one module and never offers a rejected one', async t => {
  const { shell, state, run } = await open(t)
  const define = (name, source) => run('define', { name, source })
  for (const name of ['first', 'second', 'third']) await define(name, 'fn old() {}')
  assert.equal((await shell.finish()).text.match(/^Module · /gm).length, 3)
  await define('first', 'faked')
  await define('second', 'blocked')
  await define('third', 'faked')
  const refused = await shell.finish()
  assert.match(refused.text, /not offered\..*\nThe previous version of second could not be restored\. Define it again\.[^\n]*$/)
  assert.equal(refused.modulesAccepted, false)
  const [session] = readdirSync(state).filter(name => name.startsWith('session-'))
  const modules = join(state, session, 'context/modules')
  assert.deepEqual(['first', 'third'].map(name => readFileSync(join(modules, name + '.blood'), 'utf8')), ['fn old() {}\n', 'fn old() {}\n'])
  rmSync(join(modules, 'second.blood'), { recursive: true })
  await define('second', 'fn new() {}')
  assert.match((await shell.finish()).text, /^Module · compiles, no tests · second · [^\n]*$/)
})

test('a new version replaces a read-only library module before it is tested', async t => {
  const { shell, run } = await open(t, '', { library: { shared: 'fn shared() {}' }, readOnly: true })
  await run('define', { name: 'shared', source: 'faked' })
  assert.match((await shell.finish()).text, /^vetted 1\n.*not offered/)
})

test('only modules that pass in a fresh guest are offered and the library is loaded at startup', async t => {
  const { shell, state, run } = await open(t, '', { library: { shared: 'fn shared() {}', 'Not a module': 'x' } })
  const [session] = readdirSync(state).filter(name => name.startsWith('session-'))
  const modules = () => readdirSync(join(state, session, 'context/modules')).sort()
  assert.deepEqual(modules(), ['shared.blood'])

  assert.match(await run('blood', { code: 'say("$$HOME")?' }), /^cell run <<'(CELL_\w+)'\nsay\("\$\$HOME"\)\?\n\1\n/)
  await run('define', { name: 'rejected', source: 'broken' })
  await assert.rejects(run('define', { name: 'main', source: 'fn main() {}' }), /other than main and rlm/)
  assert.deepEqual(modules(), ['shared.blood'])
  assert.equal((await shell.finish()).text, '')

  await run('define', { name: 'logs', source: 'fn hits() {}\ntest "hits" { }' })
  await run('define', { name: 'plain', source: 'fn plain() {}' })
  assert.deepEqual(modules(), ['logs.blood', 'plain.blood', 'shared.blood'])
  const offer = (await shell.finish()).text
  assert.match(offer, /^Module · tests passed · logs · cp (\S+) \S+library\/\nModule · compiles, no tests · plain · cp /)
  assert.equal(readFileSync(/cp (\S+)/.exec(offer)[1], 'utf8'), 'fn hits() {}\ntest "hits" { }\n')
  assert.equal((await shell.finish()).text, '')

  await run('define', { name: 'later', source: 'unlucky' })
  const pending = await shell.finish()
  assert.deepEqual([pending.text, pending.modulesAccepted, pending.verificationInterrupted], ['vetted 4\nThe new modules could not be tested in a fresh guest and are not offered. This session uses them until the next rollback.', null, true])
  assert.deepEqual(modules(), ['logs.blood', 'plain.blood', 'shared.blood'])
  assert.equal((await shell.finish()).text, '')
  await run('define', { name: 'later', source: 'unlucky' })
  assert.equal((await shell.finish()).text, 'Module · compiles, no tests · later · cp ' + join(state, 'modules', session.slice(-6) + '-2', 'later.blood') + ' ' + join(state, 'library') + '/')
  await run('define', { name: 'plain', source: 'fn newer() {}' })
  const newer = /cp (\S+)/.exec((await shell.finish()).text)[1]
  const older = /plain · cp (\S+)/.exec(offer)[1]
  assert.deepEqual([older, newer].map(path => readFileSync(path, 'utf8')), ['fn plain() {}\n', 'fn newer() {}\n'])
  await run('define', { name: 'spoofed', source: 'good' })
  await run('define', { name: 'spoofed', source: 'faked' })
  await run('define', { name: 'logs', source: 'faked' })
  const refused = await shell.finish()
  assert.match(refused.text, /^vetted 5\n.*not offered\. This session uses them until the next rollback\.$/)
  assert.deepEqual([refused.modulesAccepted, refused.verificationInterrupted], [false, false])
  assert.deepEqual(modules(), ['later.blood', 'logs.blood', 'plain.blood', 'shared.blood'])
  assert.match(readFileSync(join(state, session, 'context/modules/logs.blood'), 'utf8'), /hits/)
  assert.deepEqual(readdirSync(join(state, 'library')).sort(), ['Not a module.blood', 'shared.blood'])
})

test('modules that cannot be saved do not hold back the patch', async t => {
  const { shell, state, bash, run } = await open(t, 'good')
  writeFileSync(join(state, 'modules'), 'in the way')
  await run('define', { name: 'logs', source: 'fn logs() {}' })
  await bash('good')
  const { text, modulesAccepted, patchExported } = await shell.finish()
  assert.match(text, /^Patch · check passed.*\nThe new modules could not be saved\. The next turn offers them again\. ENOTDIR/)
  assert.deepEqual({ modulesAccepted, patchExported }, { modulesAccepted: null, patchExported: true })
  rmSync(join(state, 'modules'))
  await run('define', { name: 'dependent', source: 'fn dependent() { logs() }' })
  assert.match((await shell.finish()).text, /^Module · compiles, no tests · logs · cp .*\nModule · compiles, no tests · dependent · cp /)
})

test('a lost guest or a stopped kernel still exports the accepted patch', async t => {
  const { shell, bash, run } = await open(t, 'good')
  await bash('good one')
  await run('check')
  await bash('unreadable')
  const outcome = (await shell.finish()).text
  assert.match(outcome, /^snapshot failed\nThe latest edits did not pass the check and were left out\.\nPatch · check passed/)
  assert.match(readFileSync(/git -C \S+ apply (\S+)$/.exec(outcome)[1], 'utf8'), /good one/)
  await bash('good two')
  await run('check')
  await assert.rejects(bash('stop'), /kernel stopped/)
  assert.match((await shell.finish()).text, /^The shell kernel stopped\n[^]*Patch · check passed/)
})

test('without a check the patch is labelled and an undone edit exports nothing new', async t => {
  const { shell, bash, run } = await open(t, '')
  assert.deepEqual(shell.tools.map(tool => tool.name), ['bash', 'blood', 'define', 'rollback'])
  assert.equal((await shell.finish()).text, '')
  await bash('edit')
  const outcome = (await shell.finish()).text
  assert.match(outcome, /^Patch · unchecked · value · git -C \S+ apply/)
  await run('rollback')
  assert.match((await shell.finish()).text, /matches the original again/)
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
  await assert.rejects(bash('true\0value'), /NUL byte and did not run/)
  await shell.begin('remember this')
  for (const expected of [/^\n/, /^\n/, /^\[Run 3 of the same command with unchanged output/]) {
    assert.match(await bash('repeat'), expected)
  }
  await shell.begin('again')
  assert.match(await bash('repeat'), /^\n/)
  assert.match(await bash('context'), /"available"/)
})
