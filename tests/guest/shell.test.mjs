import test, { suite } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { check, descendants, kernel, running } from './support.mjs'

suite('guest shell', { concurrency: 4 }, () => {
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
})
