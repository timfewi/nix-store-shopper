import { flyTool } from './fly.mjs'
import { nixTool } from './nix.mjs'
import { allowedFile, pagedRead, restrict } from './files.mjs'
import { createReadTool, createEditTool } from '../pi/dist/core/tools/index.js'
import { Type } from 'typebox'
import { inspect, recall } from './evidence.mjs'

function evidenceTool(name, description, get) {
  return {
    name, label: name, description,
    parameters: Type.Object({ unit: Type.String({ pattern: '^[a-zA-Z0-9_][a-zA-Z0-9_.@:-]*\\.service$' }) }),
    async execute(id, { unit }) {
      const details = get(unit)
      return { content: [{ type: 'text', text: JSON.stringify(details) }], details }
    },
  }
}

export function sessionTools(args, local) {
  if (args.some(arg => arg.startsWith('--') && !['--plain', '--edit', '--memory', '--fly', '--nix', '--shell'].includes(arg))) {
    throw new Error('Unknown chat option')
  }
  const files = args.filter(a => !a.startsWith('--'))
  for (const file of files) allowedFile(file)
  const tools = []
  if (args.includes('--nix')) tools.push(nixTool())
  if (args.includes('--fly')) tools.push(flyTool())
  if (files.length) {
    const read = createReadTool(process.cwd())
    tools.push(restrict(local ? pagedRead(read) : read, files))
    if (args.includes('--edit')) tools.push(restrict(createEditTool(process.cwd()), files))
  }
  const plain = args.includes('--plain')
  if (!plain && process.platform === 'linux') tools.push(evidenceTool('service_snapshot', 'Inspect a systemd unit and Nix store references', inspect))
  if (args.includes('--memory')) tools.push(evidenceTool('project_memory', 'Recall Ichnora service history', recall))

  return { tools, files, plain }
}
