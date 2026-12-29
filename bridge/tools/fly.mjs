import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Type } from 'typebox'

const topics = ['overview', 'apps', 'machine', 'volumes', 'sprites', 'sprites create',
  'sprites checkpoint', 'sprites fork', 'sprites exec', 'sprites services', 'sprites list']

function invoke(args) {
  const env = { FLY_NO_UPDATE_CHECK: '1', FLY_NO_PROMPT: '1' }
  for (const key of ['HOME', 'USER', 'PATH', 'SPRITE_TOKEN', 'SSL_CERT_FILE', 'XDG_CONFIG_HOME']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  try {
    return execFileSync(fileURLToPath(new URL('../flyctl', import.meta.url)), args, {
      env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000, maxBuffer: 256 * 1024,
    })
  } catch {
    throw new Error('Fly.io query failed. Check flyctl, the organization and login.')
  }
}

export function flyTool(run = invoke) {
  return {
    name: 'fly_read', label: 'Fly.io',
    description: 'Read flyctl help for a topic, or list project Sprite names in the configured organization.',
    parameters: Type.Object({ topic: Type.Union([...topics, 'project-sprites'].map(t => Type.Literal(t))) },
      { additionalProperties: false }),
    async execute(id, { topic }) {
      let text
      if (topic === 'project-sprites') {
        const prefix = 'nix-store-shopper-'
        const names = run(['sprites', 'list', '--org', process.env.FLY_ORG || 'personal',
          '--prefix', prefix, '--quiet']).split(/\r?\n/)
        text = JSON.stringify(names.filter(name => /^nix-store-shopper-[a-z0-9-]+$/.test(name)))
      } else {
        if (!topics.includes(topic)) throw new Error('Unsupported Fly.io topic')
        const path = topic === 'overview' ? [] : topic.split(' ')
        text = run([...path, '--help']).slice(0, 6000)
      }
      return { content: [{ type: 'text', text }], details: { topic } }
    },
  }
}
