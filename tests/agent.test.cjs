const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve, delimiter } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const electron = { app: { getPath: () => tmpdir() }, ipcMain: {} }
const stubs = {
  electron,
  './app-settings': {},
  './folder-text': {},
  './chats': { Chats: class {} },
  './library': { readingPositions: { get: () => undefined } },
  './docs': { PDF_EXT: /\.pdf$/i, openDocs: new Map(), senderDoc: () => undefined }
}

test('HTML text keeps the words and line breaks, drops tags, scripts and styles', () => {
  const { htmlText } = loadTs(resolve('src/main/html-text.ts'))
  assert.equal(
    htmlText(
      '<head><title>x</title></head><style>p{}</style><h1>제목</h1><p>첫 <b>문단</b></p><script>alert(1)</script><p>둘 &amp; &#49;<!-- <p>no</p> --></p><table><tr><td>가</td><td>나</td></tr></table>'
    ),
    '제목\n\n첫 문단\n\n둘 & 1\n\n가 나'
  )
})

test('a CLI is found on PATH, and missing ones are null', () => {
  const { findCommand } = loadTs(
    resolve('src/main/agent.ts'),
    {
      ...stubs,
      './document-text': { documentText: async () => '' }
    },
    { process }
  )
  const dir = mkdtempSync(join(tmpdir(), 'muni-cli-'))
  const file = process.platform === 'win32' ? 'fakecli.cmd' : 'fakecli'
  writeFileSync(join(dir, file), '')
  assert.equal(findCommand('fakecli', `nowhere${delimiter}${dir}`), join(dir, file))
  assert.equal(findCommand('no-such-cli-muni', dir), null)
})

test("Claude Code's session folder name for a working folder", () => {
  const { sessionFolderName } = loadTs(
    resolve('src/main/agent.ts'),
    { ...stubs, './document-text': { documentText: async () => '' } },
    { process }
  )
  // As Claude Code named the folder of a real Muni run.
  assert.equal(
    sessionFolderName('C:\\Users\\user\\AppData\\Roaming\\marky\\agent\\e40816506cc3e43f'),
    'C--Users-user-AppData-Roaming-marky-agent-e40816506cc3e43f'
  )
})

test('a picker value names a known provider and a model safe on a command line', () => {
  const { parseAgentModel } = loadTs(resolve('src/shared/agent.ts'))
  assert.deepEqual(
    { ...parseAgentModel('codex:gpt-5.6-luna') },
    { provider: 'codex', model: 'gpt-5.6-luna' }
  )
  assert.deepEqual({ ...parseAgentModel('codex:') }, { provider: 'codex', model: '' })
  for (const bad of [
    'other:opus',
    'codex',
    'codex:a&calc',
    'codex:--yolo',
    'codex:a b',
    'codex:a\n',
    null
  ])
    assert.equal(parseAgentModel(bad), null)
})

test("Codex's listed models are offered, or its default without a catalog", async () => {
  const { codexModels } = loadTs(
    resolve('src/main/agent.ts'),
    { ...stubs, './document-text': { documentText: async () => '' } },
    { process }
  )
  const home = mkdtempSync(join(tmpdir(), 'muni-codex-'))
  const values = async () => Array.from(await codexModels(home), (m) => m.value)
  assert.deepEqual(await values(), ['codex:'])
  writeFileSync(
    join(home, 'models_cache.json'),
    JSON.stringify({
      models: [
        { slug: 'gpt-a', display_name: 'GPT-A', visibility: 'list' },
        { slug: 'gpt-b', visibility: 'hide' }
      ]
    })
  )
  assert.deepEqual(await values(), ['codex:gpt-a'])
})

test('a tool call becomes a step that says what was searched or which lines were read', () => {
  const { toolStep } = loadTs(
    resolve('src/main/agent.ts'),
    { ...stubs, './document-text': { documentText: async () => '' } },
    { process }
  )
  const step = (...args) => JSON.parse(JSON.stringify(toolStep(...args)))
  assert.deepEqual(step('Grep', { pattern: '예산' }), { kind: 'search', detail: '예산' })
  assert.deepEqual(step('Read', { offset: 40, limit: 51 }), { kind: 'read', detail: '40–90' })
  assert.deepEqual(step('Read', { file_path: 'document.txt' }), { kind: 'read' })
  assert.deepEqual(
    step('Read', { file_path: 'C:\\agent\\folder-0123456789abcdef\\a\\b.pdf.txt', offset: 3 }),
    { kind: 'file', detail: 'a/b.pdf' }
  )
})

