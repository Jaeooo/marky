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
