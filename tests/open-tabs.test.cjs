const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, unlinkSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

test('open tabs come back without the files that are gone', () => {
  const { OpenTabs } = loadTs(resolve('src/main/open-tabs.ts'))
  const dir = mkdtempSync(join(tmpdir(), 'muni-tabs-'))
  const read = () => JSON.parse(JSON.stringify(new OpenTabs(join(dir, 'tabs.json')).read()))
  try {
    assert.deepEqual(read(), { paths: [], active: 0 })
    const [a, b, c] = ['a.md', 'b.pdf', 'c.md'].map((name) => join(dir, name))
    for (const path of [a, b, c]) writeFileSync(path, '')
    new OpenTabs(join(dir, 'tabs.json')).save([a, b, c], 2)
    assert.deepEqual(read(), { paths: [a, b, c], active: 2 })
    unlinkSync(a)
    assert.deepEqual(read(), { paths: [b, c], active: 1 })
    unlinkSync(c)
    assert.deepEqual(read(), { paths: [b], active: 0 })
    writeFileSync(join(dir, 'tabs.json'), '{"paths": 3')
    assert.deepEqual(read(), { paths: [], active: 0 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
