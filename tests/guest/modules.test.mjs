import { suite, test } from 'node:test'
import assert from 'node:assert/strict'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cells, hits, kernel } from './support.mjs'

const probe = 'say("${hits("error", "error").len()}")?'
const rewriting = hits + '\ntest "rewrites itself" { provide { std.sys.Host } { std.sys.write_text("src/logs.blood", "broken") ?? () } }'

suite('Blood modules', { concurrency: 2 }, () => {
  test('a module is replaced and loaded only after its tests passed', async t => {
    const { bash } = await kernel(t)
    const cell = cells(bash)
    assert.equal((await cell('define logs', hits)).code, 0)
    const refused = await cell('define logs', 'pub fn hits(text: str, needle: str) -> u64 { 1 }\ntest "wrong" { assert hits("", "") == 2 }')
    assert.equal(refused.code, 65)
    assert.match(refused.text, /1 != 2[^]*not accepted/)

    assert.equal((await cell('define logs', 'test "endless" { while true { } }', 4)).code, 124)
    assert.match((await cell('run', probe)).text, /^1\n/)

    const rewritten = await cell('define logs', rewriting)
    assert.equal(rewritten.code, 0, rewritten.text)
    assert.match((await cell('run', probe)).text, /^1\n/)
  })

  test('a fresh guest loads the modules of the context and tests them again', async t => {
    const { session, send, bash } = await kernel(t)
    const cell = cells(bash)
    writeFileSync(join(session, 'context/modules/logs.blood'), rewriting)
    await send('restore')
    assert.match((await cell('run', probe)).text, /^1\n\[exit 0/)
    assert.equal((await send('vet', 'logs', { seconds: 60 })).code, 0)
    assert.match((await send('vet', 'logs absent', { seconds: 60 })).text, /absent could not be loaded/)
    writeFileSync(join(session, 'context/modules/logs.blood'), 'test "fails" { assert false }')
    assert.equal((await send('vet', 'logs', { seconds: 60 })).code, 65)
    rmSync(join(session, 'context/modules/logs.blood'))
    writeFileSync(join(session, 'context/modules/main.blood'), 'test "fails" { assert false }')
    assert.equal((await send('vet', 'main', { seconds: 60 })).code, 64)
  })
})
