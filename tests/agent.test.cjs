const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve, delimiter } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const electron = { app: { getPath: () => tmpdir() }, ipcMain: {} }
const stubs = {
  electron,
  './docs': { PDF_EXT: /\.pdf$/i, openDocs: new Map(), senderDoc: () => undefined }
}

test('HTML text keeps the words and line breaks, drops tags, scripts and styles', () => {
  const { htmlText } = loadTs(resolve('src/main/document-text.ts'), stubs)
  assert.equal(
    htmlText(
      '<head><title>x</title></head><style>p{}</style><h1>제목</h1><p>첫 <b>문단</b></p><script>alert(1)</script><p>둘</p>'
    ),
    '제목\n 첫 문단 \n 둘'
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
})