test("a conversation's size is its last request, against the answering model's limit", () => {
  const { contextOf, planOf } = loadTs(
    resolve('src/main/agent.ts'),
    { ...stubs, './document-text': { documentText: async () => '' } },
    { process }
  )
  const plain = (value) => value && JSON.parse(JSON.stringify(value))
  const last = {
    input_tokens: 2,
    cache_creation_input_tokens: 3872,
    cache_read_input_tokens: 3028,
    output_tokens: 4
  }
  const models = {
    'claude-haiku-5-5': { contextWindow: 200000 },
    'claude-opus-5-5[1m]': { contextWindow: 1000000, canonicalModel: 'claude-opus-5-5' }
  }
  assert.deepEqual(plain(contextOf(last, 'claude-opus-5-5', models)), {
    used: 6906,
    limit: 1000000
  })
  assert.equal(contextOf(last, 'unknown', models), undefined)
  assert.equal(contextOf(undefined, 'claude-opus-5-5', models), undefined)
  assert.deepEqual(
    plain(
      planOf({
        five_hour: { utilization: 0.07, resetsAt: 100 },
        seven_day: { utilization: 1.2, resetsAt: 200 }
      })
    ),
    { fiveHours: { left: 93, resetsAt: 100000 }, week: { left: 0, resetsAt: 200000 } }
  )
  // An API key has no such limits.
  assert.equal(planOf(undefined), null)
})

test('page citations in an answer become links, except in code and links', () => {
  const { rehypePageLinks } = loadTs(resolve('src/renderer/src/markdown/page-links.ts'))
  const text = (value) => ({ type: 'text', value })
  const el = (tagName, ...children) => ({ type: 'element', tagName, properties: {}, children })
  const tree = {
    type: 'root',
    children: [
      el('p', text('가 (p. 3), 나 (pp. 4–5, 9). Op. 7')),
      el('code', text('p. 1')),
      el('a', text('p. 2'))
    ]
  }
  rehypePageLinks()(tree)
  const links = []
  const words = (node) => {
    if (node.properties?.href) links.push([node.children[0].value, node.properties.href])
    return node.value ?? node.children.map(words).join('')
  }
  assert.equal(words(tree), '가 (p. 3), 나 (pp. 4–5, 9). Op. 7p. 1p. 2')
  assert.deepEqual(links, [
    ['p. 3', '#page=3'],
    ['pp. 4', '#page=4'],
    ['5', '#page=5'],
    ['9', '#page=9']
  ])
})

test('a prompt carries the place, the selection and only the messages the model has not seen', () => {
  const { promptFor } = loadTs(
    resolve('src/main/agent.ts'),
    { ...stubs, './document-text': { documentText: async () => '' } },
    { process }
  )
  assert.equal(promptFor({ text: '뭐야?' }, ''), '뭐야?')
  assert.equal(
    promptFor({ text: '설명해줘', quote: '한계편익' }, 'page 3', [
      { role: 'user', text: '안녕' },
      { role: 'assistant', text: '네' },
      { role: 'user', text: '멈춘 질문' },
      { role: 'assistant', text: '' }
    ]),
    'Conversation so far:\nUser: 안녕\n\nAssistant: 네\n\nUser: 멈춘 질문\n\nThe user now says:\n\n' +
      '[On screen now: page 3]\n\n<selection>\n한계편익\n</selection>\n설명해줘'
  )
})

test("a question about what is on screen carries those pages' text", () => {
  const { screenText } = loadTs(
    resolve('src/main/agent.ts'),
    { ...stubs, './document-text': { documentText: async () => '' } },
    { process }
  )
  const text = '\n[Page 1]\n하나\n[Page 2]\n둘\n[Page 3]\n셋'
  assert.equal(screenText({ text: '이 쪽 요약해줘' }, text, [2]), '[Page 2]\n둘')
  assert.equal(
    screenText({ text: 'What does this page say?' }, text, [1, 2]),
    '[Page 1]\n하나\n\n[Page 2]\n둘'
  )
  assert.equal(screenText({ text: '전체를 요약해줘' }, text, [2]), '')
  // The selection is what "here" means then.
  assert.equal(screenText({ text: '이 부분 설명', quote: '둘' }, text, [2]), '')
  assert.equal(screenText({ text: '이 쪽 요약해줘' }, text, []), '')
  // A page picked from the menu goes along whatever the words.
  assert.equal(screenText({ text: '요약해줘', page: 3 }, text, [3]), '[Page 3]\n셋')
  // So does the page around a marked part.
  assert.equal(screenText({ text: '설명해줘', page: 2, quote: '둘' }, text, [2]), '[Page 2]\n둘')
})

