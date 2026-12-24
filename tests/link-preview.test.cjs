const assert = require('node:assert/strict')
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { linkPreview } = loadTs(resolve('src/main/link-preview.ts'), {}, { URL })
const { rehypeLinkFile } = loadTs(resolve('src/renderer/src/markdown/link-file.ts'), {}, { URL })
const { sectionEnd } = loadTs(resolve('src/renderer/src/markdown/link-target.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))

const text = (value) => ({ type: 'text', value })
const el = (tagName, properties = {}, children = []) => ({
  type: 'element',
  tagName,
  properties,
  children
})
const BASE = 'file:///notes/b.md'
const run = (children, id = '') => {
  const tree = { type: 'root', children }
  rehypeLinkFile(id, BASE)()(tree)
  return plain(tree.children)
}

test('only small Markdown and text files beside the document are read for a card', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-links-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const from = join(dir, 'a.md')
  const long = '가나다라\n'.repeat(8000)
  writeFileSync(join(dir, '용어 모음.md'), '# 용어')
  writeFileSync(join(dir, 'code.ts'), 'let a = 1')
  writeFileSync(join(dir, 'long.md'), long)
  writeFileSync(join(dir, 'handbook.md'), long.repeat(3))
  writeFileSync(join(dir, 'huge.txt'), 'x'.repeat(600 * 1024))
  writeFileSync(join(dir, 'book.pdf'), '%PDF')
  mkdirSync(join(dir, 'folder.md'))
  assert.equal(await linkPreview(from, './%EC%9A%A9%EC%96%B4%20모음.md'), '# 용어')
  assert.equal(await linkPreview(from, 'code.ts'), '```ts\nlet a = 1\n```\n')
  // The beginning is enough, but a heading can be anywhere.
  assert.equal((await linkPreview(from, 'long.md')).length, 20_000)
  assert.equal(await linkPreview(from, 'long.md#x'), long)
  assert.equal((await linkPreview(from, 'handbook.md')).length, 20_000)
  for (const href of [
    'handbook.md#x',
    'huge.txt',
    'book.pdf',
    'folder.md',
    'none.md',
    'file://server/share/a.md',
    '//server/share/a.md',
    'https://example.com/a.md',
    'javascript:alert(1)',
    ''
  ])
    assert.equal(await linkPreview(from, href), null, href)
})

test('a section ends at the next heading as high, or when it is long', () => {
  const end = (levels, start, size = 10) =>
    sectionEnd(
      levels,
      start,
      (level) => level,
      () => size
    )
  assert.equal(end([1, 0, 2, 0, 3, 0, 2, 0], 2), 6)
  assert.equal(end([2, 0, 1, 0], 0), 2)
  assert.equal(end([2, 0, 0], 0), 3)
  // From a paragraph on, headings do not end it.
  assert.equal(end([0, 2, 1, 0], 0), 4)
  assert.equal(end([2, 0, 0, 0, 0], 0, 2500), 3)
})

test("a link's card has the section it names, or the beginning", () => {
  const doc = () => [
    el('h1', { id: 'a' }, [text('A')]),
    el('p', {}, [text('one')]),
    el('div', {}, [el('h2', { id: 'b' }, [text('B')]), el('p', {}, [text('two')])]),
    el('p', {}, [el('span', { id: 'spot' }), text('three')]),
    el('h1', { id: 'c' }, [text('C')]),
    el('section', { dataFootnotes: '' }, [text('notes')])
  ]
  const words = (children) => JSON.stringify(children).match(/(?<="value":")[^"]+/g)
  assert.deepEqual(words(run(doc())), ['A', 'one', 'B', 'two', 'three', 'C', 'notes'])
  assert.deepEqual(words(run(doc(), 'a')), ['A', 'one', 'B', 'two', 'three'])
  assert.deepEqual(words(run(doc(), 'b')), ['B', 'two'])
  assert.deepEqual(words(run(doc(), 'spot')), ['three', 'C', 'notes'])
  assert.deepEqual(words(run(doc(), 'c')), ['C'])
  assert.equal(words(run(doc(), 'none'))[0], 'A')
  assert.deepEqual(run([]), [])
})

test('another file in a card loads nothing from the network and brings no ids', () => {
  const [box, code] = run([
    el('div', { id: 'root', style: 'background:u\\72l(https://x.example)' }, [
      el('style', {}, [text('body{}')]),
      el('video', { src: 'https://x.example/a.mp4' }),
      el('img', { src: 'https://x.example/a.png', alt: 'far' }),
      el('img', { src: '//server/share/a.png', srcSet: 'https://x.example/b.png 2x' }),
      el('img', { src: './near.png' }),
      el('image', { xLinkHref: 'https://x.example/a.png' }),
      el('rect', { fill: 'url(https://x.example/a.svg#b)' }),
      el('a', { href: 'https://x.example', ping: 'https://x.example' }),
      el('span', { style: 'height:1em' })
    ]),
    {
      ...el('pre'),
      data: { markyCodeBlock: { text: 'flowchart LR', language: 'mermaid' } }
    }
  ])
  assert.deepEqual(box.properties, {})
  assert.deepEqual(
    box.children.map((child) => [child.tagName, child.properties]),
    [
      ['img', { alt: 'far' }],
      ['img', {}],
      ['img', { src: './near.png' }],
      ['image', {}],
      ['rect', {}],
      ['a', { href: 'https://x.example', tabIndex: -1 }],
      ['span', { style: 'height:1em' }]
    ]
  )
  assert.equal(code.data.markyCodeBlock.language, 'text')
})
