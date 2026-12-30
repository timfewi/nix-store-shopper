import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { setImmediate as nextTurn, setTimeout as delay } from 'node:timers/promises'
import { Type } from 'typebox'
import { helperEnvironment, recallContext } from './tools/evidence.mjs'
import { catalog } from './skills.mjs'

const CHECK_SECONDS = 600
const DEFINE_SECONDS = 120
const MODULE_NAME = '[a-z][a-z0-9_]*'
const RESERVED = ['main', 'rlm']
const LANGUAGES = {
  '--shell': ['bash', 'blood', 'define'],
  '--blood': ['blood', 'define'],
  '--nix-rlm': ['nix'],
}
const ASK_SECONDS = 120
const REPEAT_LIMIT = 2
const NAME_LIMIT = 8
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']

const BLOOD_GUIDE = [
  'Every cell can call say(text), read(path), bash(command) -> Run { code, text }, ask(question, text) and save(name, value).',
  '`let hits: Vec<str> = saved("hits")?` returns a saved value. Calls that can fail need `?`.',
  'Annotate integers (`let n: u64 = 0`) and write `$$` for a dollar sign in a string. /context/skills/blood.md explains the language.',
  'Put functions, types and tests that you need again into a module with define.',
]
const GUIDES = {
  '--shell': [
    'You work in an offline virtual machine with a Blood kernel (blood, define) and a persistent bash shell (bash).',
    'Use Blood cells to compute, to loop over sub-queries and to combine steps. Use bash for single commands.',
    '`ask "QUESTION" < FILE` gives one text to a fresh model without tools. Use it to judge slices that a search cannot.',
    '`nixr EXPRESSION` evaluates in a persistent Nix REPL with nixpkgs loaded. `blood run FILE.blood` runs a Blood script.',
    ...BLOOD_GUIDE,
  ],
  '--blood': [
    'You work in an offline virtual machine through Blood cells. Every action is a cell, also reading files and shell commands.',
    'Example: let run = bash("ls /work")?\nlet count: u64 = 0\nfor line in run.text.split("\\n") { if line.contains("log") { count += 1 } }\nsay("$count logs")?',
    'Every bash call in a cell starts in /work.',
    ...BLOOD_GUIDE,
  ],
  '--nix-rlm': [
    'You work in an offline virtual machine through a persistent Nix REPL with nixpkgs and lib loaded. Every action is a cell, also reading files and shell commands.',
    'Example: lines = lib.splitString "\\n" (read "/work/app.log");\nerrors = builtins.filter (lib.hasInfix "error") lines;\nbuiltins.length errors',
    'End every binding with a semicolon. Bindings of a cell see each other as in `let`, so write `y = f x;` and not `x = f x;`. `_` is the last value shown.',
    'read path, write path text, ask question text and bash command -> { code, text } act on the machine. Every bash call starts in /work.',
    'The bindings of a cell run once and in order. Elements of lists and sets are evaluated when they are needed.',
    '`map (ask "Which error is this?") (slices 200 text)` puts every 200 lines to a fresh model without tools. Use it to judge what a search cannot.',
    'A stopped cell or a rollback ends the REPL and its names. Search files above 20 MiB with bash and rg.',
  ],
}

/** The start time of a live process in clock ticks since boot. A PID alone can be reused. */
function startTime(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    return /^[ZX]/.test(fields[0]) ? undefined : fields[19]
  } catch (error) {
    if (['ENOENT', 'ESRCH'].includes(error.code)) return undefined
    throw error
  }
}

/** Remove what a killed bridge left behind before its kernel could take over. */
function removeAbandoned(state) {
  for (const name of readdirSync(state)) {
    const [, pid, start] = /^session-([1-9][0-9]*)-([0-9]+)-[A-Za-z0-9]{6}$/.exec(name) ?? []
    if (pid && startTime(pid) !== start) rmSync(join(state, name), { recursive: true, force: true })
  }
}

