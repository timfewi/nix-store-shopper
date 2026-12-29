import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai'
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'

export async function connect(modelId) {
  if (modelId === 'local') return (await import('./local.mjs')).startLocal()
  const models = createModels()
  let model, fake
  if (modelId === 'offline') {
    fake = fauxProvider()
    models.setProvider(fake.provider)
    model = fake.getModel()
  } else if (modelId.startsWith('claude-')) {
    models.setProvider(anthropicProvider())
    model = models.getModel('anthropic', modelId)
    if (!model) throw new Error('Unknown Anthropic model in Pi catalog')
    if (!process.env.ANTHROPIC_API_KEY) throw new Error('Use the SecretSpec anthropic profile')
  } else {
    if (!process.env.OPENAI_API_KEY) throw new Error('Set OPENAI_API_KEY through the SecretSpec chat profile')
    models.setProvider(openaiProvider())
    model = models.getModel('openai', modelId)
    if (!model) throw new Error('Unknown OpenAI model in Pi catalog')
  }
  let turn = 0
  return {
    model,
    streamFn: (...params) => models.streamSimple(...params),
    ...(fake && { complete: prompt => 'Offline answer · ' + prompt.length + ' characters' }),
    prepare(message, files, plain, shell) {
      if (!fake) return
      turn++
      if (shell) {
        fake.setResponses([
          fauxAssistantMessage(fauxToolCall(shell, { [shell === 'bash' ? 'command' : 'code']: message }), { stopReason: 'toolUse' }),
          ({ messages }) => fauxAssistantMessage(messages.at(-1).content.map(part => part.text).join('')),
        ])
        return
      }
      const responses = []
      if (files.length) {
        responses.push(fauxAssistantMessage(fauxToolCall('read', { path: files[0], limit: 1 }), { stopReason: 'toolUse' }))
      }
      responses.push(fauxAssistantMessage('Offline turn ' + turn + ' · ' + (plain ? 'baseline' : 'Linux context') + ' · ' + message))
      fake.setResponses(responses)
    }
  }
}
