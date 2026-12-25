// The Ask panel in the running app, with stand-ins for Claude Code and Codex (fake-cli.cjs).
const assert = require('node:assert/strict')
const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} = require('node:fs')
const { tmpdir } = require('node:os')
const { delimiter, join, resolve } = require('node:path')
const { after, test } = require('node:test')
const { pdf } = require('./fixtures.cjs')
const { sleep, start } = require('./driver.cjs')

const root = mkdtempSync(join(tmpdir(), 'muni-agent-'))
const put = (name, data) => {
  mkdirSync(join(root, name, '..'), { recursive: true })
  writeFileSync(join(root, name), data)
  return join(root, name)
}
after(async () => {
  for (let i = 0; i < 40; i++)
    try {
      return rmSync(root, { recursive: true, force: true })
    } catch {
      await sleep(100)
    }
})

const log = join(root, 'calls.txt')
const calls = () =>
  existsSync(log)
    ? readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    : []
for (const name of ['claude', 'codex'])
  put(
    `bin/${name}.cmd`,
    `@"${process.execPath}" "${resolve(__dirname, 'fake-cli.cjs')}" ${name} %*\r\n`
  )
const pathName = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH')
const env = {
  FAKE_LOG: log,
  // Its own sessions, never the reader's: the test deletes them.
  CLAUDE_CONFIG_DIR: join(root, 'claude'),
  CODEX_HOME: join(root, 'codex'),
  [pathName]: join(root, 'bin') + delimiter + process.env[pathName]
}
const data = join(root, 'data')
put('data/settings.json', '{"language":"ko"}')

const LISTEN = `window.heard ??= (marky.onAgentEvent((e) => heard.push(e)), [])`