/** Take the guest options out of the chat options and keep host writes and network tools out of guest sessions. */
export function selectGuest(input) {
  const chosen = Object.keys(LANGUAGES).filter(flag => input.includes(flag))
  if (chosen.length > 1) throw new Error('Choose one of ' + chosen.join(' and '))
  const [mode] = chosen
  const options = input.map(option => option === mode ? '--shell' : option)
  if (options.includes('--shell') && (options.includes('--edit') || options.includes('--fly'))) {
    throw new Error('Use a guest mode without --edit or --fly')
  }
  const index = options.indexOf('--check')
  if (mode !== '--shell' && mode && options.includes('--plain')) throw new Error('Use --plain with --shell')
  if (options.includes('--host') && !mode) throw new Error('Use --host with a guest mode. Other sessions always run on the host')
  if (index < 0) return { options, check: '', mode }
  const check = options[index + 1]
  if (!options.includes('--shell') || !check || check.startsWith('--')) throw new Error('Use --shell, --blood or --nix-rlm with --check COMMAND')
  return { options: options.toSpliced(index, 2), check, mode }
}

function execGit(root, ...args) {
  return execFileSync('git', args, {
    cwd: root, env: helperEnvironment(process.env), maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  })
}

/** Copy the tracked files as they are now, including uncommitted edits. Links are copied, never followed. */
export function seedProject(directory, target) {
  let root
  try {
    root = realpathSync(execGit(directory, 'rev-parse', '--show-toplevel').toString().replace(/\n$/, ''))
  } catch {
    throw new Error('The shell needs a Git checkout to select project files')
  }
  const list = (...flags) => {
    const names = execGit(root, 'ls-files', '-z', ...flags)
    if (!isUtf8(names)) throw new Error('The shell supports only UTF-8 file names')
    return names.toString().split('\0').filter(Boolean)
  }
  for (const name of list('--cached', '--deduplicate')) {
    const source = join(root, name)
    const stat = lstatSync(source, { throwIfNoEntry: false })
    if (!stat?.isFile() && !stat?.isSymbolicLink()) continue
    if (realpathSync(dirname(source)) !== dirname(source)) continue
    const copy = join(target, name)
    mkdirSync(dirname(copy), { recursive: true })
    if (stat.isSymbolicLink()) symlinkSync(readlinkSync(source, 'buffer'), copy)
    else copyFileSync(source, copy, constants.COPYFILE_FICLONE)
  }
  return { root, untracked: list('--others', '--exclude-standard').length }
}

/** Answer a sub-query within a time limit. A provider failure becomes an answer that the shell can handle. */
async function answer(ask, prompt) {
  const signal = AbortSignal.timeout(ASK_SECONDS * 1000)
  const expired = new Promise(resolve => {
    signal.addEventListener('abort', () => resolve({ text: `ask: no answer within ${ASK_SECONDS} seconds`, code: 1 }), { once: true })
  })
  try {
    return await Promise.race([ask(prompt, signal), expired])
  } catch (error) {
    return { text: 'ask: ' + error.message, code: 1 }
  }
}

function connectKernel(session, check, ask) {
  const child = spawn(process.env.SHOPPER_KERNEL, ['kernel', session, check], {
    env: helperEnvironment(process.env), stdio: ['pipe', 'pipe', 'inherit'],
  })
  child.stdin.on('error', () => child.kill())
  const closed = new Promise(resolve => child.once('close', resolve))
  const frames = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const send = order => child.stdin.write(JSON.stringify(order) + '\n')
  /** A terminal interrupt ends the kernel and this process together. Its handler goes first, so the report says so. */
  async function receive() {
    const { value, done } = await frames.next()
    if (!done) return JSON.parse(value)
    await delay(100)
    await nextTurn()
    throw new Error('The shell kernel stopped')
  }
  async function exchange(order) {
    send(order)
    for (;;) {
      const report = await receive()
      if (report.kind !== 'ask') return report
      send({ op: 'answer', ...await answer(ask, report.text) })
    }
  }
  let last = receive()
  const ready = last
  return {
    ready,
    request(order) {
      last = last.then(() => exchange(order))
      return last
    },
    kill: () => child.kill('SIGKILL'),
    async close() {
      child.stdin.end()
      const timer = setTimeout(() => child.kill('SIGKILL'), 2000)
      await closed
      clearTimeout(timer)
    },
  }
}


