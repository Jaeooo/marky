// Opening files in the running app.
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { after, test } = require('node:test')
const { start } = require('./driver.cjs')

const root = mkdtempSync(join(tmpdir(), 'muni-files-'))
const files = require('./fixtures.cjs').write(root)
after(() => rmSync(root, { recursive: true, force: true }))

const text = 'document.body.innerText'
const has = (part) => `${text}.includes(${JSON.stringify(part)})`
const open = (path) => `marky.openPath(${JSON.stringify(path)})`
/** Errors of a page, but for the channels the Rust app does not have yet. */
const errors = (page) => page.logs.filter((log) => !log.includes('No handler registered'))

test('a Markdown file given at the start opens with its picture, links and place', async () => {
  const app = await start({ files: [files.markdown] })
  try {
    const doc = await app.doc(has('첫 제목'))
    await doc.until(
      `[...document.images].some((i) => i.naturalWidth === 2 && i.naturalHeight === 3)`
    )
    const bar = await app.bar()
    await bar.until(has('첫 문서.md'))

    // A link to a heading of another file, then back to where the reader was.
    await doc.run(
      `[...document.querySelectorAll('a')].find((a) => a.textContent === '다음 문서').click()`
    )
    await doc.until(has('여기까지'))
    const scrolled = `[...document.querySelectorAll('*')].some((e) => e.scrollTop > 500)`
    await doc.until(scrolled)
    await doc.run(`marky.navigateDocument('back')`)
    await doc.until(has('첫 제목'))
    await doc.run(`marky.navigateDocument('forward')`)
    await doc.until(`${has('여기까지')} && ${scrolled}`)

    assert.deepEqual(errors(doc), [])
    assert.deepEqual(errors(bar), [])
  } finally {
    await app.stop()
  }
})

test('files dropped on the window open', async () => {
  const app = await start({ files: [files.markdown] })
  try {
    const doc = await app.doc(has('첫 제목'))
    const data = { items: [], files: [files.code, files.cp949], dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop'])
      await doc.call('Input.dispatchDragEvent', { type, x: 400, y: 300, data })
    await doc.until(has('print(x)'))
    // The others get tabs of their own.
    await (await app.bar()).until("document.querySelectorAll('[role=tab]').length === 2")
  } finally {
    await app.stop()
  }
})

test('texts in other encodings, code, PDFs and pictures open', async () => {
  const app = await start()
  try {
    const doc = await app.doc()
    await doc.until(text)
    await doc.run(open(files.cp949))
    await doc.until(has('한글'))
    await doc.run(open(files.code))
    await doc.until(has('print(x)'))
    await doc.run(open(files.pdf))
    await doc.until(`!!document.querySelector('canvas')`)
    await doc.until(
      `[...document.querySelectorAll('.pdf-text-layer')].some((l) => l.textContent.includes('alpha 1'))`
    )
    await doc.run(open(files.bigPdf))
    await doc.until(`${has('큰 파일')} && !!document.querySelector('canvas')`, 20000)
    await doc.run(open(files.picture))
    await doc.until(`[...document.images].some((i) => i.naturalWidth === 2)`)
    assert.deepEqual(errors(doc), [])
  } finally {
    await app.stop()
  }
})
