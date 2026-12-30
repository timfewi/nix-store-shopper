import test from 'node:test'
import assert from 'node:assert/strict'
import { guestPrompt, systemPrompt } from '../build/lib/prompt.mjs'

const chat = { tools: [], files: [], skills: [], calls: 12 }
const guest = { mode: '--shell', skills: [{ name: 'sample', description: 'Explain samples.', body: 'Hidden body' }] }

test('a host prompt names only the access that the session has', () => {
  const bare = systemPrompt(chat)
  assert.match(bare, /You have no shell/)
  assert.match(bare, /ends after 12 model calls/)
  assert.doesNotMatch(bare, /on the host|service_snapshot|Build guidance|undefined/)
  assert.ok(bare.length < 1500, 'the prompt leaves room in the context of a small local model')

  const read = systemPrompt({ ...chat, files: ['a.nix'], tools: [{ name: 'read' }, { name: 'service_snapshot' }], budget: '2 jobs' })
  assert.match(read, /You can read these files on the host\.[^\n]*\["a\.nix"\]/)
  assert.match(read, /service_snapshot describes the host/)
  assert.match(read, /Build guidance[^\n]*\n2 jobs$/)
  assert.match(systemPrompt({ ...chat, files: ['a.nix'], tools: [{ name: 'read' }, { name: 'edit' }] }), /You can read and edit these files/)
  assert.doesNotMatch(systemPrompt({ ...chat, files: ['a.nix'] }), /a\.nix/)
})

test('selected skills enter the prompt in full and guest skills by name', () => {
  assert.match(systemPrompt({ ...chat, skills: guest.skills }), /\nSkill sample\nHidden body$/)
  const prompt = guestPrompt(guest)
  assert.match(prompt, /- sample: Explain samples\./)
  assert.doesNotMatch(prompt, /Hidden body/)
})

test('a guest prompt describes its own mode, the check and the memory', () => {
  const prompt = systemPrompt({ ...chat, guest: guestPrompt({ ...guest, check: 'just test', memory: true }) })
  assert.match(prompt, /Only a state that passes `just test` reaches the user/)
  assert.match(prompt, /memory\.json/)
  assert.doesNotMatch(prompt, /You have no shell/)
  assert.match(guestPrompt(guest), /No project check is configured/)
  assert.doesNotMatch(guestPrompt(guest), /memory\.json/)
  assert.doesNotMatch(guestPrompt({ ...guest, mode: '--nix-rlm' }), /Blood|define/)
  assert.doesNotMatch(guestPrompt({ ...guest, mode: '--blood' }), /nixr/)
})