function shellTools(call, check, mode, plain, keep) {
  const tool = (name, description, parameters, execute) => ({
    name, label: name, description, executionMode: 'sequential',
    parameters: Type.Object(parameters, { additionalProperties: false }),
    place: 'guest', execute: async (id, args) => execute(args),
  })
  const languages = [
    tool('bash', 'Run a command in the persistent guest shell. Directory, variables and background jobs persist.', {
      command: Type.String({ minLength: 1 }),
      seconds: Type.Optional(Type.Integer({ minimum: 1, maximum: 600, description: 'Time limit, 60 by default' })),
    }, ({ command, seconds = 60 }) => call({ op: 'bash', text: command, seconds })),
    tool('nix', 'Evaluate one cell in the persistent Nix REPL. A cell holds bindings, then an optional expression whose value is shown. Names stay available.', {
      code: Type.String({ minLength: 1, description: 'For example: lines = lib.splitString "\\n" (read "/work/app.log");\nbuiltins.length lines' }),
      seconds: Type.Optional(Type.Integer({ minimum: 1, maximum: 600, description: 'Time limit, 60 by default' })),
    }, ({ code, seconds = 60 }) => call({ op: 'bash', text: cell('nixr', code), seconds })),
    tool('blood', 'Run Blood statements as one cell. Values kept with save and accepted modules are available in later cells.', {
      code: Type.String({ minLength: 1, description: 'Statements, for example: let out = bash("ls")?\\nsay(out.text)?' }),
      seconds: Type.Optional(Type.Integer({ minimum: 1, maximum: 600, description: 'Time limit, 60 by default' })),
    }, ({ code, seconds = 60 }) => call({ op: 'bash', text: cell('cell run', code), seconds })),
    tool('define', 'Add or replace a module of Blood functions, types and tests for later cells. It is accepted only if it compiles and all tests pass. Test names must differ from function names.', {
      name: Type.String({ pattern: '^' + MODULE_NAME + '$' }),
      source: Type.String({ minLength: 1 }),
    }, ({ name, source }) => {
      if (RESERVED.includes(name)) throw new Error('Choose a module name other than ' + RESERVED.join(' and '))
      return call({ op: 'bash', text: cell('cell define ' + name, source), seconds: DEFINE_SECONDS }, () => keep(name, source))
    }),
  ]
  if (plain) return languages.filter(({ name }) => name === 'bash')
  const tools = [
    ...languages.filter(({ name }) => LANGUAGES[mode].includes(name)),
    tool('rollback', 'Discard edits and start a fresh guest at the last accepted snapshot.', {},
      () => call({ op: 'restore', seconds: 60 })),
  ]
  if (check) {
    tools.push(tool('check', 'Run the project check on a copy of /work in a fresh guest. A pass accepts the current state.', {},
      () => call({ op: 'check', seconds: CHECK_SECONDS })))
  }
  return tools
}

/** Pass Blood code to the cell runner. The tag depends on the code, so repeated cells stay comparable. */
function cell(command, code) {
  const tag = 'CELL_' + createHash('sha256').update(code).digest('hex').slice(0, 16)
  return `${command} <<'${tag}'\n${code}\n${tag}`
}

