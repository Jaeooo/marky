// HTML pages, Office files and e-books in the running app.
const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { after, before, test } = require('node:test')
const JSZip = require('jszip')
const office = require('officecrypto-tool')
const XLSX = require('xlsx')
const { sleep, start } = require('./driver.cjs')

const rust = !process.env.MUNI_ARGS

const root = mkdtempSync(join(tmpdir(), 'muni-pages-'))
const put = (name, data) => {
  mkdirSync(join(root, name, '..'), { recursive: true })
  writeFileSync(join(root, name), data)
  return join(root, name)
}
const json = JSON.stringify
const open = (path) => `marky.openPath(${json(path)})`
const errors = (page) => page.logs.filter((log) => !log.includes('No handler registered'))
/** What the page itself holds, in either app: Electron has it in a page of its own. */
async function inPage(app, code, ms = 10000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(80))
    for (const page of await app.pages())
      for (const run of [
        `(() => { const { contentDocument: d } = document.querySelector('iframe[title]') ?? {}; return d && ((document) => ${code})(d) })()`,
        `!window.marky && ((document) => ${code})(document)`
      ]) {
        const value = await page.run(run).catch(() => undefined)
        if (value) return value
      }
  throw new Error(`no page where ${code}`)
}

let asked = []
const server = createServer((request, answer) => {
  asked.push(request.url)
  answer.end('x')
})
let address
before(async () => {
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  address = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  server.close()
  for (let i = 0; i < 40; i++)
    try {
      return rmSync(root, { recursive: true, force: true })
    } catch {
      await sleep(100)
    }
})

test('an HTML page shows, keeps its place, and runs and loads nothing', async () => {
  put('style.css', 'h1 { color: rgb(1, 2, 3) }')
  put('나무.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="5"/>')
  const lines = Array.from({ length: 120 }, (_, i) => `<p>줄 ${i}</p>`).join('')
  const page = put(
    '쪽 #1.html',
    `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="style.css">
     <link rel="stylesheet" href="${address}/a.css"><script src="${address}/a.js"></script>
     <script>document.title = 'ran'; fetch('${address}/fetch')</script>
     <h1 onclick="document.title='ran'">첫째</h1><img src="나무.svg" onload="document.title='ran'">
     <img src="${address}/leak.png"><iframe src="${address}/frame"></iframe>
     <a href="#end">아래로</a>${lines}<h2 id="end">끝</h2><p>alpha Alpha</p>${lines}
     <form action="${address}/form"><button>send</button></form>
     <script>document.forms[0]?.submit()</script>
     <style>@import url(${address}/import.css); body { background: url(${address}/bg.png) }</style>`
  )
  const app = await start({ files: [page] })
  try {
    await inPage(app, `getComputedStyle(document.querySelector('h1')).color === 'rgb(1, 2, 3)'`)
    await inPage(app, `document.images[0].naturalWidth === 7`)
    const doc = await app.doc(`document.body.innerText.includes('첫째')`)
    // A link leads into the page, and back returns.
    await sleep(700)
    await inPage(app, `(document.querySelector('a').click(), true)`)
    await inPage(app, `document.querySelector('h1') && document.scrollingElement.scrollTop > 1000`)
    await doc.until(`marky.navigateDocument('back').then(() => true)`)
    await inPage(app, `document.querySelector('h1') && document.scrollingElement.scrollTop < 50`)
    await sleep(700)
    // So does the outline.
    await doc.run(`marky.callPage('goTo', 'page-heading-1')`)
    await inPage(app, `document.scrollingElement.scrollTop > 1000`)
    await sleep(1500) // It glides there.
    await doc.until(`marky.navigateDocument('back').then(() => true)`)
    await inPage(app, `document.scrollingElement.scrollTop < 50`)
    await sleep(700)
    await doc.run(`marky.navigateDocument('forward')`)
    await inPage(app, `document.scrollingElement.scrollTop > 1000`)
    // The place is kept.
    await sleep(1200)
    await doc.run(open(put('다른.md', '# 다른 문서')))
    await doc.until(`document.body.innerText.includes('다른 문서')`)
    await doc.run(open(page))
    await inPage(app, `document.scrollingElement.scrollTop > 1000`)
    const covers = await doc.until(`marky.listCovers().then((all) => all[${json(page)}])`)
    assert.deepEqual(covers[0], { kind: 'title', text: '첫째' })
    // It says what was selected, and takes a highlight.
    await doc.run(
      `marky.addHighlight({ text: 'alpha Alpha', prefix: '', suffix: '', color: 'green' })`
    )
    await inPage(app, `document.title !== 'ran'`)
    assert.deepEqual(asked, [])
    assert.deepEqual(
      errors(doc).filter((log) => !/Content Security|127\.0\.0\.1|sandboxed/.test(log)),
      []
    )
  } finally {
    await app.stop()
  }
})

