const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { before, test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

let createPdfSearchEngine
before(async () => {
  // Only the viewer module's two static CSS feature checks need a DOM.
  // Search itself runs the installed PDF.js controller, not a reimplementation.
  globalThis.window = { requestAnimationFrame: (fn) => setImmediate(fn) }
  globalThis.document = {
    documentElement: { style: {} },
    createElement: () => ({ style: {} })
  }
  await import('pdfjs-dist/legacy/build/pdf.mjs')
  const viewer = await import('pdfjs-dist/web/pdf_viewer.mjs')
  ;({ createPdfSearchEngine } = loadTs(resolve('src/renderer/src/pdf/pdf-search-engine.ts'), {
    'pdfjs-dist/web/pdf_viewer.mjs': viewer
  }))
})

const content = (...lines) => ({
  items: lines.map((str, i) => ({
    str,
    hasEOL: true,
    transform: [12, 0, 0, 12, 50, 700 - 100 * i]
  }))
})
function setup(pages) {
  let page = 1
  let snapshot
  const updates = []
  const navigation = []
  const waiters = new Set()
  const engine = createPdfSearchEngine(
    {
      numPages: pages.length,
      getPage: async (number) => ({
        getTextContent: async (options) => {
          assert.equal(options.disableNormalization, true)
          return await pages[number - 1]
        }
      })
    },
    {
      getPage: () => page,
      navigate: (next) => {
        page = next
        navigation.push(next)
      },
      onUpdate: (next) => {
        snapshot = next
        updates.push(next)
        for (const notify of waiters) notify()
      }
    }
  )
  const wait = (predicate) =>
    new Promise((yes, no) => {
      const timer = setTimeout(() => {
        waiters.delete(check)
        no(new Error('Search did not settle'))
      }, 3000)
      const check = () => {
        if (!snapshot || !predicate(snapshot)) return
        clearTimeout(timer)
        waiters.delete(check)
        yes(snapshot)
      }
      waiters.add(check)
      check()
    })
  return {
    engine,
    wait,
    navigation,
    updates,
    page: () => page,
    showPage: (next) => {
      page = next
    }
  }
}

test('search counts every page, treats punctuation literally and wraps navigation', async (t) => {
  const h = setup([content('A.B a.b'), content('axb'), content('a.b')])
  t.after(() => h.engine.dispose())
  h.engine.search('a.b')
  assert.equal(h.updates[0].pending, true)
  await h.wait((s) => !s.pending && s.total === 3)
  assert.deepEqual(Array.from(h.engine.matches(1).starts), [0, 4])
  h.engine.move(1)
  await h.wait((s) => s.activeIndex === 1)
  h.engine.move(1)
  await h.wait((s) => s.activeIndex === 2 && s.navigation >= 3)
  assert.equal(h.page(), 3)
  h.engine.move(1)
  await h.wait((s) => s.activeIndex === 0 && s.navigation >= 4)
  assert.equal(h.page(), 1)
  h.engine.move(-1)
  await h.wait((s) => s.activeIndex === 2 && s.navigation >= 5)
  assert.equal(h.page(), 3)
})

test('the matches are listed by page, and any of them can be gone to', async (t) => {
  const h = setup([content('one find', 'two find'), content('none'), content('a', 'find b')])
  t.after(() => h.engine.dispose())
  h.engine.search('find')
  const { matches } = await h.wait((s) => !s.pending && s.total === 3)
  assert.deepEqual(JSON.parse(JSON.stringify(matches.groups)), [
    { page: 1, first: 0, count: 2 },
    { page: 3, first: 2, count: 1 }
  ])
  assert.equal(matches.snippet(1).before, 'one find two ')
  assert.equal(matches.snippet(2).after, ' b')
  h.engine.goTo(2)
  await h.wait((s) => s.activeIndex === 2)
  assert.equal(h.page(), 3)
  h.engine.goTo(0)
  await h.wait((s) => s.activeIndex === 0)
  assert.equal(h.page(), 1)
  // Reading on to another page does not make the next choice start a new search from there.
  h.showPage(2)
  h.engine.goTo(1)
  const last = await h.wait((s) => s.activeIndex === 1)
  assert.equal(h.page(), 1)
  assert.equal(last.matches, matches)
  // Scrolled so that the page before the match counts as current: the next one still comes.
  h.engine.goTo(2)
  await h.wait((s) => s.activeIndex === 2)
  h.showPage(2)
  h.engine.move(1)
  await h.wait((s) => s.activeIndex === 0)
})

test('PDF normalization maps ligatures, Korean and wrapped words back to original offsets', async (t) => {
  const h = setup([content('oﬃce 한글'), content('of-', 'fice 한글')])
  t.after(() => h.engine.dispose())
  h.engine.search('office')
  await h.wait((s) => !s.pending && s.total === 2)
  assert.deepEqual(Array.from(h.engine.matches(1).lengths), [4])
  assert.deepEqual(Array.from(h.engine.matches(2).lengths), [7])
  h.engine.search('한글')
  await h.wait((s) => !s.pending && s.total === 2)
  assert.deepEqual(Array.from(h.engine.matches(1).starts), [5])
  assert.deepEqual(Array.from(h.engine.matches(1).lengths), [2])
})

test('match case and whole word search again at once, also behind Korean particles', async (t) => {
  const h = setup([content('Wave wave waves', '간격은 간격표 줄간격'), content('간격', '으로')])
  t.after(() => h.engine.dispose())
  const total = async (query, matchCase, wholeWord) => {
    h.engine.search(query, { matchCase, wholeWord })
    return (await h.wait((s) => !s.pending)).total
  }
  assert.equal(await total('wave', false, false), 3)
  assert.equal(await total('wave', true, false), 2)
  assert.equal(await total('wave', true, true), 1)
  assert.deepEqual(Array.from(h.engine.matches(1).starts), [5])
  assert.equal(await total('wave', false, true), 2)
  assert.equal(await total('간격', false, false), 4)
  assert.equal(await total('간격', false, true), 2)
  assert.deepEqual(Array.from(h.engine.matches(1).starts), [15])
})

test('close clears highlights and reopen preserves the query and selected result', async (t) => {
  const h = setup([content('find'), content('find find')])
  t.after(() => h.engine.dispose())
  h.engine.search('find')
  await h.wait((s) => !s.pending && s.total === 3)
  h.engine.move(1)
  await h.wait((s) => s.activeIndex === 1 && s.navigation >= 2)
  h.engine.close()
  assert.equal(h.engine.matches(2).starts.length, 0)
  h.showPage(1)
  await new Promise((yes) => setImmediate(yes))
  h.engine.search('find')
  await h.wait((s) => !s.pending && s.total === 3 && s.activeIndex === 1)
  await new Promise((yes) => setImmediate(yes))
  assert.equal(h.engine.matches(2).selected, 0)
  assert.equal(h.navigation.length, 3)
  assert.equal(h.page(), 2)
})

test('rapid replacement uses the latest query when delayed text extraction finishes', async (t) => {
  let finish
  const delayed = new Promise((yes) => {
    finish = yes
  })
  const h = setup([delayed, content('new')])
  t.after(() => h.engine.dispose())
  h.engine.search('old')
  await new Promise((yes) => setImmediate(yes))
  h.engine.search('new')
  finish(content('old new new'))
  await h.wait((s) => !s.pending && s.total === 3)
  assert.deepEqual(Array.from(h.engine.matches(1).starts), [4, 8])
})

test('disposing while extraction is pending prevents stale updates and page navigation', async () => {
  let finish
  const h = setup([
    new Promise((yes) => {
      finish = yes
    })
  ])
  h.engine.search('old')
  await new Promise((yes) => setImmediate(yes))
  h.engine.dispose()
  const count = h.updates.length
  finish(content('old'))
  await new Promise((yes) => setImmediate(yes))
  assert.equal(h.updates.length, count)
  assert.equal(h.navigation.length, 0)
  assert.equal(h.engine.matches(1).starts.length, 0)
})

test('image-only pages, absent queries and whitespace return no matches', async (t) => {
  const h = setup([content(), content('text')])
  t.after(() => h.engine.dispose())
  h.engine.search('missing')
  await h.wait((s) => !s.pending && s.total === 0)
  assert.equal(h.navigation.length, 0)
  h.engine.search('   ')
  await new Promise((yes) => setImmediate(yes))
  assert.equal(h.updates.at(-1).pending, false)
  assert.equal(h.engine.matches(2).starts.length, 0)
})

test('range mapping spans text items without altering PDF selection text', () => {
  const { pdfSearchRanges } = loadTs(resolve('src/renderer/src/pdf/pdf-search-ranges.ts'))
  const strings = ['', '한😀', '', '글 oﬃce', ' tail']
  const nodes = strings.map((text) => (text ? { nodeType: 3, textContent: text } : null))
  const layer = {
    textContentItemsStr: strings,
    textDivs: nodes.map((node) => ({ firstChild: node }))
  }
  const document = {
    createRange: () => ({
      setStart(node, offset) {
        this.start = [node, offset]
      },
      setEnd(node, offset) {
        this.end = [node, offset]
      }
    })
  }
  const ranges = pdfSearchRanges(layer, [0, 2, 5, 500], [4, 1, 4, 1], document)
  assert.equal(ranges.length, 3)
  assert.deepEqual(Array.from(ranges[0].range.start), [nodes[1], 0])
  assert.deepEqual(Array.from(ranges[0].range.end), [nodes[3], 1])
  assert.deepEqual(Array.from(ranges[2].range.start), [nodes[3], 2])
  assert.deepEqual(Array.from(ranges[2].range.end), [nodes[3], 6])
  assert.deepEqual(strings, ['', '한😀', '', '글 oﬃce', ' tail'])
})
