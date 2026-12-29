// An offline test double that solves a task with one shell sub-query.
import { createServer } from 'node:http'
import assert from 'node:assert/strict'

const args = process.argv.slice(2)
const socket = args[args.indexOf('--host') + 1]
const commands = ['ask "Which word?" < value > value.new', 'mv value.new value; cat value']

const server = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const { messages, tools } = JSON.parse(body)
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const chunk = (delta, finish_reason = null) => {
    const data = { id: 'test', object: 'chat.completion.chunk', model: 'local',
      choices: [{ index: 0, delta, finish_reason }] }
    res.write('data: ' + JSON.stringify(data) + '\n\n')
  }
  chunk({ role: 'assistant' })
  const results = messages.filter(m => m.role === 'tool')
  if (!tools?.length) {
    assert.equal(messages.length, 2)
    assert.match(JSON.stringify(messages[1].content), /Which word\?.*bad/)
    chunk({ content: 'good' })
    chunk({}, 'stop')
  } else if (results.length < commands.length) {
    assert.match(messages[0].content, /\/context\/skills/)
    chunk({ tool_calls: [{ index: 0, id: 'call' + results.length, type: 'function',
      function: { name: 'bash', arguments: JSON.stringify({ command: commands[results.length] }) } }] })
    chunk({}, 'tool_calls')
  } else {
    assert.match(JSON.stringify(results.at(-1).content), /good/)
    chunk({ content: 'solved' })
    chunk({}, 'stop')
  }
  res.end('data: [DONE]\n\n')
})
server.listen(socket, () => console.error('listening on unix://' + socket))
