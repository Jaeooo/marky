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

test('the Rust app has every channel the pages use', () => {
  const all = [...new Set(['invoke', 'send', 'on'].flatMap(channels))]
  assert.ok(all.length > 100, 'the channels of the preload script were found')
  const missing = all.filter(
    (channel) => !rust.includes(`"${channel}"`) && !pages.includes(`'${channel}'`)
  )
  assert.deepEqual(missing, [])
})

test('both apps have the same version', () => {
  const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))
  assert.equal(
    JSON.parse(readFileSync(resolve('src-tauri/tauri.conf.json'), 'utf8')).version,
    version
  )
  const crate = readFileSync(resolve('src-tauri/Cargo.toml'), 'utf8')
  assert.equal(/^version = "(.+)"/m.exec(crate)[1], version)
})

test('both apps tell the models the same', () => {
  const { SYSTEM, editRules } = loadTs(
    resolve('src/main/agent.ts'),
    {
      electron: { app: {} },
      './app-settings': {},
      './folder-text': {},
      './document-text': {},
      './document-edit': { isEditable: (path) => path === 'a.md' },
      './chats': { Chats: class {} },
      './library': {},
      './docs': {}
    },
    { process }
  )
  for (const text of [SYSTEM, editRules('a.md'), editRules('a.pdf')])
    assert.ok(rust.replaceAll('\r', '').includes(`r#"${text}"#`), text.slice(0, 60))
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
