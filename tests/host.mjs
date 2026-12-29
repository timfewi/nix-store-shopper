import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { lockedInputs } from '../build/lib/tools/nix.mjs'
import { helperEnvironment, memoryEnvironment } from '../build/lib/tools/evidence.mjs'

const run = (binary, args, input = '') => execFileSync('build/' + binary, args, {
  encoding: 'utf8', timeout: 15000, input,
  env: binary === 'lib/ichnora' ? memoryEnvironment(process.env) : helperEnvironment(process.env),
  stdio: ['pipe', 'pipe', 'pipe'],
}).trim()
const cli = (...args) => run('nix-store-shopper', args)
assert.ok(cli('system').length)
assert.ok(cli('budget').length)
const catalog = JSON.parse(readFileSync('skills/catalog.json'))
assert.deepEqual(cli('skills').split('\n').map(line => line.split(' ')[0]), catalog.enabled)
const chat = run('nix-store-shopper', ['chat', 'offline', '--skill', 'linux-engineer',
  '--skill', 'nix-native', '--nix', 'cli/package.blood'], 'Read the manifest\n/quit\n')
assert.match(chat, /linux-engineer, nix-native/)
assert.match(chat, /\[read\] Offline turn 1/)
console.log('Native host probes and selected skills passed.')

const locked = await lockedInputs()
const { nodes } = JSON.parse(readFileSync('flake.lock'))
assert.ok(locked.includes(nodes.nixpkgs.locked.rev))
console.log(run('lib/mcp-nixos', ['--version']) + ' verified the project nixpkgs revision.')

if (process.platform === 'linux') {
  const version = run('lib/ichnora', ['version'])
  assert.match(version, /^0\.33\.0 ichnora\/2$/)
  console.log('Ichnora CLI ' + version)
  try {
    const { result } = JSON.parse(run('lib/ichnora', ['status']))
    console.log('Memory service ' + result.service.version + ', scope ' +
      (result.scope?.project_id && result.scope.worktree ? 'available' : 'unavailable'))
  } catch {
    console.log('Memory service unavailable. Host tests use no project memory.')
  }
}
