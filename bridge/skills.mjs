import { readFileSync } from 'node:fs'

const root = new URL('./skills/', import.meta.url)
const { enabled, aliases } = JSON.parse(readFileSync(new URL('catalog.json', root), 'utf8'))
const names = new Set(enabled)
if (names.size !== enabled.length || enabled.some(name => !/^[a-z0-9-]+$/.test(name))
    || Object.values(aliases).some(name => !names.has(name))) {
  throw new Error('Invalid skill catalog')
}

function load(name) {
  const file = readFileSync(new URL(name + '/SKILL.md', root), 'utf8')
  const match = /^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n+([\s\S]+)$/.exec(file)
  if (match?.[1] !== name) throw new Error('Invalid skill document for ' + name)
  return { name, description: match[2], body: match[3].trim() }
}

export function catalog() {
  return enabled.map(load)
}

export function listSkills() {
  return catalog().map(({ name, description }) => name + '  ' + description).join('\n')
}

export function selectSkills(args) {
  const selected = new Set()
  const rest = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== '--skill' && !args[i].startsWith('--skill=')) {
      rest.push(args[i])
      continue
    }
    const value = args[i] === '--skill' ? args[++i] : args[i].slice(8)
    const name = Object.hasOwn(aliases, value) ? aliases[value] : value
    if (!names.has(name)) throw new Error('Unknown or missing skill. Run shopper skills.')
    selected.add(name)
  }
  return { args: rest, skills: Array.from(selected, load) }
}
