const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { DocumentNavigation } = loadTs(resolve('src/main/document-navigation.ts'))
const { resolveDocumentLink } = loadTs(resolve('src/main/document-links.ts'), {}, { URL })
const { isNavigationDirection } = loadTs(resolve('src/shared/navigation.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))
const start = { zoom: 1, scrollTop: 0, scrollLeft: 0 }
const saved = { zoom: 1.25, scrollTop: 740, scrollLeft: 12 }

function harness() {
  const loads = []
  const changes = []
  const failures = new Set()
  const nav = new DocumentNavigation(
    async (target) => {
      loads.push(plain(target))
      return failures.has(target.path) ? null : { position: target.position ?? start }
    },
    (state) => changes.push(plain(state))
  )
  return { nav, loads, changes, failures }
}

test('relative links use the document directory, decode spaces/Unicode and retain fragments', () => {
  const source = resolve('/notes/project/README.md')
  const target = resolve('/notes/project/docs/사용 가이드.md')
  const link = plain(resolveDocumentLink(source, './docs/사용%20가이드.md#읽기-설정'))
  assert.equal(link.kind, 'document')
  assert.equal(link.path, target)
  assert.equal(link.hash, '#%EC%9D%BD%EA%B8%B0-%EC%84%A4%EC%A0%95')
  assert.equal(resolveDocumentLink(source, '../paper.PDF').path, resolve('/notes/paper.PDF'))
  assert.equal(resolveDocumentLink(source, '#title').path, source)
  assert.equal(resolveDocumentLink(source, '#').hash, '#')
  assert.equal(resolveDocumentLink(source, pathToFileURL(target).href).path, target)
  for (const ext of ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx', 'txt', 'pdf', 'html', 'htm'])
    assert.equal(resolveDocumentLink(source, `./file.${ext}`).kind, 'document')
})

test('only web/mail links launch externally; unknown protocols and unsupported files never open', () => {
  for (const href of ['https://example.com/page', 'http://example.com', 'mailto:a@example.com'])
    assert.equal(resolveDocumentLink('/notes/readme.md', href).kind, 'external')
  for (const href of [
    'javascript:alert(1)',
    'data:text/html,x',
    'ftp://example.com/x',
    './app.exe',
    './archive.zip'
  ])
    assert.equal(resolveDocumentLink('/notes/readme.md', href).kind, 'unsupported')
  assert.equal(resolveDocumentLink('/notes/readme.md', 'http://['), null)
  assert.equal(resolveDocumentLink('/notes/readme.md', 'file:///bad%ZZ.md'), null)
  assert.equal(resolveDocumentLink('/notes/readme.md', ' '), null)
  assert.equal(isNavigationDirection('back'), true)
  assert.equal(isNavigationDirection('forward'), true)
  for (const value of [null, undefined, {}, 'reload', 0])
    assert.equal(isNavigationDirection(value), false)
})

test('back and forward restore each visit including zoom, scroll and PDF page', async () => {
  const { nav, loads } = harness()
  assert.deepEqual(plain(nav.state), { canGoBack: false, canGoForward: false })
  await nav.open('/a.md')
  nav.updatePosition('/a.md', saved)
  await nav.open('/b.pdf')
  nav.updatePosition('/b.pdf', { ...saved, zoom: 2, page: 3 })
  assert.equal(nav.state.canGoBack, true)
  await nav.move('back')
  assert.deepEqual(loads.at(-1).position, saved)
  assert.equal(nav.state.canGoBack, false)
  assert.equal(nav.state.canGoForward, true)
  await nav.move('forward')
  assert.deepEqual(loads.at(-1).position, { ...saved, zoom: 2, page: 3 })
  assert.equal(nav.state.canGoForward, false)
})

test('visits to different fragments of one file keep independent positions', async () => {
  const { nav, loads } = harness()
  await nav.open('/a.md')
  nav.updatePosition('/a.md', saved)
  await nav.open('/a.md', '#later')
  assert.equal(loads.at(-1).position, undefined)
  nav.updatePosition('/a.md', { ...saved, scrollTop: 1500 })
  await nav.move('back')
  assert.deepEqual(loads.at(-1).position, saved)
  await nav.move('forward')
  assert.equal(loads.at(-1).hash, '#later')
  assert.equal(loads.at(-1).position.scrollTop, 1500)
})

test('a jump in the open document can be undone and redone', async () => {
  const { nav, loads } = harness()
  const from = { ...saved, page: 3 }
  const to = { ...saved, scrollTop: 9000, page: 12 }
  await nav.open('/a.pdf')
  nav.jump('/other.pdf', from)
  assert.equal(nav.state.canGoBack, false)
  nav.jump('/a.pdf', from)
  assert.equal(loads.length, 1)
  nav.updatePosition('/a.pdf', to)
  await nav.move('back')
  assert.deepEqual(loads.at(-1).position, from)
  await nav.move('forward')
  assert.deepEqual(loads.at(-1).position, to)
})

test('a bookmark in the open document is a place back returns from', async () => {
  const { nav, loads } = harness()
  await nav.open('/a.pdf')
  nav.updatePosition('/a.pdf', saved)
  await nav.open('/a.pdf', undefined, { ...saved, page: 9 })
  assert.equal(loads.at(-1).position.page, 9)
  await nav.move('back')
  assert.deepEqual(loads.at(-1).position, saved)
})

test('new destinations discard forward history; reopening the current destination adds no duplicate', async () => {
  const { nav, loads } = harness()
  await nav.open('/a.md')
  await nav.open('/b.md')
  await nav.move('back')
  await nav.open('/c.md')
  assert.equal(await nav.move('forward'), false)
  await nav.open('/c.md')
  await nav.move('back')
  assert.equal(loads.at(-1).path, '/a.md')
  assert.equal(nav.state.canGoBack, false)
})

test('missing destinations do not mutate current visits or either history direction', async () => {
  const { nav, loads, failures } = harness()
  await nav.open('/a.md')
  nav.updatePosition('/a.md', saved)
  await nav.open('/b.md')
  await nav.move('back')
  failures.add('/missing.md')
  assert.equal(await nav.open('/missing.md'), false)
  assert.equal(nav.state.canGoForward, true)
  failures.add('/b.md')
  assert.equal(await nav.move('forward'), false)
  assert.deepEqual(plain(nav.state), { canGoBack: false, canGoForward: true })
  failures.delete('/b.md')
  await nav.move('forward')
  await nav.move('back')
  assert.deepEqual(loads.at(-1).position, saved)
})

test('a new open replaces a slow load; back/forward wait; closing cancels late results', async () => {
  let finish
  let valid
  const nav = new DocumentNavigation(
    (target, isCurrent) => {
      valid = isCurrent
      return new Promise((resolve) => {
        finish = resolve
      })
    },
    () => {}
  )
  const slow = nav.open('/slow.pdf')
  const slowValid = valid
  const slowFinish = finish
  const opening = nav.open('/a.md')
  assert.equal(slowValid(), false)
  slowFinish({ position: start })
  assert.equal(await slow, false)
  assert.equal(await nav.move('back'), false)
  nav.clear()
  assert.equal(valid(), false)
  finish({ position: start })
  assert.equal(await opening, false)
  assert.deepEqual(plain(nav.state), { canGoBack: false, canGoForward: false })
})

test('window histories are independent, own snapshot copies and are cleared at home', async () => {
  const one = harness()
  const two = harness()
  await one.nav.open('/a.md')
  await two.nav.open('/a.md')
  const value = { ...saved }
  one.nav.updatePosition('/a.md', value)
  value.scrollTop = 9999
  one.nav.updatePosition('/stale.md', { ...value })
  await one.nav.open('/b.md')
  assert.equal(two.nav.state.canGoBack, false)
  await one.nav.move('back')
  assert.deepEqual(one.loads.at(-1).position, saved)
  one.nav.clear()
  assert.equal(await one.nav.move('forward'), false)
  await one.nav.open('/new.md')
  assert.equal(one.nav.state.canGoBack, false)
})

test('route history retains the last 100 visits without storing document content', async () => {
  const { nav, loads } = harness()
  for (let n = 0; n < 105; n++) await nav.open(`/file-${n}.md`)
  for (let n = 0; n < 99; n++) assert.equal(await nav.move('back'), true)
  assert.equal(loads.at(-1).path, '/file-5.md')
  assert.equal(await nav.move('back'), false)
})

test('text and code files open as one fenced block that their own backticks cannot close', () => {
  const { asMarkdown, OPEN_EXT, MEDIA_EXT } = loadTs(resolve('src/main/document-links.ts'))
  assert.equal(asMarkdown('a.md', '# hi'), '# hi')
  assert.equal(asMarkdown('a.ts', 'let a = 1\n'), '```ts\nlet a = 1\n```\n')
  assert.equal(asMarkdown('a.txt', 'x ```` y'), '`````text\nx ```` y\n`````\n')
  assert.equal(OPEN_EXT.test('C:/a/B.PY'), true)
  assert.equal(OPEN_EXT.test('a.exe'), false)
  assert.equal(MEDIA_EXT.test('a.mp4'), true)
})

test('notebooks become Markdown with code, text output and inline images', () => {
  const { asMarkdown } = loadTs(resolve('src/main/document-links.ts'))
  const nb = {
    cells: [
      { cell_type: 'markdown', source: ['# T'] },
      {
        cell_type: 'code',
        source: 'x',
        outputs: [
          { output_type: 'stream', text: 'out' },
          { output_type: 'display_data', data: { 'image/png': 'AA\n' } },
          { output_type: 'error', traceback: ['\u001b[31mBoom\u001b[0m'] }
        ]
      }
    ]
  }
  assert.equal(
    asMarkdown('n.ipynb', JSON.stringify(nb)),
    '# T\n\n```python\nx\n```\n\n```text\nout\n```\n\n![](data:image/png;base64,AA)\n```text\nBoom\n```\n'
  )
  assert.equal(asMarkdown('n.ipynb', '{bad'), '```json\n{bad\n```\n')
})
