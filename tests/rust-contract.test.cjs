// The Rust app has to answer everything the pages ask of Electron, and open the same files.
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const preload = readFileSync(resolve('src/preload/index.ts'), 'utf8')
const folder = resolve('src-tauri/src')
const rust = readdirSync(folder)
  .map((name) => readFileSync(join(folder, name), 'utf8').split('#[cfg(test)]')[0])
  .join('\n')
/** What the page itself does for the opened page in it. */
const pages = ['electron', 'frame', 'start']
  .map((name) => readFileSync(resolve(`src/tauri/${name}.ts`), 'utf8'))
  .join('\n')
const channels = (call) => [
  ...new Set(
    [...preload.matchAll(new RegExp(`ipcRenderer\\.${call}\\(\\s*'([^']+)'`, 'g'))].map((m) => m[1])
  )
]

/** Not in the Rust app yet. A channel leaves this list in the commit that brings it. */
const PENDING = new Set(
  `
  agent:ask
  agent:chat
  agent:chat-changed
  agent:chat-menu
  agent:chats
  agent:clear
  agent:edit
  agent:event
  agent:models
  agent:new-chat
  agent:open-chat
  agent:status
  agent:stop
  agent:subject
  bookmark:add-request
  document:find
  document:go-to-line
  document:info-request
  document:open-anchor
  document:select-all
  document:zoom
  file:changed
  file:changed-pdf
  file:missing
  focus:drawn
  focus:end
  focus:hold
  focus:sidebar
  focus:updated
  folder:changed
  folder:list
  folder:pick
  folder:search
  folder:search-update
  folder:watch
  highlight:request
  output:cancel
  output:document
  output:progress
  output:ready
  pdf:continuous
  pdf:copy-region
  pdf:rotate
  pdf:spread
  pdf:zoom-area
  sections:fold-all
  tabs:context
  tabs:menu
  theme:painted
`
    .trim()
    .split(/\s+/)
)

test('the Rust app has every channel the pages use, but for the ones listed as missing', () => {
  const all = [...new Set(['invoke', 'send', 'on'].flatMap(channels))]
  assert.ok(all.length > 100, 'the channels of the preload script were found')
  const missing = all.filter(
    (channel) => !rust.includes(`"${channel}"`) && !pages.includes(`'${channel}'`)
  )
  assert.deepEqual(missing.sort(), [...PENDING].filter(Boolean).sort())
})

test('both apps open the same kinds of files', () => {
  const links = loadTs(resolve('src/main/document-links.ts'), {
    './convert': loadTs(resolve('src/main/convert.ts'))
  })
  const list = (name) => {
    const body = new RegExp(`pub const ${name}: &\\[[^=]*= &\\[([^;]*)\\];`).exec(rust)[1]
    return [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1])
  }
  const plain = (value) => JSON.parse(JSON.stringify(value))
  assert.deepEqual(list('MARKDOWN'), plain(links.MARKDOWN_EXTENSIONS))
  assert.deepEqual(list('IMAGE'), plain(links.IMAGE_EXTENSIONS))
  assert.deepEqual([...list('IMAGE'), ...list('AUDIO_VIDEO')], plain(links.MEDIA_EXTENSIONS))
  assert.deepEqual(
    list('CONVERT'),
    plain(loadTs(resolve('src/main/convert.ts')).CONVERT_EXTENSIONS)
  )
  const code = /pub const CODE[^=]*= &\[([^;]*)\];/.exec(rust)[1]
  const pairs = [...code.matchAll(/\("([^"]*)", "([^"]*)"\)/g)].map((m) => [m[1], m[2]])
  assert.deepEqual(Object.fromEntries(pairs), plain(links.CODE_EXTENSIONS))
})
