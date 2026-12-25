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
  bookmark:here
  bookmarks:here
  bookmarks:list
  bookmarks:open
  bookmarks:remove
  bookmarks:toggle
  bookmarks:updated
  context-menu:show
  covers:list
  covers:save
  covers:wanted
  document:find
  document:find-close
  document:go-to-line
  document:info
  document:info-request
  document:open-anchor
  document:preview-link
  document:select-all
  document:show-in-folder
  document:unlock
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
  highlights:add
  highlights:color
  highlights:list
  highlights:remove
  highlights:updated
  output:cancel
  output:document
  output:progress
  output:ready
  page:call
  page:context-menu
  page:heading
  page:ready
  pdf:continuous
  pdf:copy-region
  pdf:page-labels
  pdf:rotate
  pdf:spread
  pdf:zoom-area
  picture:copy
  recent:clear
  recent:list
  recent:remove
  recent:set-pinned
  recent:updated
  sections:fold-all
  settings:reset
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
  const missing = all.filter((channel) => !rust.includes(`"${channel}"`))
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