test('questions are answered, stopped, kept and deleted', async () => {
  const note = put('글/글.md', '# 제목\r\n\r\n둘째 줄\r\n')
  put('글/표.csv', '\ufeff이름,예산\n가,3\n')
  put('글/안/책.pdf', pdf(2))
  put('글/안/쪽.html', '<h1>제목</h1><script>x</script><p>글</p>')
  put('글/그림.png', '')
  let app = await start({ data, env, files: [note] })
  try {
    let doc = await app.doc(`document.body.innerText.includes('둘째 줄')`)
    await doc.run(`void (${LISTEN})`)
    let count = 0
    const ask = async (question, more = {}) => {
      const id = `q${++count}`
      const request = { id, model: 'claude-code:opus', question, ...more }
      await doc.run(`marky.agentAsk(${JSON.stringify(request)})`)
      return id
    }
    const ended = async (id) => {
      const events = await doc.until(
        `heard.some((e) => e.id === '${id}' && /^(done|error)$/.test(e.type)) && heard.filter((e) => e.id === '${id}')`
      )
      const text = events.map((e) => (e.type === 'delta' ? e.text : '')).join('')
      const { messages, pending } = await doc.run('marky.agentChat()')
      assert.equal(pending, null)
      const answer = messages.at(-1)
      assert.equal(answer.id, id)
      assert.equal(answer.text, text)
      return {
        events,
        answer,
        call: calls().findLast((call) => call.args[0] !== 'delete'),
        messages
      }
    }

    const statuses = await doc.run('marky.agentStatus()')
    assert.deepEqual(
      statuses.map((s) => [s.provider, s.installed, s.signedIn, s.account]),
      [
        ['claude-code', true, true, 'reader@example.com (max)'],
        ['codex', true, true, 'ChatGPT']
      ]
    )
    const models = await doc.run('marky.agentModels()')
    assert.deepEqual(models[0], {
      value: 'claude-code:opus',
      provider: 'claude-code',
      name: 'Opus'
    })
    assert.equal(models.at(-1).value, 'codex:')

    // Claude Code, with the folder.
    const first = await ended(
      await ask('예산이 얼마야?', { folder: join(root, '글'), section: '제목' })
    )
    assert.equal(first.answer.text, '찾아볼게요.\n\n대답 😀')
    assert.deepEqual(first.answer.steps, [
      { kind: 'folder', detail: '4' },
      { kind: 'search', detail: '예산' }
    ])
    assert.deepEqual(first.answer.context, { used: 15, limit: 1000 })
    assert.equal(first.call.input, '[On screen now: the section "제목"]\n\n예산이 얼마야?')
    assert.equal(first.call.document, '# 제목\r\n\r\n둘째 줄\r\n')
    assert.deepEqual(
      first.call.folder.map(([name]) => name).sort(),
      ['글.md.txt', '안\\쪽.html.txt', '안\\책.pdf.txt', '표.csv.txt'].sort()
    )
    const copy = Object.fromEntries(first.call.folder)
    assert.match(copy['안\\책.pdf.txt'], /^\n\[Page 1\]\nalpha 1\n\[Page 2\]\nalpha 2$/)
    assert.equal(copy['안\\쪽.html.txt'], '제목\n\n글')
    assert.match(copy['표.csv.txt'], /가\n3/)
    assert.match(first.call.system, /^You answer questions/)
    assert.match(first.call.system, /the text of its 4 files/)
    const { plan, editable } = await doc.run('marky.agentChat()')
    assert.deepEqual(plan, { fiveHours: { left: 75, resetsAt: 2000000000000 } })
    assert.equal(editable, true)

    // It goes on in the same session, and in a new one when that is gone.
    const session = first.call.args[first.call.args.indexOf('--session-id') + 1]
    const second = await ended(await ask('더 알려줘'))
    assert.equal(second.call.args[second.call.args.indexOf('--resume') + 1], session)
    assert.equal(second.call.input, '더 알려줘')
    const third = await ended(await ask('잊었지'))
    assert.ok(!third.call.args.includes('--resume'))
    assert.match(third.call.input, /^Conversation so far:\nUser: 예산이 얼마야\?\n\nAssistant: /)
    assert.equal(third.answer.text, '찾아볼게요.\n\n대답 😀')

    // Changes to the document, made without asking, taken back and made again.
    const fourth = await ended(await ask('고쳐줘', { allowEdits: true }))
    assert.equal(fourth.answer.edits[0].applied, true)
    assert.equal(readFileSync(note, 'utf8'), '# 제목\r\n\r\n바뀐 줄\r\n')
    await doc.until(`document.body.innerText.includes('바뀐 줄')`)
    for (const apply of [false, true, false]) {
      await doc.run(`heard.length = 0; marky.agentEdit('${fourth.answer.id}', 0, ${apply})`)
      await doc.until(`heard.some((e) => e.type === 'edits' && e.edits[0].applied === ${apply})`)
      assert.equal(readFileSync(note, 'utf8').includes('바뀐 줄'), apply)
    }

    // Codex gets the document in its prompt, and only the question the next time.
    const fifth = await ended(await ask('안녕', { model: 'codex:' }))
    assert.equal(fifth.answer.text, '대답 😀')
    assert.match(fifth.call.input, /<document>\n# 제목\r\n\r\n둘째 줄\r\n\n<\/document>/)
    const image =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const sixth = await ended(await ask('이건?', { model: 'codex:', image }))
    assert.equal(sixth.call.args[1], 'resume')
    assert.equal(sixth.call.input, '이건?')
    assert.ok(sixth.call.files.includes('picture.png'))
    const seventh = await ended(await ask('그림은?', { image }))
    const { message } = JSON.parse(seventh.call.input)
    assert.equal(message.content[0].source.media_type, 'image/png')
    assert.match(message.content[1].text, /그림은\?$/)

    // Stopped while it answers: no error, and another question can follow.
    const long = await ask('기다려')
    await doc.until(`heard.some((e) => e.id === '${long}' && e.type === 'delta')`)
    const other = await ask('바빠?')
    await doc.until(`heard.some((e) => e.id === '${other}' && e.code === 'busy')`)
    await doc.run(`marky.agentStop('${long}')`)
    const stopped = await ended(long)
    assert.equal(stopped.answer.error, undefined)
    assert.equal(stopped.events.at(-1).type, 'done')

    const signedOut = await ended(await ask('로그인'))
    assert.equal(signedOut.answer.error, 'not-logged-in')

    // A new chat keeps the old one, also after a restart.
    const titles = () =>
      doc.run('marky.agentChats().then((l) => l.map((c) => [c.label, c.checked]))')
    await sleep(5)
    await doc.run('marky.newChat()')
    await doc.until('marky.agentChat().then((c) => !c.messages.length)')
    await ended(await ask('새 대화'))
    const both = [
      ['새 대화', true],
      ['예산이 얼마야?', false]
    ]
    assert.deepEqual(await titles(), both)
    await app.stop({ keep: true })
    app = await start({ data, env, files: [note] })
    doc = await app.doc(`document.body.innerText.includes('둘째 줄')`)
    await doc.run(`void (${LISTEN})`)
    assert.deepEqual(await titles(), both)
    await doc.run('marky.agentChats().then((l) => marky.openChat(l[1].id))')
    await doc.until(`marky.agentChat().then((c) => c.messages[0]?.text === '예산이 얼마야?')`)
    assert.equal((await doc.run('marky.agentChat()')).messages.length, 18)

    // Deleting everything asks first, and stops what is being answered.
    const agent = join(data, 'agent')
    assert.ok(readdirSync(agent).length > 2)
    const prefix = agent.replace(/[^a-zA-Z0-9]/g, '-')
    put(`claude/projects/${prefix}-x/a.jsonl`, '')
    put('claude/projects/other/a.jsonl', '')
    await ended(await ask('안녕', { model: 'codex:' }))
    writeFileSync(join(data, 'answer.txt'), '0')
    assert.equal(await doc.run('marky.agentClear()'), false)
    assert.ok(existsSync(agent))
    const last = await ask('기다려')
    await doc.until(`heard.some((e) => e.id === '${last}' && e.type === 'delta')`)
    writeFileSync(join(data, 'answer.txt'), '1')
    assert.equal(await doc.run('marky.agentClear()'), true)
    assert.ok(!existsSync(agent))
    assert.deepEqual(readdirSync(join(root, 'claude', 'projects')), ['other'])
    assert.ok(calls().some((call) => call.args[0] === 'delete'))
    assert.deepEqual((await doc.run('marky.agentChat()')).messages, [])
    assert.match(app.dialogs(), /ask: AI와 나눈 대화를 모두 삭제할까요\?/)
  } finally {
    await app.stop({ keep: true })
    // To compare what two builds send, word for word.
    if (process.env.MUNI_CALLS) writeFileSync(process.env.MUNI_CALLS, readFileSync(log))
  }
})
