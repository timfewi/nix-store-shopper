import { flyTool } from './fly.mjs'
import { nixTool } from './nix.mjs'
import { allowedFile, pagedRead, restrict } from './files.mjs'
import { createReadTool, createEditTool } from '../pi/dist/core/tools/index.js'
import { Type } from 'typebox'
import { inspect, recall } from './evidence.mjs'

function evidenceTool(name, description, place, get) {
  return {
    name, place, label: name, description,
    parameters: Type.Object({ unit: Type.String({ pattern: '^[a-zA-Z0-9_][a-zA-Z0-9_.@:-]*\\.service$' }) }),
    async execute(id, { unit }) {
      const details = get(unit)
      return { content: [{ type: 'text', text: JSON.stringify(details) }], details }
    },
  }
}

/**
 * Every tool names the place where it runs. A guest session gets host tools only on request:
 * files that the user listed, --nix, --memory and --host.
 */
export function sessionTools(args, local) {
  if (args.some(arg => arg.startsWith('--') && !['--plain', '--edit', '--memory', '--fly', '--nix', '--shell', '--host'].includes(arg))) {
    throw new Error('Unknown chat option')
  }
  const files = args.filter(a => !a.startsWith('--'))
  for (const file of files) allowedFile(file)
  const tools = []
  if (args.includes('--nix')) tools.push({ ...nixTool(), place: 'host' })
  if (args.includes('--fly')) tools.push({ ...flyTool(), place: 'cloud' })
  if (files.length) {
    const read = createReadTool(process.cwd())
    tools.push({ ...restrict(local ? pagedRead(read) : read, files), place: 'host' })
    if (args.includes('--edit')) tools.push({ ...restrict(createEditTool(process.cwd()), files), place: 'host' })
  }
  const plain = args.includes('--plain')
  const inspects = !plain && process.platform === 'linux' && (!args.includes('--shell') || args.includes('--host'))
  if (inspects) tools.push(evidenceTool('service_snapshot', 'Inspect a systemd unit and Nix store references on the host', 'host', inspect))
  if (args.includes('--memory')) tools.push(evidenceTool('project_memory', 'Recall Ichnora service history', 'memory', recall))

  return { tools, files, plain }
}
