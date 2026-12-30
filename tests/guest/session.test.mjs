import { once } from 'node:events'
import test, { suite } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout } from 'node:timers/promises'
import { chat, check, descendants, kernel, project, running, shopper } from './support.mjs'

suite('guest session', { concurrency: 4 }, () => {
  test('a kernel lost between two turns still leaves a report of the second turn', async t => {
    const { root, directory } = project(t)
    const child = spawn(shopper, ['chat', 'offline', '--shell'], {
      cwd: directory, stdio: 'pipe', env: { PATH: process.env.PATH, HOME: root, XDG_STATE_HOME: join(root, 'state') },
    })
    const reports = createInterface({ input: child.stderr })[Symbol.asyncIterator]()
    const report = async () => {
      for (;;) {
        const { value, done } = await reports.next()
        assert.ok(!done)
        if (value.startsWith('MEASURE ')) return JSON.parse(value.slice(8))
      }
    }
    child.stdout.resume()
    child.stdin.write('true\n')
    assert.equal((await report()).modelCompleted, true)
    const kernels = descendants(child.pid).filter(pid => readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[1] === 'kernel')
    assert.equal(kernels.length, 1)
    process.kill(kernels[0], 'SIGKILL')
    while (running(kernels[0])) await setTimeout(20)
    child.stdin.write('true\n')
    const second = await report()
    assert.deepEqual([second.modelCompleted, second.modelCalls, second.interrupted, second.verificationInterrupted], [false, 0, false, true])
    const closed = once(child, 'close')
    child.stdin.end()
    await closed
  })

  test('an interrupt during a command counts the unfinished call', async t => {
    const { root, directory } = project(t)
    const child = spawn(shopper, ['chat', 'offline', '--shell'], {
      cwd: directory, stdio: 'pipe', detached: true, env: { PATH: process.env.PATH, HOME: root, XDG_STATE_HOME: join(root, 'state') },
    })
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', text => { stderr += text })
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    assert.match((await lines.next()).value, /^Ready/)
    child.stdin.write('sleep 40\n')
    assert.match((await lines.next()).value, /sleep 40/)
    const closed = once(child, 'close')
    process.kill(-child.pid, 'SIGINT')
    await closed
    const measured = JSON.parse(stderr.split('\n').find(line => line.startsWith('MEASURE ')).slice(8))
    assert.deepEqual([measured.interrupted, measured.toolCalls, measured.toolFailures, measured.tools], [true, 1, 1, ['guest/bash']])
  })

  test('an interrupt during the final check reports an unfinished verification', async t => {
    const { root, directory } = project(t)
    const child = spawn(shopper, ['chat', 'offline', '--shell', '--check', 'sleep 40'], {
      cwd: directory, stdio: 'pipe', detached: true, env: { PATH: process.env.PATH, HOME: root, XDG_STATE_HOME: join(root, 'state') },
    })
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', text => { stderr += text })
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    assert.match((await lines.next()).value, /^Ready/)
    child.stdin.write('echo edit > value\n')
    assert.match((await lines.next()).value, /echo edit/)
    const machine = pid => { try { return readFileSync(`/proc/${pid}/comm`, 'utf8').includes('qemu') } catch { return false } }
    const deadline = performance.now() + 60000
    while (descendants(child.pid).filter(machine).length < 2) {
      assert.ok(performance.now() < deadline, 'the guest for the check started')
      await setTimeout(100)
    }
    await setTimeout(1500)
    const closed = once(child, 'close')
    process.kill(-child.pid, 'SIGINT')
    await closed
    const measured = JSON.parse(stderr.split('\n').find(line => line.startsWith('MEASURE ')).slice(8))
    assert.deepEqual([measured.interrupted, measured.modelCompleted, measured.verificationInterrupted, measured.verificationPassed], [true, true, true, null])
    assert.ok(measured.verificationMs > 1000 && measured.totalMs >= measured.verificationMs)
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

  test('the kernel removes no directory that its parent did not prepare', t => {
    const { root } = project(t)
    for (const [name, owner] of [['session-foreign', null], ['session-other', '1'], ['notes', String(process.pid)]]) {
      const unrelated = join(root, name)
      mkdirSync(unrelated)
      writeFileSync(join(unrelated, 'notes'), 'kept')
      if (owner) writeFileSync(join(unrelated, 'owner'), owner)
      const run = spawnSync(shopper, ['kernel', unrelated, ''], { encoding: 'utf8', input: '', timeout: 20000 })
      assert.equal(run.status, 1)
      assert.equal(readFileSync(join(unrelated, 'notes'), 'utf8'), 'kept')
    }
  })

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
    assert.equal(measured.subQueries, 1)
    assert.deepEqual(measured.tools, ['guest/bash', 'guest/bash'])
  })
})
