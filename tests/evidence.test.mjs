import test from 'node:test'
import assert from 'node:assert/strict'
import { helperEnvironment, inspect, recall } from '../bridge/tools/evidence.mjs'

test('local evidence helpers receive no cloud or model credentials', () => {
  const env = { PATH: '/bin', HOME: '/tmp', SPRITE_TOKEN: 'test', FLY_API_TOKEN: 'test',
    FLY_ACCESS_TOKEN: 'test', OPENAI_API_KEY: 'test', ANTHROPIC_API_KEY: 'test', OTHER_SECRET: 'test' }
  assert.deepEqual(helperEnvironment(env), { PATH: '/bin', HOME: '/tmp' })
})

const unit = 'example.service'
const root = '/nix/store/' + 'a'.repeat(32) + '-example-1'
const state = {
  LoadState: 'loaded', ActiveState: 'active', MainPID: '12',
  FragmentPath: '/etc/systemd/system/' + unit, InvocationID: 'first',
}
const host = {
  show: () => state,
  fragment: () => root + '-unit/' + unit,
  executable: () => root + '/bin/example',
  references: () => [root],
}

test('direct reference compares entire store objects', () => {
  assert.equal(inspect(unit, host).relation, 'direct')
  const wrapped = { ...host, references: () => [root + '-wrapper'] }
  assert.equal(inspect(unit, wrapped).relation, 'no-direct-reference')
})

test('inaccessible, inactive and absent processes give no verdict', () => {
  const denied = () => { throw Object.assign(new Error(), { code: 'EACCES' }) }
  const result = inspect(unit, { ...host, executable: denied })
  assert.equal(result.relation, 'unknown')
  assert.equal(result.unavailable, 'EACCES')
  for (const change of [{ MainPID: '0' }, { LoadState: 'not-found' }]) {
    const report = inspect(unit, { ...host, show: () => ({ ...state, ...change }) })
    assert.equal(report.relation, 'unknown')
    assert.equal(report.executable, undefined)
  }
})

test('a fragment outside the Nix store skips store queries', () => {
  const plain = { ...host, fragment: path => path, references: assert.fail }
  const report = inspect(unit, plain)
  assert.equal(report.relation, 'unit-outside-store')
  assert.equal(report.unitFile, state.FragmentPath)
  assert.equal(report.unitStore, null)
})

test('discard mixed observations across service restarts', () => {
  let count = 0
  const show = () => count++ ? { ...state, InvocationID: 'second' } : state
  assert.throws(() => inspect(unit, { ...host, show }), /changed/)
})

test('reject option names, patterns and multiple units', () => {
  for (const name of ['--all.service', '*.service', 'a.service b.service', '../x.service']) {
    assert.throws(() => inspect(name, host), /Expected/)
  }
})

const scope = { project_id: 'p', worktree: 'w' }
const reply = result => JSON.stringify({ ok: true, result })

test('missing scope prevents any memory lookup', () => {
  assert.equal(recall(unit, (program, args) => {
    assert.equal(program, 'ichnora')
    assert.deepEqual(args, ['status'])
    return reply({ scope: null })
  }).available, false)
})

test('only return memory from a matching project and worktree', () => {
  const client = other => (_, [op]) => op === 'status'
    ? reply({ scope }) : reply({ scope: other, context: 'history' })
  assert.equal(recall(unit, client(scope)).context, 'history')
  for (const change of [{ worktree: 'new' }, { project_id: 'other' }]) {
    assert.throws(() => recall(unit, client({ ...scope, ...change })), /scope changed/)
  }
})