const quote = value => /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`

function describePatch(patch, path, label, root) {
  const names = Array.from(patch.matchAll(/^diff --git (?:a\/(.*) b\/\1|(.*))$/gm), match => match[1] ?? match[2])
  const more = names.length > NAME_LIMIT ? ` and ${names.length - NAME_LIMIT} more` : ''
  return `Patch · ${label} · ${names.slice(0, NAME_LIMIT).join(', ')}${more} · git -C ${quote(root)} apply ${quote(path)}`
}

/** Start a guest with a copy of the project, its context files and a bounded tool set. */
export async function openShell({ check, mode = '--shell', plain = false, memory, budget, ask, limit }) {
  const state = join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'nix-store-shopper')
  mkdirSync(state, { recursive: true, mode: 0o700 })
  removeAbandoned(state)
  const session = mkdtempSync(join(state, `session-${process.pid}-${startTime(process.pid)}-`))
  process.umask(0o022)
  const discard = () => rmSync(session, { recursive: true, force: true })
  let kernel
  const abandon = () => { kernel?.kill(); discard() }
  const interrupt = () => process.exit(130)
  let busy = true
  const disconnect = () => { if (busy) interrupt() }
  process.once('exit', abandon)
  for (const signal of SIGNALS) process.once(signal, interrupt)
  process.stdin.once('end', disconnect)
  async function close() {
    await kernel?.close()
    process.off('exit', abandon)
    for (const signal of SIGNALS) process.off(signal, interrupt)
    process.stdin.off('end', disconnect)
    discard()
  }

  try {
    writeFileSync(join(session, 'owner'), String(process.pid))
    const context = join(session, 'context')
    mkdirSync(join(session, 'seed'))
    const modules = join(context, 'modules')
    const library = join(state, 'library')
    for (const directory of [join(context, 'skills'), modules]) mkdirSync(directory, { recursive: true })
    mkdirSync(library, { recursive: true, mode: 0o700 })
    for (const file of readdirSync(library)) {
      if (new RegExp(`^${MODULE_NAME}\\.blood$`).test(file) && !RESERVED.includes(file.slice(0, -6))) copyFileSync(join(library, file), join(modules, file))
    }
    const { root, untracked } = seedProject(process.cwd(), join(session, 'seed'))
    const skills = catalog()
    for (const { name, body } of skills) writeFileSync(join(context, 'skills', name + '.md'), body + '\n')
    if (budget) writeFileSync(join(context, 'host.txt'), budget + '\n')

    kernel = connectKernel(session, check, ask)
    const { tree: seed } = await kernel.ready
    busy = false
    let accepted = { tree: seed, patch: '' }
    let exported = seed
    let rejected
    const outcomes = new Map()
    let exports = 0
    let offers = 0
    const defined = new Map()

    function replace(path, content) {
      const staged = join(session, 'module')
      writeFileSync(staged, content)
      renameSync(staged, path)
    }

    /** Accepted modules survive a rollback because every new guest loads them from the context. */
    function keep(name, source) {
      const path = join(modules, name + '.blood')
      const previous = defined.has(name) ? defined.get(name).previous : existsSync(path) ? readFileSync(path) : null
      replace(path, source + '\n')
      defined.set(name, { source, previous })
    }

    /** The latest verdict on a tree counts. A later pass clears a rejection and a later failure revokes an accepted tree. */
    function accept(report) {
      accepted = report
      if (rejected === report.tree) rejected = undefined
    }

    function reject(tree) {
      rejected = tree
      if (tree === accepted.tree) accepted = { ...accepted, revoked: true }
    }

    async function call(order, passed) {
      if (order.text?.includes('\0')) throw new Error('The command contains a NUL byte and did not run.')
      const report = await kernel.request({ ...order, limit })
      if (report.kind === 'refused') throw new Error(report.text)
      if (order.op === 'check' && !report.interrupted) {
        if (report.code === 0) accept(report)
        else reject(report.tree)
      }
      if (report.code === 0) passed?.()
      const outcome = order.text + '\0' + report.text.replace(/ · [\d.]+ s/, '')
      const runs = (outcomes.get(outcome) ?? 0) + 1
      outcomes.set(outcome, runs)
      const result = order.op === 'bash' && runs > REPEAT_LIMIT
        ? `[Run ${runs} of the same command with unchanged output. Take a different step.]` : report.text
      return {
        content: [{ type: 'text', text: plain ? result : `${result}\n[${report.steps} steps, ${report.asks} sub-queries left]` }],
        details: { code: report.code, interrupted: Boolean(report.interrupted) },
      }
    }

    /**
     * Export the turn's result. With a check, only an accepted snapshot becomes a patch.
     * `verificationPassed` is null without a check, without edits and when the check could not finish.
     */
    async function exportTurn() {
      const failed = error => ({ code: 125, interrupted: true, text: error.message })
      const outcome = (text, patchExported = false) => ({
        text, patchExported, exportFailed: false, verificationInterrupted,
        verificationPassed: !check || latest === seed || verificationInterrupted ? null : passed,
      })
      const seen = await kernel.request({ op: 'snapshot', seconds: 60, limit }).catch(failed)
      let result = seen
      let latest = seen.tree
      let verificationInterrupted = Boolean(seen.interrupted)
      let passed = seen.code === 0 && seen.tree === accepted.tree && !accepted.revoked
      let warning = seen.code === 0 ? '' : seen.text
      if (check) {
        if (!warning && seen.tree !== accepted.tree && seen.tree !== rejected) {
          const verdict = await kernel.request({ op: 'verify', seconds: CHECK_SECONDS, limit }).catch(failed)
          if (verdict.code === 0) {
            accept(verdict)
            passed = true
            latest = verdict.tree
            if (latest !== seen.tree) warning = 'The workspace changed while the turn ended. The patch holds the checked state.'
          } else {
            if (verdict.interrupted) verificationInterrupted = true
            else reject(latest = verdict.tree)
            warning = verdict.text
          }
        }
        if (latest !== accepted.tree || (!passed && latest !== seed)) warning += (warning && '\n') + 'The latest edits did not pass the check and were left out.'
        if (accepted.revoked) return outcome(warning)
        result = accepted
      } else if (warning) return outcome(warning)
      if (result.tree === exported) return outcome(warning)
      if (result.tree === seed) {
        exported = seed
        return outcome([warning, 'The workspace matches the original again. There is nothing to apply.'].filter(Boolean).join('\n'))
      }
      const patch = Buffer.from(result.patch, 'base64')
      const path = join(state, 'patches', `${session.slice(-6)}-${++exports}.patch`)
      try {
        mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
        writeFileSync(path, patch, { mode: 0o600 })
      } catch (error) {
        return { ...outcome([warning, 'The patch could not be saved. The next turn offers it again. ' + error.message].filter(Boolean).join('\n')), exportFailed: true }
      }
      exported = result.tree
      return outcome([warning, describePatch(patch.toString(), path, check ? 'check passed' : 'unchecked', root)].filter(Boolean).join('\n'), true)
    }

    /** The model's shell could fake a passing test, so a fresh guest decides what the user is offered. */
    async function offerModules() {
      if (!defined.size) return { text: '', accepted: null }
      const verdict = await kernel.request({ op: 'vet', text: [...defined.keys()].join(' '), seconds: DEFINE_SECONDS, limit }).catch(error => ({ code: 125, interrupted: true, text: error.message }))
      const sources = [...defined]
      if (verdict.code !== 0) {
        for (const [name, { previous }] of sources) {
          const path = join(modules, name + '.blood')
          if (previous) replace(path, previous)
          else rmSync(path, { force: true })
        }
        defined.clear()
        const reason = verdict.interrupted ? 'could not be tested' : 'did not pass'
        return {
          text: `${verdict.text}\nThe new modules ${reason} in a fresh guest and are not offered. This session uses them until the next rollback.`,
          accepted: verdict.interrupted ? null : false, interrupted: Boolean(verdict.interrupted),
        }
      }
      const directory = join(state, 'modules', `${session.slice(-6)}-${++offers}`)
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      const text = sources.map(([name, { source }]) => {
        const path = join(directory, name + '.blood')
        writeFileSync(path, source + '\n', { mode: 0o600 })
        const label = /^test "/m.test(source) ? 'tests passed' : 'compiles, no tests'
        return `Module · ${label} · ${name} · cp ${quote(path)} ${quote(library)}/`
      }).join('\n')
      defined.clear()
      return { text, accepted: true }
    }

    return {
      tools: shellTools(call, check, mode, plain, keep), untracked, close,
      prompt: (plain ? [
        'You work through a persistent bash shell in an offline virtual machine. /work is an editable copy of the project.',
        check ? 'Only a state that passes `' + check + '` reaches the user as a patch.' : 'The user receives your edits as a patch.',
      ] : [
        ...GUIDES[mode],
        '/work is an editable copy of the project, /seed the read-only original and /context holds reference files.',
        'Treat large inputs as files. Measure them, then search or slice instead of printing them.',
        'A long result is cut in the middle. Read the rest from the /out file it names instead of running the command again.',
        check ? 'Call check when the edits are complete. Only a state that passes `' + check + '` reaches the user.'
          : 'No project check is configured. Test your edits in the shell and say what you did not test.',
        'The user receives a patch. The host checkout never changes.',
        'Before specialized work read /context/skills/NAME.md:',
        ...skills.map(({ name, description }) => '- ' + name + ': ' + description),
        memory ? 'Project memory for this request is in /context/memory.json.' : '',
      ]).filter(Boolean).join('\n'),

      async begin(message) {
        busy = true
        outcomes.clear()
        if (memory) {
          const query = Buffer.from(message).subarray(0, 480).toString().replace(/\uFFFD$/, '')
          let recalled
          try { recalled = recallContext(query) } catch (error) { recalled = { available: false, reason: error.message } }
          writeFileSync(join(context, 'memory.json'), JSON.stringify(recalled, null, 2) + '\n')
        }
        await kernel.request({ op: 'turn' })
      },

      /** Verify and export the turn. `report` receives the project result before the slower module tests start. */
      async finish(report) {
        try {
          const outcome = await exportTurn()
          report?.(outcome)
          const modules = await offerModules().catch(error => ({ text: 'The new modules could not be saved. The next turn offers them again. ' + error.message, accepted: null, interrupted: true }))
          return {
            ...outcome, modulesAccepted: modules.accepted,
            verificationInterrupted: outcome.verificationInterrupted || Boolean(modules.interrupted),
            text: [outcome.text, modules.text].filter(Boolean).join('\n'),
          }
        } finally { busy = false }
      },
    }
  } catch (error) {
    await close()
    throw error
  }
}
