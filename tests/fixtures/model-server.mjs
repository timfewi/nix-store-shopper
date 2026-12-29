// An offline test double for the llama.cpp streaming endpoint.
import { createServer } from 'node:http'
import assert from 'node:assert/strict'

const args = process.argv.slice(2)
const socket = args[args.indexOf('--host') + 1]
assert.ok(socket.endsWith('/llama.sock'))
assert.ok(args.includes('--offline') && args.includes('--no-agent'))
assert.ok(!process.env.OPENAI_API_KEY && !process.env.ANTHROPIC_API_KEY)

const server = createServer(async (req, res) => {
  assert.equal(req.url, '/v1/chat/completions')
  let body = ''
  for await (const chunk of req) body += chunk
  const { messages, stream } = JSON.parse(body)
  assert.equal(stream, true)
  assert.match(messages[0].content, /Skill blood\n/)
  assert.doesNotMatch(messages[0].content, /\n\nFiles available/)
  const repeat = messages.some(m => m.role === 'user' && JSON.stringify(m.content).includes('loop'))
  const last = messages.at(-1)
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const chunk = (delta, finish_reason = null) => {
    const data = { id: 'test', object: 'chat.completion.chunk', model: 'local',
      choices: [{ index: 0, delta, finish_reason }] }
    res.write('data: ' + JSON.stringify(data) + '\n\n')
  }
  chunk({ role: 'assistant' })
  if (last.role === 'user' || repeat) {
    chunk({ tool_calls: [{ index: 0, id: 'call' + messages.length, type: 'function',
      function: { name: 'read', arguments: JSON.stringify({ path: 'cli/package.blood' }) } }] })
    chunk({}, 'tool_calls')
  } else {
    assert.equal(last.role, 'tool')
    assert.match(JSON.stringify(last.content), /toolchain/)
    chunk({ content: 'socket ' })
    chunk({ content: 'verified' })
    chunk({}, 'stop')
  }
  res.end('data: [DONE]\n\n')
})
server.listen(socket, () => console.error('listening on unix://' + socket))
