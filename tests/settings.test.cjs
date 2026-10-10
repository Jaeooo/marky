const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { DEFAULT_SETTINGS, normalizeSettings, isSettingsPatch } = loadTs(
  resolve('src/shared/settings.ts')
)
const plain = (value) => JSON.parse(JSON.stringify(value))

test('existing settings gain reading defaults without losing theme, opacity or zoom', () => {
  const previous = { theme: 'clear', clearAppearance: 'dark', opacity: 0.6, defaultZoom: 1.25 }
  assert.deepEqual(plain(normalizeSettings(previous)), {
    ...previous,
    readingWidth: 'standard',
    lineSpacing: 'standard'
  })
})

test('damaged reading preferences fall back independently while valid values survive JSON storage', () => {
  const saved = { ...plain(DEFAULT_SETTINGS), readingWidth: 'wide', lineSpacing: 'compact' }
  assert.deepEqual(plain(normalizeSettings(JSON.parse(JSON.stringify(saved)))), saved)
  assert.deepEqual(
    plain(normalizeSettings({ ...saved, readingWidth: 'full', lineSpacing: null })),
    { ...saved, readingWidth: 'standard', lineSpacing: 'standard' }
  )
  assert.equal(normalizeSettings({ ...saved, lineSpacing: 2 }).readingWidth, 'wide')
  assert.equal(normalizeSettings({ ...saved, readingWidth: [] }).lineSpacing, 'compact')
})

test('settings IPC accepts reading changes and rejects an invalid patch as a whole', () => {
  assert.equal(isSettingsPatch({ readingWidth: 'narrow' }), true)
  assert.equal(isSettingsPatch({ lineSpacing: 'relaxed', defaultZoom: 1.5 }), true)
  for (const patch of [
    { readingWidth: 'full' },
    { lineSpacing: 2 },
    { readingWidth: 'wide', lineSpacing: null },
    { lineSpacing: 'compact', unknown: true },
    [],
    null
  ])
    assert.equal(isSettingsPatch(patch), false)
})
