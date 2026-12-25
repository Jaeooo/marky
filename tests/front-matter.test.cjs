const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { fenceFrontMatter } = loadTs(resolve('src/renderer/src/markdown/front-matter.ts'))

test('front matter becomes a YAML code block; the document follows it', () => {
  assert.equal(
    fenceFrontMatter('---\ntitle: 노트\ntags: [a, b]\n---\n# 제목\n'),
    '```yaml\ntitle: 노트\ntags: [a, b]\n```\n# 제목\n'
  )
  assert.equal(
    fenceFrontMatter('\uFEFF---\r\n제목: x\r\n---\r\n본문'),
    '```yaml\n제목: x\n```\n본문'
  )
  assert.equal(fenceFrontMatter('---\nkey:\n  - a\n...\n'), '```yaml\nkey:\n  - a\n```\n')
  // Backticks inside the metadata cannot close the block early.
  assert.match(fenceFrontMatter('---\ncode: "```"\n---\n'), /^````yaml\ncode: "```"\n````\n/)
})

test('every line keeps its number', () => {
  const source = '---\na: 1\nb: 2\n---\n\n# 제목\n\n본문\n'
  assert.deepEqual(fenceFrontMatter(source).split('\n').slice(4), source.split('\n').slice(4))
})

test('documents without front matter are left as they are', () => {
  for (const source of [
    '# 제목\n\n---\ntitle: x\n---\n',
    '---\n\n문단\n\n---\n',
    '---\n# 주석\n---\n',
    '---\ntitle: 닫히지 않음\n',
    '```ts\n---\na: 1\n---\n```\n'
  ])
    assert.equal(fenceFrontMatter(source), source)
})
