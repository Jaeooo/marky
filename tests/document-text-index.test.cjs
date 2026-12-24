const assert = require('node:assert/strict')
const { join } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

// Minimal DOM contract: real nodes/ranges are checked in Electron; count style reads here.
class Element {
  nodeType = 1
  constructor(tagName, children = [], options = {}) {
    this.tagName = tagName.toUpperCase()
    this.childNodes = children
    this.options = options
    this.style = { display: options.inlineDisplay ?? '' }
  }
  matches() {
    return Boolean(this.options.skipped)
  }
  hasAttribute(name) {
    return Boolean(this.options[{ hidden: 'hidden', 'data-fold-hidden': 'folded' }[name]])
  }
}
const text = (textContent) => ({ nodeType: 3, textContent })
const element = (tag, children, options) => new Element(tag, children, options)

function fixture(children) {
  let styleReads = 0
  const textIndex = loadTs(
    join(__dirname, '../src/renderer/src/search/document-text-index.ts'),
    {},
    {
      Element,
      Node: { TEXT_NODE: 3 },
      getComputedStyle(node) {
        styleReads++
        return {
          display:
            node.options.display ??
            (['SPAN', 'STRONG', 'CODE'].includes(node.tagName) ? 'inline' : 'block'),
          visibility: node.options.visibility ?? 'visible'
        }
      }
    }
  )
  const { DocumentTextIndex } = textIndex
  const { documentMatches } = loadTs(
    join(__dirname, '../src/renderer/src/search/document-matches.ts'),
    { './document-text-index': textIndex }
  )
  const article = element('article', children)
  article.ownerDocument = {
    createRange() {
      return {
        setStart(node, offset) {
          this.start = { node, offset }
        },
        setEnd(node, offset) {
          this.end = { node, offset }
        }
      }
    }
  }
  return {
    article,
    index: new DocumentTextIndex(article),
    documentMatches,
    reads: () => styleReads
  }
}

test('formatted matches span original nodes with Unicode-safe range offsets', () => {
  const first = text('😀 inline ')
  const second = text('formatting')
  const { index } = fixture([element('p', [first, element('strong', [second])])])
  const [range] = index.find('inline formatting')
  assert.equal(range.start.node, first)
  assert.equal(range.start.offset, 3)
  assert.equal(range.end.node, second)
  assert.equal(range.end.offset, 10)
})

test('paragraphs, cells, line breaks and hidden UI cannot join a match', () => {
  const { index } = fixture([
    element('p', [text('before')]),
    element('p', [text('after')]),
    element('tr', [element('td', [text('left')]), element('td', [text('right')])]),
    element('p', [text('one'), element('br'), text('two')]),
    element('p', [text('start'), element('span', [text('hidden')], { hidden: true }), text('end')]),
    element('span', [text('script')], { skipped: true }),
    element('p', [text('display')], { display: 'none' }),
    element('p', [text('invisible')], { visibility: 'hidden' })
  ])
  for (const query of [
    'beforeafter',
    'leftright',
    'onetwo',
    'startend',
    'hidden',
    'script',
    'display',
    'invisible'
  ])
    assert.equal(index.find(query).length, 0, query)
  assert.equal(index.find('after').length, 1)
})

test('text in a folded section is found, unless the author hid it', () => {
  const { index } = fixture([
    element('p', [text('folded')], { folded: true, display: 'none' }),
    element('p', [text('secret')], { folded: true, display: 'none', inlineDisplay: 'none' })
  ])
  assert.equal(index.find('folded').length, 1)
  assert.equal(index.find('secret').length, 0)
})

test('typing reuses indexed DOM; empty queries do not scan and invalidation reads fresh nodes', () => {
  const old = text('old needle')
  const paragraph = element('p', [old])
  const { index, reads } = fixture([paragraph])
  assert.equal(index.find(' ').length, 0)
  assert.equal(reads(), 0)
  assert.equal(index.find('needle').length, 1)
  const initialReads = reads()
  assert.equal(index.find('old').length, 1)
  assert.equal(index.find('missing').length, 0)
  assert.equal(reads(), initialReads)
  const replacement = text('new 한글 검색')
  paragraph.childNodes = [replacement]
  index.invalidate()
  assert.equal(index.find('old').length, 0)
  const [range] = index.find('한글 검색')
  assert.equal(range.start.node, replacement)
  assert.equal(range.start.offset, 4)
  assert.ok(reads() > initialReads)
  paragraph.options.hidden = true
  index.invalidate()
  assert.equal(index.find('한글 검색').length, 0)
})

test('matches are grouped by the heading above them', () => {
  const { index, documentMatches } = fixture([
    element('p', [text('a word first')]),
    element('h2', [text('The '), element('strong', [text('word')])]),
    element('p', [text('word and word')]),
    element('h3', [text('Empty')]),
    element('h2', [text('Last')]),
    element('ul', [element('li', [text('one more word here')])])
  ])
  const matches = documentMatches('word', index.find('word'))
  assert.deepEqual(JSON.parse(JSON.stringify(matches.groups)), [
    { first: 0, count: 1 },
    { heading: 'The word', first: 1, count: 3 },
    { heading: 'Last', first: 4, count: 1 }
  ])
  const { before, match, after } = matches.snippet(4)
  assert.equal(`${before}[${match}]${after}`, 'one more [word] here')
})
