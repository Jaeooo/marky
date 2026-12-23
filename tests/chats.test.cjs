const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { Chats } = loadTs(resolve('src/main/chats.ts'))
const ask = (chat, text) => chat.messages.push({ role: 'user', text, askedAt: 1 })
const titles = (chats) => Array.from(chats.list('a.md'), (chat) => chat.messages[0]?.text)

test('a new chat keeps the earlier ones, across restarts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-chats-'))
  const start = () => new Chats(() => join(dir, 'agent', 'a.json'))
  const chats = start()
  const [first] = chats.list('a.md')
  ask(first, 'one')
  chats.save('a.md', first)
  chats.open('a.md')
  chats.open('a.md') // an unused new chat is not kept
  ask(chats.list('a.md')[0], 'two')
  chats.save('a.md', chats.list('a.md')[0])
  assert.deepEqual(titles(start()), ['two', 'one'])

  chats.open('a.md', first)
  assert.deepEqual(titles(start()), ['one', 'two'])

  // Deleted while an answer was coming: it does not come back.
  chats.clear()
  first.messages[0].text = 'changed'
  chats.save('a.md', first)
  assert.deepEqual(titles(start()), ['one', 'two'])
})

test('a file with a single conversation is read as one', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'muni-chats-')), 'a.json')
  const messages = [{ role: 'user', text: 'old', askedAt: 1 }]
  writeFileSync(file, JSON.stringify({ path: 'a.md', sessionId: 's', started: true, messages }))
  const [chat] = new Chats(() => file).list('a.md')
  assert.equal(chat.sessionId, 's')
  assert.equal(chat.messages[0].text, 'old')
})

test('chats are grouped by calendar day', () => {
  const { chatAge } = loadTs(resolve('src/renderer/src/chat-age.ts'))
  const now = new Date(2026, 11, 23, 0, 30)
  const at = (...date) => chatAge(new Date(2026, 11, ...date).getTime(), now)
  assert.equal(at(23, 0, 1), 'today')
  assert.equal(at(22, 23, 59), 'yesterday')
  assert.equal(at(21, 23, 59), 'week')
  assert.equal(at(16), 'week')
  assert.equal(at(15, 23, 59), 'older')
})
