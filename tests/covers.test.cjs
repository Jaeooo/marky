const assert = require('node:assert/strict')
const {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync
} = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { Covers } = loadTs(resolve('src/main/covers.ts'))
const { firstLines, normalizeCover } = loadTs(resolve('src/shared/cover.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))
const lines = [{ kind: 'title', text: 'Waves' }]
const picture = 'data:image/webp;base64,UklGRg=='

function store(t, count = 3) {
  const dir = mkdtempSync(join(tmpdir(), 'muni-covers-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const files = Array.from({ length: count }, (_, i) => join(dir, `file-${i}.md`))
  for (const file of files) writeFileSync(file, '# Test')
  const recent = [...files]
  const folder = join(dir, 'covers')
  const kept = () => (existsSync(folder) ? readdirSync(folder) : [])
  return { files, recent, kept, covers: new Covers(folder, () => recent) }
}

test('a cover is kept for the version of the file it was made from', async (t) => {
  const { covers, files, kept } = store(t)
  assert.equal(await covers.has(files[0]), false)
  assert.equal(await covers.save(files[0], lines), true)
  assert.equal(await covers.save(files[1], picture), true)
  assert.equal(await covers.has(files[0]), true)
  assert.deepEqual(plain(await covers.read(files)), { [files[0]]: lines, [files[1]]: picture })

  utimesSync(files[0], new Date(), new Date(Date.now() + 5000))
  assert.equal(await covers.has(files[0]), false)
  assert.deepEqual(Object.keys(await covers.read(files)), [files[1]])
  await covers.tidy() // after the deletion that reading started
  assert.equal(kept().length, 1)
})

test('a new version replaces the old cover', async (t) => {
  const { covers, files, kept } = store(t)
  await covers.save(files[0], picture)
  utimesSync(files[0], new Date(), new Date(Date.now() + 5000))
  await covers.save(files[0], lines)
  assert.equal(kept().length, 1)
  assert.deepEqual(plain(await covers.read(files)), { [files[0]]: lines })
})

test('covers go with their entries, and only recent files get one', async (t) => {
  const { covers, files, recent, kept } = store(t)
  for (const file of files) await covers.save(file, lines)
  recent.splice(0, 1)
  await covers.tidy()
  assert.equal(kept().length, 2)
  assert.equal(await covers.save(files[0], lines), false)
  assert.equal(kept().length, 2)
  await covers.remove(files[1])
  assert.deepEqual(Object.keys(await covers.read(files)), [files[2]])
  recent.length = 0
  await covers.tidy()
  assert.equal(kept().length, 0)
})

test('the number of covers is bounded, however many files are pinned', async (t) => {
  const { covers, files, kept } = store(t, 70)
  for (const file of files) await covers.save(file, lines)
  assert.equal(kept().length, 60)
})

test('a missing file or a damaged cover only means there is none', async (t) => {
  const { covers, files, kept } = store(t)
  await covers.save(files[0], lines)
  await covers.save(files[1], lines)
  rmSync(files[0])
  assert.equal(await covers.save(files[0], lines), false)
  // The file may be on a drive that comes back: its cover stays.
  assert.deepEqual(Object.keys(await covers.read(files)), [files[1]])
  assert.equal(kept().length, 2)
  for (const name of kept()) writeFileSync(join(files[0], '..', 'covers', name), '{bad')
  assert.deepEqual(plain(await covers.read(files)), {})
})

test('only small pictures and plain lines are accepted', () => {
  assert.equal(normalizeCover(picture), picture)
  for (const bad of [
    null,
    [],
    {},
    'https://example.com/a.png',
    'data:image/svg+xml;base64,AAAA',
    `data:image/webp;base64,${'A'.repeat(100_001)}`,
    [null],
    [{ kind: 'script', text: 'x' }],
    [{ kind: 'text', text: 1 }]
  ])
    assert.equal(normalizeCover(bad), null)
  const long = normalizeCover(Array(50).fill({ kind: 'text', text: 'x'.repeat(900), extra: 1 }))
  assert.equal(long.length, 14)
  assert.deepEqual(plain(long[0]), { kind: 'text', text: 'x'.repeat(160) })
})

/** Enough of a DOM for firstLines: `[tag, text or children]`. */
function dom(tree, parentElement = null) {
  const [tagName, content] = tree
  const el = { tagName, parentElement, querySelectorAll: () => [] }
  el.children = typeof content === 'string' ? [] : content.map((child) => dom(child, el))
  el.textContent =
    typeof content === 'string' ? content : el.children.map((c) => c.textContent).join('')
  el.closest = (selector) =>
    selector.split(', ').includes(tagName.toLowerCase()) ? el : parentElement?.closest(selector)
  el.getElementsByTagName = () => el.children.flatMap((c) => [c, ...c.getElementsByTagName()])
  return el
}

test('the first lines keep headings, code and table rows, each once', () => {
  const root = dom([
    'DIV',
    [
      ['H1', ' Waves\n and tides '],
      ['P', ''],
      ['UL', [['LI', [['P', 'One']]]]],
      ['SVG', [['P', 'a label']]],
      ['H3', 'Code'],
      ['PRE', 'if (a)\n  b()\n\n'],
      [
        'TABLE',
        [
          [
            'TR',
            [
              ['TD', 'a'],
              ['TD', 'b']
            ]
          ]
        ]
      ]
    ]
  ])
  const expected = [
    { kind: 'title', text: 'Waves and tides' },
    { kind: 'text', text: 'One' },
    { kind: 'heading', text: 'Code' },
    { kind: 'code', text: 'if (a)' },
    { kind: 'code', text: '  b()' },
    { kind: 'text', text: 'a   b' }
  ]
  assert.deepEqual(plain(firstLines(root)), expected)
  // As main runs it in an HTML page: by its source text alone.
  assert.deepEqual(plain(new Function('root', `return (${firstLines})(root)`)(root)), expected)
  const many = dom(['DIV', Array.from({ length: 100 }, () => ['P', 'x'.repeat(500)])])
  assert.equal(firstLines(many).length, 14)
  assert.equal(firstLines(many)[0].text.length, 160)
})
