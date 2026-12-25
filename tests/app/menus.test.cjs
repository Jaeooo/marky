// The menus, their keys, side by side and focus mode in the running app.
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { after, test } = require('node:test')
const { sleep, start } = require('./driver.cjs')

const root = mkdtempSync(join(tmpdir(), 'muni-menus-'))
const put = (name, text) => {
  writeFileSync(join(root, name), text)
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

const english = () => {
  const data = mkdtempSync(join(tmpdir(), 'muni-menus-data-'))
  writeFileSync(join(data, 'settings.json'), '{"language":"en","theme":"light"}')
  return data
}
const eventually = async (what, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
    const value = await what()
    if (value) return value
  }
  throw new Error(`not in time: ${what}`)
}
/** Does something, then gives the lines it added to dialogs.txt. */
async function noted(app, act) {
  const before = app.dialogs().length
  await act()
  await eventually(() => app.dialogs().length > before)
  await sleep(200) // What a chosen item does comes a moment later.
  return app.dialogs().slice(before).trim()
}
const show = (doc, request) =>
  noted(doc.app, () => doc.run(`marky.showContextMenu(${JSON.stringify(request)})`))

test('menus say what they do, and do it', async () => {
  const data = english()
  const words = Array.from({ length: 80 }, (_, i) => `Line ${i}`).join('\n\n')
  const file = put(
    'A.md',
    `# One\n\nSome text. [next](B.md) [web](https://example.com/)\n\n## Two\n\n${words}`
  )
  put('B.md', '# Other')
  const app = await start({ data, files: [file] })
  try {
    const doc = await app.doc(`document.body.innerText.includes('Some text')`)
    doc.app = app
    const bar = await app.bar()
    await sleep(500)

    const whole = await show(doc, { type: 'document', selectionText: '' })
    assert.match(whole, /^menu: Select All, --, /)
    assert.ok(whole.includes('Show in Folder, Copy File Path, Document Info, --, View['), whole)
    assert.match(whole, /Print…, Export as PDF…, --, Close Document$/)
    const picked = await show(doc, {
      type: 'document',
      selectionText: 'Some text',
      highlight: { canAdd: true, canRemove: false, color: 'green' },
      folds: { canFold: true, canUnfold: false },
      table: { html: '<table></table>', text: 'a\tb' },
      href: 'B.md'
    })
    for (const part of [
      'Copy, ',
      'Green(on)',
      'Unfold All Sections(off)',
      'Copy Table',
      'Open Link'
    ])
      assert.ok(picked.includes(part), `${part} in ${picked}`)

    // What an item does.
    writeFileSync(join(data, 'answer.txt'), 'Copy Link Address')
    const copied = await show(doc, { type: 'document', selectionText: '', href: 'B.md' })
    assert.match(copied, /copy: file:\/\/\/.*B\.md$/)
    writeFileSync(join(data, 'answer.txt'), 'Open Link')
    const opened = await show(doc, {
      type: 'document',
      selectionText: '',
      href: 'https://example.com/'
    })
    assert.match(opened, /external: https:\/\/example\.com\/$/)
    writeFileSync(join(data, 'answer.txt'), '')

    const all = await noted(app, () => bar.run(`marky.showTabMenu(5, 5)`))
    assert.match(all, /^menu: File\[Settings/)
    for (const part of [
      'Theme[Match System, Light(on), Dark]',
      '(off), Go to Line…(off)',
      'Copy Area as Picture…(off)'
    ])
      assert.ok(all.includes(part), `${part} in ${all}`)
    const state = await bar.until(
      `(async () => { let s; const stop = marky.onTabsUpdated((v) => (s = v)); marky.tabsReady(); for (let i = 0; i < 40 && !s; i++) await new Promise((r) => setTimeout(r, 25)); stop(); return s })()`
    )
    const tab = await noted(app, () => bar.run(`marky.showTabContextMenu(${state.activeId})`))
    assert.match(tab, /^menu: .*, --, Close/)
  } finally {
    await app.stop({ keep: false })
  }
})

// Electron's menu does not hear the keys that a test types.
const skip = Boolean(process.env.MUNI_ARGS)
test('keys of the menu work in the page and in a framed page', { skip }, async () => {
  const data = english()
  const page = put('P.html', '<!doctype html><h1>Page</h1><p>words here</p>')
  const app = await start({ data, files: [put('K.md', '# Keys\n\ntext')] })
  try {
    const doc = await app.doc(`document.body.innerText.includes('Keys')`)
    await doc.key('L', { ctrl: true, shift: true })
    await doc.until(`document.documentElement.classList.contains('dark')`)
    const bar = await app.bar()
    await bar.until(`document.documentElement.classList.contains('dark')`)
    await doc.key('f', { ctrl: true })
    await doc.until(`document.activeElement?.tagName === 'INPUT'`)
    await doc.key('Escape', { vk: 27 })
    await doc.key('=', { ctrl: true, vk: 187 })
    await doc.key('t', { ctrl: true })
    const second = await app.doc(`!document.body.innerText.includes('Keys')`)
    await second.until(`document.body.innerText.length > 0`)
    await second.run(`marky.openPath(${JSON.stringify(page)})`)
    await sleep(1200)
    // Ctrl+W closes that tab, and Ctrl+Shift+T brings its file back.
    await second.key('w', { ctrl: true })
    await eventually(
      async () => !(await app.pages()).some((one) => one.target.id === second.target.id)
    )
    await doc.key('T', { ctrl: true, shift: true })
    await app.doc(`!document.body.innerText.includes('Keys')`)
  } finally {
    await app.stop({ keep: false })
  }
})

test('focus mode covers the tab bar and brings it back at the edge', async () => {
  const data = english()
  const app = await start({ data, files: [put('F.md', '# Focus\n\ntext')] })
  try {
    const doc = await app.doc(`document.body.innerText.includes('Focus')`)
    await sleep(500)
    const height = await doc.run('innerHeight')
    const bar = await app.bar()
    const toggle = async () => {
      writeFileSync(join(data, 'answer.txt'), 'Focus Mode')
      await bar.run('marky.showTabMenu(5, 5)')
    }
    writeFileSync(join(data, 'mouse.txt'), '500 400')
    await toggle()
    await doc.until(`innerHeight === ${height + 40}`)
    const heard = `(window.__f ??= (marky.onFocusMode((s) => (window.__s = s)), 1), window.__s?.show ?? 'none')`
    await doc.run(heard)
    await sleep(700)
    writeFileSync(join(data, 'mouse.txt'), '500 1')
    await doc.until(`${heard} === 'bars'`)
    writeFileSync(join(data, 'mouse.txt'), '500 500')
    await doc.until(`${heard} === 'none'`)
    await toggle()
    await doc.until(`innerHeight === ${height}`)
  } finally {
    await app.stop({ keep: false })
  }
})