test('a picture comes along only as a PNG or JPEG data URL of a bounded size', () => {
  const { parseAgentRequest } = loadTs(resolve('src/shared/agent.ts'))
  const image = (value) =>
    parseAgentRequest({ id: 'a', model: 'codex:', question: '?', image: value })?.image
  const png = 'data:image/png;base64,'
  assert.equal(image(`${png}iVBORw0KGgo=`), `${png}iVBORw0KGgo=`)
  const large = png + 'A'.repeat(4_900_000)
  assert.equal(image(large), large)
  for (const bad of [
    `${png}${'A'.repeat(5_000_000)}`,
    'data:image/svg+xml;base64,AAAA',
    'https://example.com/a.png',
    `${png}AA"AA`,
    7
  ])
    assert.equal(image(bad), undefined)
})

test('a region is the box between two corners, whichever way it is dragged, within the page', () => {
  const { boxBetween } = loadTs(resolve('src/renderer/src/pdf/page-region.ts'))
  const page = { left: 10, top: 20, right: 110, bottom: 220 }
  const box = { left: 30, top: 40, right: 60, bottom: 90 }
  assert.deepEqual({ ...boxBetween([30, 40], [60, 90], page) }, box)
  assert.deepEqual({ ...boxBetween([60, 90], [30, 40], page) }, box)
  assert.deepEqual(
    { ...boxBetween([60, 90], [-5, 900], page) },
    { left: 10, top: 90, right: 60, bottom: 220 }
  )
})

test('a part marked across pages names them all', () => {
  const { promptFor } = loadTs(
    resolve('src/main/agent.ts'),
    { ...stubs, './document-text': { documentText: async () => '' } },
    { process }
  )
  const { parseAgentRequest } = loadTs(resolve('src/shared/agent.ts'))
  const marked = { text: '?', page: 5, thumb: 'x' }
  assert.match(promptFor(marked, ''), /marked on page 5\]/)
  assert.match(promptFor({ ...marked, lastPage: 6 }, ''), /marked on pages 5 to 6\]/)
  const last = (page, lastPage) =>
    parseAgentRequest({ id: 'a', model: 'codex:', question: '?', page, lastPage }).lastPage
  assert.equal(last(5, 6), 6)
  assert.equal(last(5, 5), undefined)
  assert.equal(last(undefined, 6), undefined)
})

test('formulas in an answer reach the math renderer, and amounts of money stay text', () => {
  const { answerMath } = loadTs(resolve('src/renderer/src/markdown/answer-math.ts'))
  const same = (text) => assert.equal(answerMath(text), text)
  assert.equal(
    answerMath('예산 $300, 청바지 $50, 스웨터 $25'),
    '예산 \\$300, 청바지 \\$50, 스웨터 \\$25'
  )
  assert.equal(answerMath('$25~$50, 이윤은 $x$다'), '\\$25~\\$50, 이윤은 $x$다')
  assert.equal(answerMath('비율 \\(MB/P\\)와 \\( 2x \\)'), '비율 $MB/P$와 $2x$')
  assert.equal(answerMath('식:\n\\[ a = b \\]\n끝'), '식:\n$$\na = b\n$$\n끝')
  assert.equal(answerMath('식:\n$$a = b$$\n끝'), '식:\n$$\na = b\n$$\n끝')
  assert.equal(answerMath('- 항목\n  \\[\n  a\n  \\]'), '- 항목\n  $$\n  a\n  $$')
  assert.equal(answerMath('문장 속 \\[a\\] 식'), '문장 속 $$a$$ 식')
  same('$P_J = 25$이고 $\\frac{a}{b}$')
  same('$\\text{\\$}50$')
  same('이미 \\$50')
  same('`$a` 와 `$b`')
  same('```sh\necho $HOME $PATH\n```')
  same('$$\na = b\n$$')
  same('쓰는 중 $$\n\\frac{a')
})
