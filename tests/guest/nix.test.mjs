import test, { suite } from 'node:test'
import assert from 'node:assert/strict'
import { chat, check, kernel, nixCells, project, shopper } from './support.mjs'

suite('Nix cells', { concurrency: 4 }, () => {
  test('Nix cells keep names, read current files and act through functions', async t => {
    const { prompts, bash } = await kernel(t)
    const nix = nixCells(bash)
    const cell = '# first; note\nlines = lib.splitString "\\n" (read "/work/value"); # second; note\nfind = text:\n  builtins.filter (lib.hasInfix text) lines;\nbuiltins.length (find "bad");'
    assert.equal(await nix(cell), '1\n[0]')
    assert.equal(await nix('fac = n: if n == 0 then 1 else n * fac (n - 1);\nk = 4;\nlet j = k; in fac j'), '24\n[0]')
    assert.equal(await nix("text = ''\n  a; $" + "{toString 1}\n\n    b \\ \"c\"\n'';\nwrite \"/work/made\" text"), 'wrote /work/made\n[0]')
    assert.equal(await nix('read "/work/made"'), 'a; 1\n\n  b \\ "c"\n[0]')

    assert.equal(await nix('run = bash "echo x >> /tmp/runs; echo \'$HOME\'; exit 3"'), 'defined run\n[0]')
    assert.equal(await nix('run.code'), '3\n[0]')
    assert.equal(await nix('z = write "/tmp/order" "z";\na = bash "cat /tmp/order; echo a > /tmp/order";\nm = write "/tmp/last" (read "/tmp/order");\na.text + read "/tmp/last"'), 'za\n[0]')
    assert.match(await nix('first = throw "early";\nlater = write "/tmp/never" "x";'), /early[^]*\[1\]/)
    assert.match(await nix('later'), /undefined variable/)
    assert.match(await nix('read "/tmp/never"'), /No such file/)
    assert.equal(await nix('first = third;\nsecond = 2;\nthird = 3;\nfirst + second'), '5\n[0]')
    assert.equal(await nix('runInOrder = 1;\nx = 2;\nrunInOrder + x'), '3\n[0]')
    assert.equal(await nix('cell = 7;\ncell + 1'), '8\n[0]')
    assert.equal(await nix('lazy = map (x: throw "unused") [ 1 2 ];\nbuiltins.length lazy'), '2\n[0]')
    assert.equal(await nix('run.text + read "/tmp/runs"'), '$HOME\nx\n[0]')
    assert.equal(await nix('map (ask "What is this?") [ "one" "two" ]'), '[\n  "answer 1"\n  "answer 2"\n]\n[0]')
    assert.match(prompts[1], /What is this\?\n\ntwo/)
    assert.equal(await nix('slices 2 "a\\nb\\nc"'), '[\n  "a\\nb"\n  "c"\n]\n[0]')
  })

  test('a Nix session edits through cells and exports the checked patch', t => {
    const { root, directory } = project(t)
    const run = chat(root, directory, shopper, ['offline', '--nix-rlm', '--check', check],
      'write "/work/value" (builtins.replaceStrings [ "bad" ] [ "good" ] (read "/work/value"))\n/quit\n')
    assert.equal(run.status, 0, run.stderr)
    const measured = JSON.parse(run.stderr.split('\n').find(line => line.startsWith('MEASURE ')).slice(8))
    assert.deepEqual([measured.mode, measured.verificationPassed, measured.patchExported], ['nix-rlm', true, true])
    assert.ok(measured.verificationMs > 500 && measured.totalMs > measured.verificationMs)
    assert.match(run.stdout, /Nix REPL[^]*\[nix\][^]*\nwrote \/work\/value\n[^]*Patch · check passed · value · git -C/)
  })
})
