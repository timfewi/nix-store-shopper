// A test double for the Blood kernel. The last bash command names the workspace tree.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const [, session, check] = process.argv.slice(2)
const reply = report => console.log(JSON.stringify({ text: '', code: 0, tree: '', patch: '', steps: 9, asks: 9, ...report }))
const patch = tree => Buffer.from(tree === 'seed' ? '' : 'diff --git a/value b/value\n' + tree + '\n').toString('base64')
let tree = 'seed'
let accepted = 'seed'
let checks = 0
let unlucky = true
reply({ kind: 'ready', tree })
for await (const line of createInterface({ input: process.stdin })) {
  const { op, text } = JSON.parse(line)
  if (op === 'turn') reply({ kind: 'done' })
  else if (op === 'answer') reply({ kind: 'done', text: 'answered ' + text })
  else if (op === 'bash' && text === 'ask') reply({ kind: 'ask', text: 'question' })
  else if (op === 'bash' && text === 'refuse') reply({ kind: 'refused', text: 'No shell steps left' })
  else if (op === 'bash' && text === 'context') {
    const memory = join(session, 'context/memory.json')
    reply({ kind: 'done', text: existsSync(memory) ? readFileSync(memory, 'utf8') : 'none' })
  } else if (op === 'bash' && text === 'stop') {
    process.exit(1)
  } else if (op === 'bash' && /^(cell|nixr) /.test(text)) {
    reply({ kind: 'done', code: text.includes('broken') ? 65 : 0, text })
  } else if (op === 'vet') {
    const modules = readdirSync(join(session, 'context/modules')).map(name => readFileSync(join(session, 'context/modules', name), 'utf8'))
    if (modules.some(source => source.includes('blocked'))) {
      rmSync(join(session, 'context/modules/second.blood'))
      mkdirSync(join(session, 'context/modules/second.blood'))
    }
    const lost = unlucky && modules.some(source => source.includes('unlucky'))
    if (lost) unlucky = false
    const code = lost ? 125 : modules.some(source => source.includes('faked')) ? 1 : 0
    reply({ kind: 'done', code, interrupted: lost, text: 'vetted ' + modules.length })
  } else if (op === 'bash') {
    tree = text
    reply({ kind: 'done' })
  } else if (op === 'check' || op === 'verify') {
    checks++
    if (tree === 'unlucky' && checks % 2) {
      reply({ kind: 'done', code: 125, interrupted: true, tree, text: 'no check guest' })
      continue
    }
    if (tree.startsWith('moving')) tree = tree.slice(7) || 'moved'
    const passed = (tree.startsWith(check) || tree === 'unlucky') && !(tree.endsWith('flaky') && checks % 2 === 0)
    if (passed) accepted = tree
    reply({ kind: 'done', code: passed ? 0 : 1, tree, patch: patch(tree), text: 'check run ' + checks })
  } else {
    if (op === 'restore') tree = accepted
    if (tree === 'unreadable') {
      reply({ kind: 'done', code: 125, interrupted: true, text: 'snapshot failed' })
      continue
    }
    reply({ kind: 'done', tree, patch: patch(tree) })
  }
}
