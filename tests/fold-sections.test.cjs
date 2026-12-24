const assert = require('node:assert/strict')
const { join } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { readSections, sectionsAround, sectionsToFold, toFolded, toUnfolded } = loadTs(
  join(__dirname, '../src/renderer/src/folding/sections.ts')
)

const el = (tag, id = '', children = [], attributes = []) => ({
  tagName: tag.toUpperCase(),
  id,
  children,
  hasAttribute: (name) => attributes.includes(name)
})
const article = (...children) => el('article', '', children)
const hidden = (root, ...folded) =>
  Array.from(readSections(root, new Set(folded)).runs, (run) => [
    run.heading.id,
    ...Array.from(run.hidden, (element) => element.id)
  ])

const page = article(
  el('h1', 'title'),
  el('p', 'intro'),
  el('h2', 'a'),
  el('p', 'a1'),
  el('h3', 'a-a'),
  el('p', 'a2'),
  el('h2', 'b'),
  el('p', 'b1'),
  el('section', 'notes', [el('h2', 'footnote-label'), el('ol')], ['data-footnotes'])
)

test('a fold hides everything up to the next heading of the same or a higher level', () => {
  assert.deepEqual(hidden(page, 'a'), [['a', 'a1', 'a-a', 'a2']])
  assert.deepEqual(hidden(page, 'a-a'), [['a-a', 'a2']])
})

test('a fold inside a folded section waits until that one opens', () => {
  assert.deepEqual(hidden(page, 'a', 'a-a'), [['a', 'a1', 'a-a', 'a2']])
})

test('footnotes stay after the last section, and unknown headings fold nothing', () => {
  assert.deepEqual(hidden(page, 'b'), [['b', 'b1']])
  assert.deepEqual(hidden(page, 'title')[0].at(-1), 'b1')
  assert.deepEqual(hidden(page, 'gone'), [])
})

test('only headings with something under them can be folded', () => {
  const { sections } = readSections(
    article(el('h2', 'empty'), el('h2', 'full'), el('h3', 'last')),
    new Set(['empty'])
  )
  assert.deepEqual(
    Array.from(sections, (section) => section.foldable),
    [false, true, false]
  )
  assert.deepEqual(hidden(article(el('h2', 'empty'), el('h2', 'next')), 'empty'), [])
})

test('sections run through raw HTML groups; headings in quotes are plain content', () => {
  const root = article(
    el('div', 'banner', [el('h1', 'title'), el('p', 'badge')]),
    el('p', 'intro'),
    el('h2', 'a'),
    el('blockquote', 'quote', [el('h1', 'quoted')]),
    el('div', 'inner', [el('h3', 'a-a')]),
    el('div', 'mixed', [el('p', 'end-of-a'), el('h2', 'b')]),
    el('p', 'b1')
  )
  assert.deepEqual(hidden(root, 'a'), [['a', 'quote', 'inner', 'end-of-a']])
  assert.deepEqual(hidden(root, 'title'), [
    ['title', 'badge', 'intro', 'a', 'quote', 'inner', 'mixed', 'b1']
  ])
  assert.deepEqual(hidden(root, 'b'), [['b', 'b1']])
  assert.equal(
    readSections(root, new Set()).sections.some(({ heading }) => heading.id === 'quoted'),
    false
  )
})

test('a place is in the section of the heading before it and in those above', () => {
  const { sections } = readSections(page, new Set())
  const around = (last) => Array.from(sectionsAround(sections, last), ({ heading }) => heading.id)
  assert.deepEqual(around(2), ['a-a', 'a', 'title'])
  assert.deepEqual(around(3), ['b', 'title'])
  assert.deepEqual(around(-1), [])
})

test('folding all leaves the title of the document open', () => {
  const ids = (root) =>
    Array.from(sectionsToFold(readSections(root, new Set()).sections), ({ heading }) => heading.id)
  assert.deepEqual(ids(page), ['a', 'a-a', 'b'])
  assert.deepEqual(ids(article(el('h1', 'only'), el('p'))), ['only'])
  assert.deepEqual(ids(article(el('h1', 'x'), el('p'), el('h1', 'y'), el('p'))), ['x', 'y'])
})

test('saved positions count what is folded, and find their way back', () => {
  const edges = [
    { heading: 'a', bottom: 100, hidden: 500 },
    { heading: 'b', bottom: 300, hidden: 900 }
  ]
  for (const [top, unfolded] of [
    [40, 40],
    [100, 100],
    [101, 601],
    [300, 800],
    [310, 1210]
  ]) {
    assert.equal(toUnfolded(edges, top), unfolded)
    assert.equal(toFolded(edges, unfolded), top)
  }
  assert.equal(toFolded(edges, 101), 'a')
  assert.equal(toFolded(edges, 600), 'a')
  assert.equal(toFolded(edges, 1000), 'b')
})
