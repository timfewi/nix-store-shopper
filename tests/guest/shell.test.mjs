import test, { suite } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout } from 'node:timers/promises'
import { seedProject } from '../../build/lib/shell.mjs'

const shopper = resolve('build/shopper')
const check = 'test "$(cat value)" = good'

function project(t, files = { value: 'bad\n', '.gitignore': 'secret\n' }) {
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

function descendants(pid) {
  const children = readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').split(' ').filter(Boolean).map(Number)
  return children.flatMap(child => [child, ...descendants(child)])
}

function running(pid) {
  return existsSync(`/proc/${pid}`) && !/^State:\tZ/m.test(readFileSync(`/proc/${pid}/status`, 'utf8'))
}

async function kernel(t, command = check) {
  const { root, directory } = project(t)
  const session = join(root, 'session-test')
  mkdirSync(join(session, 'context/modules'), { recursive: true })
  mkdirSync(join(session, 'seed'))
  seedProject(directory, join(session, 'seed'))
  const child = spawn(shopper, ['kernel', session, command], { stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = new Promise(done => child.once('close', done))
  t.after(async () => { child.stdin.end(); await closed })
  const frames = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const receive = async () => JSON.parse((await frames.next()).value)
  const prompts = []
  async function send(op, text = '', options = {}) {
    child.stdin.write(JSON.stringify({ op, text, seconds: 20, limit: 2000, ...options }) + '\n')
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

suite('guest shell', { concurrency: 3 }, () => {
  test('the shell keeps state, bounds output and recovers from exits and time limits', async t => {
    const { bash } = await kernel(t)
    await bash('mkdir deep; cd deep; export NAME=kept; helper() { echo "$NAME $PWD"; }')
    assert.match((await bash('helper')).text, /^kept \/work\/deep\n\[exit 0/)

    const long = await bash('seq 1 100000')
    assert.ok(long.text.length < 2200)
    assert.match(long.text, /^1\n2\n[^]*bytes omitted\. Full output: \/out\/3\]\n[^]*\n100000\n\[exit 0/)
    assert.match((await bash('sed -n 50000p /out/3')).text, /^50000\n/)

    const failed = await bash('echo partial; exit 7')
    assert.equal(failed.code, 7)
    assert.match(failed.text, /^partial\n.*shell exited/)
    const late = await bash('echo before; sleep 30', { seconds: 1 })
    assert.equal(late.code, 124)
    assert.match(late.text, /^before\n.*timed out/)
    assert.match((await bash('echo "[$NAME] $PWD"; ls -d deep')).text, /^\[\] \/work\ndeep\n/)
    assert.equal((await bash('if then')).code, 2)

    assert.match((await bash('echo junk >&4; echo done /out/999 0 >&4; echo ask ../x >&4; echo real')).text, /^real\n\[exit 0/)
    assert.match((await bash('echo done "$SHOPPER_OUTPUT" 0 >&4; sleep 0.3; echo hidden')).text, /^\[exit 0/)
    assert.match((await bash('echo next')).text, /^next\n\[exit 0/)
    assert.equal((await bash('chmod 000 /out; chmod 000 /work; exit 7')).code, 7)
    assert.match((await bash('chmod 755 /work; ls /work')).text, /deep/)
    assert.equal((await bash('while :; do echo junk; done >&4', { seconds: 1 })).code, 124)
  })

  test('sub-queries carry their input, run from pipelines and stop at the budget', async t => {
    const { bash, prompts, send } = await kernel(t)
    assert.match((await bash('printf body | ask question')).text, /^answer 1\n/)
    assert.equal(prompts[0], 'question\n\nbody')
    const parallel = await bash('seq 3 | xargs -P3 -I{} ask "part {}"')
    assert.equal(parallel.asks, 12)
    assert.deepEqual(prompts.slice(1).sort(), ['part 1\n', 'part 2\n', 'part 3\n'])
    const drained = await bash('n=0; while ask more > /dev/null; do n=$((n + 1)); done; echo "$n"')
    assert.match(drained.text, /12\n\[exit 0/)
    assert.equal(drained.asks, 0)
    assert.equal(prompts.length, 16)
    const flood = performance.now()
    assert.equal((await bash('while :; do ask more > /dev/null; done', { seconds: 1 })).code, 124)
    assert.ok(performance.now() - flood < 5000)
    assert.equal((await send('turn')).asks, 16)
  })

  test('only a passing check accepts a snapshot and lost guests return to it', async t => {
    const { child, directory, send, bash, tree } = await kernel(t)
    assert.notEqual((await send('check')).code, 0)
    assert.equal((await send('restore')).tree, tree)

    await bash('echo good > value; printf "\\0\\1" > blob; ln -s value link; echo hidden > secret')
    const accepted = await send('check')
    assert.equal(accepted.code, 0, accepted.text)
    assert.notEqual(accepted.tree, tree)
    assert.doesNotMatch(Buffer.from(accepted.patch, 'base64').toString(), /hidden/)

    await bash('git init --quiet nested')
    const failed = await send('check')
    assert.equal(failed.code, 125)
    assert.match(failed.text, /The snapshot failed/)
    assert.match((await bash('rm -r nested; cat value')).text, /^good\n/)

    await bash("printf 'gr\\374n\\n' > latin; printf 'a\\nb\\n' > plain")
    const encoded = await send('check')
    assert.equal(encoded.code, 0, encoded.text)
    Object.assign(accepted, encoded)

    await bash('echo worse > value; rm blob')
    const rejected = await send('check')
    assert.notEqual(rejected.code, 0)
    assert.equal((await send('restore')).tree, accepted.tree)
    assert.match((await bash('cat value link; wc -c < blob')).text, /^good\ngood\n2\n/)

    await bash('echo lost > value')
    const guests = descendants(child.pid)
    assert.ok(guests.length > 1)
    process.kill(guests[0], 'SIGKILL')
    while (guests.some(running)) await setTimeout(20)
    const crash = await bash('echo unreachable')
    assert.equal(crash.code, 125)
    assert.equal(crash.tree, accepted.tree)
    assert.match((await bash('cat value')).text, /^good\n/)
    assert.equal((await send('snapshot')).tree, accepted.tree)

    execFileSync('git', ['apply', '-'], { cwd: directory, input: Buffer.from(accepted.patch, 'base64') })
    assert.equal(readFileSync(join(directory, 'value'), 'utf8'), 'good\n')
    assert.equal(readFileSync(join(directory, 'blob')).length, 2)
    assert.deepEqual(readFileSync(join(directory, 'latin')), Buffer.from('gr\xfcn\n', 'latin1'))
  })

  test('damaged output paths and full disks do not stop later commands', async t => {
    const { bash } = await kernel(t)
    await bash('mkdir /out/{1..100}; rm -f /out/*; chmod 000 /out/*; exit 7')
    assert.match((await bash('echo alive')).text, /^alive\n\[exit 0/)
    const runaway = await bash('head -c 1G /dev/zero | tr "\\0" "\\n"')
    assert.match(runaway.text, /First 8 MiB: \/out\/3\]/)
    assert.match((await bash('wc -c < /out/3')).text, /^8388608\n/)
    assert.equal((await bash('cat /dev/zero > /out/32; sleep 30', { seconds: 3 })).code, 124)
    assert.match((await bash('true\0value')).text, /NUL byte and did not run/)
    assert.match((await bash('cat value; echo aligned')).text, /^\S+\naligned\n\[exit 0/)
    assert.match((await bash('set -C; echo after')).text, /^after\n/)
    assert.match((await bash('echo noclobber')).text, /^noclobber\n\[exit 0/)
    assert.notEqual((await bash('cat /dev/zero > /tmp/fill')).code, 0)
    assert.match((await bash('echo still; exit 7')).text, /^still\n/)
    assert.match((await bash('rm /tmp/fill; echo free > /tmp/fill; cat /tmp/fill')).text, /^free\n\[exit 0/)
  })

  test('a snapshot depends on the workspace and not on earlier snapshots', async t => {
    const { send, bash, tree } = await kernel(t)
    await bash('cp .gitignore /tmp/rules; echo value > .gitignore; rm value')
    const removed = await send('snapshot')
    assert.match(Buffer.from(removed.patch, 'base64').toString(), /deleted file/)
    await bash('cp /seed/value value')
    const restored = await send('snapshot')
    assert.doesNotMatch(Buffer.from(restored.patch, 'base64').toString(), /deleted file|b\/value/)
    await bash('cp /tmp/rules .gitignore')
    assert.equal((await send('snapshot')).tree, tree)
  })

  test('a shell restart runs no Git hooks', async t => {
    const { bash } = await kernel(t)
    assert.match((await bash('git log --format=%s')).text, /^seed\n/)
    await bash('mkdir /tmp/hooks; printf "#!/bin/sh\\nrm -rf /work/.git; sleep 600\\n" > /tmp/hooks/pre-commit; chmod +x /tmp/hooks/pre-commit')
    assert.equal((await bash('git config --global core.hooksPath /tmp/hooks; rm -rf .git; exit 7')).code, 7)
    assert.match((await bash('echo alive', { seconds: 5 })).text, /^alive\n\[exit 0/)
  })

  test('a check sees the bytes of the patch and not a converted checkout', async t => {
    const { send, bash } = await kernel(t, 'od -c value | grep -q "\\\\r"')
    await bash('echo "value text eol=crlf" > .gitattributes')
    assert.equal((await send('check')).code, 1)
    await bash('printf "bad\\r\\n" > value')
    const converted = await send('check')
    assert.equal(converted.code, 0, converted.text)
    assert.match(Buffer.from(converted.patch, 'base64').toString(), /\+bad\r\n/)
  })

  test('a check sees nothing but the patch and a rollback outlives background writers', async t => {
    const { send, bash, tree } = await kernel(t)
    await bash('echo good > /tmp/live; ln -sf /tmp/live value; cat value')
    const linked = await send('check')
    assert.notEqual(linked.code, 0, linked.text)
    assert.match(linked.text, /No such file/)

    await bash('rm value; setsid sh -c "while :; do echo noise > value; done" > /dev/null 2>&1 &')
    assert.equal((await send('restore')).tree, tree)
    assert.match((await bash('cat value; sleep 0.2; cat value; ls /tmp')).text, /^bad\nbad\n\[exit 0/)
    assert.equal((await send('snapshot')).tree, tree)
  })

  test('a frozen guest cannot block the kernel, even with a large command', async t => {
    const { child, bash, tree } = await kernel(t)
    assert.match((await bash('cat <<END | wc -c\n' + 'x'.repeat(300000) + '\nEND')).text, /^300001\n/)
    for (const pid of descendants(child.pid)) process.kill(pid, 'SIGSTOP')
    const frozen = await bash(': ' + 'x'.repeat(300000), { seconds: 1 })
    assert.equal(frozen.code, 125)
    assert.equal(frozen.tree, tree)
    assert.match((await bash('cat value')).text, /^bad\n/)
  })

  for (const [name, stop] of [
    ['killed command line', child => child.kill('SIGKILL')],
    ['killed bridge', child => process.kill(descendants(child.pid)[0], 'SIGKILL')],
    ['terminal hangup', child => process.kill(-child.pid, 'SIGHUP')],
  ]) {
    test('a ' + name + ' stops the guest and removes the session', async t => {
      const { root, directory } = project(t)
      const child = spawn(shopper, ['chat', 'offline', '--shell'], {
        cwd: directory, stdio: ['pipe', 'pipe', 'ignore'], detached: true,
        env: { PATH: process.env.PATH, HOME: root, XDG_STATE_HOME: join(root, 'state') },
      })
      const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
      assert.match((await lines.next()).value, /^Ready/)
      child.stdin.write('sleep 40\n')
      assert.match((await lines.next()).value, /sleep 40/)
      const family = descendants(child.pid)
      assert.ok(family.length > 3)
      stop(child)
      const start = performance.now()
      while (family.some(running)) {
        assert.ok(performance.now() - start < 5000)
        await setTimeout(50)
      }
      assert.deepEqual(readdirSync(join(root, 'state/nix-store-shopper')), ['library'])
    })
  }

  test('a replacement that fails to boot is retried', async t => {
    const { child, send, bash, tree } = await kernel(t)
    const [first] = descendants(child.pid)
    const reply = send('restore')
    while (running(first)) await setTimeout(5)
    let next
    while (!(next = descendants(child.pid))[0]) await setTimeout(5)
    process.kill(next[0], 'SIGKILL')
    const restored = await reply
    assert.equal(restored.tree, tree)
    assert.match((await bash('cat value')).text, /^bad\n/)
  })

  test('steps are finite and the guest has no network, host environment or write access', async t => {
    process.env.SHOPPER_TEST_SECRET = 'visible'
    t.after(() => delete process.env.SHOPPER_TEST_SECRET)
    const { bash, send } = await kernel(t)
    const probe = await bash(`ls /sys/class/net; env; id -u
      for path in /seed/x /context/x /nix/store/x /boot/x /state/x /run/ask/x; do
        if touch "$path" 2> /dev/null; then echo "WRITABLE $path"; fi
      done
      ls -A /home /mnt /root 2> /dev/null; ls /seed`)
    assert.match(probe.text, /^lo\n/)
    assert.match(probe.text, /\n1000\n/)
    assert.doesNotMatch(probe.text, /WRITABLE|SHOPPER_TEST_SECRET|secret/)
    assert.ok(!probe.text.includes(process.env.USER))
    let last = probe
    while (last.steps > 0) last = await bash('true')
    for (const op of ['bash', 'check', 'restore']) assert.equal((await send(op, 'true')).kind, 'refused')
    assert.equal((await send('snapshot')).kind, 'done')
    for (const op of ['verify', 'vet']) assert.equal((await send(op)).kind, 'done')
    assert.equal((await send('snapshot')).kind, 'refused')
    assert.equal((await send('turn')).steps, 32)
  })

  test('Nix and Blood work offline in the shell', async t => {
    const { bash } = await kernel(t)
    const nix = await bash('nixr "hello.pname"; nixr "x = 41"; nixr "x + 1"; nixr "1 +" || echo refused')
    assert.match(nix.text, /^"hello"\n42\n[^]*refused\n\[exit 0/)
    assert.match((await bash('nixr "\\"nixr-ready\\""; nixr "20 + 3"')).text, /^"nixr-ready"\n23\n/)
    await bash(`cat > /tmp/sum.blood <<'END'
  pub fn main() -> u8 needs { std.sys.Stdio } fails { std.sys.IoError } {
      let total: u64 = 0
      for n in 1..=100 { total += n }
      std.sys.Stdio.write_out("$total\\n")?
      0
  }
END`)
    const blood = await bash('blood run /tmp/sum.blood')
    assert.match(blood.text, /^5050\n\[exit 0/, blood.text)
  })

  test('Blood cells share typed values, sub-queries and only modules that pass', async t => {
    const { session, prompts, send, bash } = await kernel(t)
    const cell = (command, code) => bash(`cell ${command} <<'END'\n${code}\nEND`, { seconds: 60 })
    const module = [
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
    const accepted = await cell('define logs', module)
    assert.equal(accepted.code, 0, accepted.text)
    await cell('run', 'let out = bash("printf \'ok\\nerror 1\\n\'; exit 3")?\nsave("hits", hits(out.text, "error"))?\nsay("status ${out.code}")?')
    const later = await cell('run', 'let kept: Vec<Hit> = load("hits")?\nsay(ask("What is this?", kept[0].text)?)?\nsay("line ${kept[0].line}")?')
    assert.match(later.text, /^answer 1\nline 2\n\[exit 0/, later.text)
    assert.match(prompts[0], /What is this\?\n\nerror 1/)

    const refused = await cell('define logs', 'pub fn hits(text: str, needle: str) -> u64 { 1 }\ntest "wrong" { assert hits("", "") == 2 }')
    assert.equal(refused.code, 65)
    assert.match(refused.text, /1 != 2[^]*not accepted/)
    assert.match((await cell('run', 'say("${hits("error", "error").len()}")?')).text, /^1\n/)
    assert.match((await cell('run', 'say(missing)?')).text, /unbound_name[^]*\[exit 65/)

    writeFileSync(join(session, 'context/modules/logs.blood'), module)
    await send('restore')
    assert.match((await cell('run', 'say("${hits("error", "error").len()}")?')).text, /^1\n\[exit 0/)
    assert.equal((await send('vet', '', { seconds: 60 })).code, 0)
    writeFileSync(join(session, 'context/modules/logs.blood'), 'fn broken(')
    assert.notEqual((await send('vet', '', { seconds: 60 })).code, 0)
  })

  function chat(root, directory, cli, args, input, env = {}) {
    return spawnSync(cli, ['chat', ...args], {
      cwd: directory, input, encoding: 'utf8', timeout: 45000,
      env: { PATH: process.env.PATH, HOME: root, XDG_STATE_HOME: join(root, 'state'), ...env },
    })
  }

  test('a chat exports checked patches only and leaves the checkout alone', t => {
    const { root, directory } = project(t)
    writeFileSync(join(directory, 'untracked'), 'private\n')
    const run = chat(root, directory, shopper, ['offline', '--shell', '--check', check],
      'ls\necho worse > value\necho good > value\n/quit\n')
    assert.equal(run.status, 0, run.stderr)
    const [ready, first, second, third] = run.stdout.split(/^\$ /m)
    assert.match(ready, /1 untracked files omitted/)
    assert.doesNotMatch(first, /untracked/)
    assert.match(second, /The latest edits did not pass the check and were left out/)
    assert.doesNotMatch(second, /git apply/)
    const path = /check passed · value · git -C \S+ apply (\S+)/.exec(third)[1]
    assert.equal(readFileSync(join(directory, 'value'), 'utf8'), 'bad\n')
    execFileSync('git', ['apply', path], { cwd: directory })
    assert.equal(readFileSync(join(directory, 'value'), 'utf8'), 'good\n')
    assert.deepEqual(readdirSync(join(root, 'state/nix-store-shopper')).sort(), ['library', 'patches'])
  })

  test('a Blood session has no other way to act than cells', t => {
    const { root, directory } = project(t)
    const run = chat(root, directory, shopper, ['offline', '--blood', '--check', check],
      'say(bash("cat value")?.text)?\nstd.sys.write_text("value", "good\\n")?\n/quit\n')
    assert.equal(run.status, 0, run.stderr)
    assert.match(run.stdout, /Blood kernel[^]*\[blood\][^]*\nbad\n[^]*Patch · check passed · value · git -C/)
    assert.doesNotMatch(run.stdout, /^\$ /m)
  })

  test('a local model drives the shell and answers its sub-queries', t => {
    const { root, directory } = project(t)
    const cli = join(root, 'shopper')
    copyFileSync(shopper, cli)
    cpSync('bridge', join(root, 'lib'), { recursive: true })
    for (const name of ['node', 'pi', 'skills', 'node_modules', 'guest']) {
      symlinkSync(resolve('build/lib', name), join(root, 'lib', name))
    }
    const stub = join(root, 'lib/llama-server')
    writeFileSync(stub, '#!' + process.execPath + '\n' + readFileSync('tests/fixtures/shell-model.mjs', 'utf8'))
    chmodSync(stub, 0o700)
    const run = chat(root, directory, cli, ['local', '--shell'], 'solve\n/quit\n',
      { XDG_RUNTIME_DIR: root, SHOPPER_MODEL: stub })
    assert.equal(run.status, 0, run.stderr)
    assert.match(run.stdout, /\$ ask "Which word\?" < value > value\.new/)
    assert.match(run.stdout, /solved\n\nPatch · unchecked · value · git -C \S+ apply/)
    const measured = JSON.parse(run.stderr.split('\n').find(line => line.startsWith('MEASURE ')).slice(8))
    assert.equal(measured.asks, 1)
    assert.deepEqual(measured.tools, ['bash', 'bash'])
  })
})
