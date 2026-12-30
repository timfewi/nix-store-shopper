import { execFileSync } from 'node:child_process'
import { existsSync, readlinkSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function helperEnvironment(source) {
  const keys = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'XDG_RUNTIME_DIR',
    'XDG_CONFIG_HOME', 'XDG_STATE_HOME', 'DBUS_SESSION_BUS_ADDRESS']
  return Object.fromEntries(keys.filter(k => source[k] !== undefined).map(k => [k, source[k]]))
}

export function memoryEnvironment(source) {
  const env = helperEnvironment(source)
  if (source.ICHNORA_SOCKET) env.ICHNORA_SOCKET = source.ICHNORA_SOCKET
  return env
}

function run(program, args, env = helperEnvironment(process.env)) {
  return execFileSync(program, args, {
    env,
    encoding: 'utf8', timeout: 5000, maxBuffer: 256 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function show(unit) {
  const keys = 'LoadState,ActiveState,MainPID,InvocationID,FragmentPath,NeedDaemonReload'
  const output = run('systemctl', ['show', '-p', keys, '--', unit])
  return Object.fromEntries(output.split('\n').map(line => {
    const i = line.indexOf('=')
    return [line.slice(0, i), line.slice(i + 1)]
  }))
}

function storeRoot(path) {
  return path?.match(/^\/nix\/store\/[0-9a-z]{32}-[A-Za-z0-9+._?=-]+(?=\/|$)/)?.[0] ?? null
}

const host = {
  show,
  fragment: realpathSync,
  executable: pid => readlinkSync(`/proc/${pid}/exe`),
  references: root => run('nix-store', ['--query', '--references', root]).split('\n').filter(Boolean),
}

export function inspect(unit, io = host) {
  if (!/^[A-Za-z0-9_][A-Za-z0-9._@:-]*\.service$/.test(unit) || unit.length > 255) {
    throw new Error('Expected a simple system service name ending in .service')
  }
  const state = io.show(unit)
  const { MainPID: pid, FragmentPath: path } = state
  const report = {
    unit, load: state.LoadState, active: state.ActiveState,
    needsReload: state.NeedDaemonReload, relation: 'unknown',
  }
  if (state.LoadState !== 'loaded') return report
  const fragment = path && io.fragment(path)
  report.unitFile = fragment
  report.unitStore = storeRoot(fragment)
  if (report.unitStore) report.references = io.references(report.unitStore)
  else if (fragment) report.relation = 'unit-outside-store'
  if (!/^[1-9][0-9]*$/.test(pid)) return report
  try {
    report.executable = io.executable(pid)
  } catch (error) {
    if (!['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) throw error
    report.unavailable = error.code
    return report
  }
  const after = io.show(unit)
  if (Object.keys(state).some(key => state[key] !== after[key]) ||
      (path && io.fragment(path) !== fragment) || io.executable(pid) !== report.executable) {
    throw new Error('Service changed during inspection. Retry the observation.')
  }
  const live = storeRoot(report.executable)
  if (live && report.references) {
    report.relation = report.references.includes(live) ? 'direct' : 'no-direct-reference'
  }
  return report
}

export function recall(unit, execute = run) {
  return recallContext('NixOS service ' + unit, execute)
}

export function recallContext(goal, execute = run) {
  const query = (...args) => {
    const bundled = fileURLToPath(new URL('../ichnora', import.meta.url))
    const reply = JSON.parse(execute(existsSync(bundled) ? bundled : 'ichnora', args, memoryEnvironment(process.env)))
    if (!reply.ok) throw new Error('Ichnora request failed')
    return reply.result
  }
  const { scope, scope_gap } = query('status')
  if (!scope?.project_id || !scope.worktree) {
    return { available: false, reason: scope_gap ?? 'No project scope' }
  }
  const result = query('context', '--max-bytes', '3000', '--', goal)
  if (scope.project_id !== result.scope?.project_id || scope.worktree !== result.scope.worktree) {
    throw new Error('Ichnora scope changed. Discarding context.')
  }
  return { available: true, scope, context: result.context ?? null }
}