test('a page zoomed out stays in its place while matches and headings are shown', async () => {
  const lines = '<p>word</p>'.repeat(150)
  const page = put(
    '넓은 쪽.html',
    `<h1>One</h1><a href="#low">low</a>${lines}<h2 id="low">Low</h2>${lines}`
  )
  put('data/settings.json', '{"language":"en","defaultZoom":0.8}')
  const app = await start({ files: [page], data: join(root, 'data') })
  try {
    const doc = await app.doc(`document.querySelector('[aria-label="Find in document"]') !== null`)
    await inPage(app, `document.querySelector('#low') !== null`)
    await sleep(700)
    const off = await doc.run(
      `(() => { const view = document.querySelector('iframe[title], webview'); const [a, b] = [view, view.parentElement].map((e) => e.getBoundingClientRect()); return Math.max(...['x', 'y', 'width', 'height'].map((side) => Math.abs(a[side] - b[side]))) })()`
    )
    assert.ok(off < 1, `the page is ${off} pixels away from its place`)
    // The page's own window scrolls, and nothing around it.
    const still = async (what) => {
      await inPage(app, `document.scrollingElement.scrollTop > 1000`)
      await sleep(700)
      const moved = await doc.run(
        `(() => { const all = []; for (let e = document.querySelector('iframe[title], webview'); e; e = e.parentElement) all.push(e.scrollLeft, e.scrollTop); return all.some(Boolean) })()`
      )
      assert.equal(moved, false, what)
      await inPage(app, `(document.scrollingElement.scrollTo(0, 0), true)`)
      await sleep(300)
    }
    await inPage(app, `(document.querySelector('a').click(), true)`)
    await still('a link')
    await doc.run(`marky.callPage('goTo', 'page-heading-1')`)
    await still('the outline')
    // Electron does not count matches in a window that is off screen.
    if (!rust) return
    await doc.click('[aria-label="Find in document"]')
    await sleep(500)
    await doc.call('Input.insertText', { text: 'word' })
    await doc.until(`/\\d \\/ 300/.test(document.body.innerText)`)
    for (let i = 0; i < 80; i++) await doc.key('F3', { vk: 114 })
    await still('a match')
  } finally {
    await app.stop()
  }
})

test('Office files, e-books and slides open as pages', async () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['물결 관측', 3]]), 'a')
  const sheet = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
  const zip = async (files) => {
    const archive = new JSZip()
    for (const [name, text] of Object.entries(files)) archive.file(name, text)
    return archive.generateAsync({ type: 'nodebuffer' })
  }
  const app = await start()
  try {
    const doc = await app.doc()
    await doc.run(open(put('표.csv', '이름,값\n가,1\n')))
    await inPage(app, `document.querySelectorAll('td').length === 4`)
    await doc.run(open(put('옛.xls', XLSX.write(book, { type: 'buffer', bookType: 'biff8' }))))
    await inPage(app, `document.body.innerText.includes('물결 관측')`)

    const secret = put('암호.xlsx', office.encrypt(sheet, { password: '비밀 1!' }))
    await doc.run(open(secret))
    await doc.until(`document.querySelector('input[type=password]') !== null`)
    await doc.run(`marky.unlockDocument(${json(secret)}, 'no')`)
    await sleep(1500)
    await doc.until(`document.querySelector('input[type=password]') !== null`)
    await doc.run(`marky.unlockDocument(${json(secret)}, '비밀 1!')`)
    await inPage(app, `document.querySelector('td')?.textContent === '물결 관측'`, 20000)

    const epub = await zip({
      'META-INF/container.xml': '<container><rootfile full-path="OEBPS/a.opf"/></container>',
      'OEBPS/a.opf':
        '<package><manifest><item id="1" href="1.xhtml"/><item id="2" href="2.xhtml"/></manifest>' +
        '<spine><itemref idref="1"/><itemref idref="2"/></spine></package>',
      'OEBPS/1.xhtml': `<html><body><h1>첫 장</h1><a href="2.xhtml">다음</a><img src="1.svg"/></body></html>`,
      'OEBPS/1.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
      'OEBPS/2.xhtml': '<html><body><h1>둘째 장</h1></body></html>'
    })
    await doc.run(open(put('책.epub', epub)))
    await inPage(app, `document.querySelectorAll('.chapter').length === 2`)
    await inPage(app, `document.images[0].naturalWidth === 9`)
    await doc.until(`document.body.innerText.includes('둘째 장')`)
    assert.deepEqual(
      errors(doc).filter((log) => !/Content Security|autocomplete/.test(log)),
      []
    )
  } finally {
    await app.stop()
  }
})
