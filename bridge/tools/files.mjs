import { lstatSync, realpathSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { Type } from 'typebox'

// Keep the schema and each page small enough for a local model.
export function pagedRead(tool) {
  return {
    ...tool,
    description: 'Read up to 60 lines of a selected file. Offset starts at line 1.',
    parameters: Type.Object({
      path: Type.String(),
      offset: Type.Optional(Type.Integer({ minimum: 1 })),
    }),
    async execute(id, { path, offset }, ...rest) {
      const result = await tool.execute(id, { path, offset, limit: 60 }, ...rest)
      const text = result.content.map(part => part.text || '').join('\n')
      let page = text
      if (text.length > 4096) {
        const end = text.lastIndexOf('\n', 4096)
        const start = offset ?? 1
        if (end < 0) {
          page = text.slice(0, 4096) + '\n[long line truncated, next offset ' + (start + 1) + ']'
        } else {
          // Pi can append a blank separator and a notice after the source.
          const count = result.details?.truncation?.outputLines ?? 60
          const lines = text.slice(0, end).split('\n', Math.min(60, count))
          page = lines.join('\n') + '\n[next offset ' + (start + lines.length) + ']'
        }
      }
      return { content: [{ type: 'text', text: page }], details: {} }
    },
  }
}

// Explicit file access for trusted checkouts. Isolation belongs to the guest.
export function allowedFile(name) {
  const full = resolve(name)
  if (!full.startsWith(process.cwd() + sep) || realpathSync(full) !== full ||
      !lstatSync(full).isFile() || name.split('/').some(part => part.startsWith('.'))) {
    throw new Error('Expected a regular project file without hidden paths or symlinks')
  }
  return full
}

export function restrict(tool, files) {
  return {
    ...tool,
    async execute(id, args, ...rest) {
      if (!files.includes(args.path)) throw new Error('File outside this session')
      const path = allowedFile(args.path)
      return tool.execute(id, { ...args, path }, ...rest)
    },
  }
}
