const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { DEFAULT_SETTINGS, normalizeSettings, isSettingsPatch } = loadTs(
  resolve('src/shared/settings.ts')
)
const plain = (value) => JSON.parse(JSON.stringify(value))
const { formatShortcut, SHORTCUTS } = loadTs(resolve('src/shared/shortcuts.ts'))

test('shortcut guide preserves plus and punctuation keys with platform-specific modifiers', () => {
  assert.equal(formatShortcut(SHORTCUTS.zoomIn, true), '⌘+')
  assert.equal(formatShortcut(SHORTCUTS.zoomIn, false), 'Ctrl++')
  assert.equal(formatShortcut(SHORTCUTS.theme, true), '⌘⇧L')
  assert.equal(formatShortcut(SHORTCUTS.theme, false), 'Ctrl+Shift+L')
  assert.equal(formatShortcut(SHORTCUTS.settings, true), '⌘,')
  assert.equal(formatShortcut(SHORTCUTS.moreTransparent, false), 'Ctrl+Alt+-')
  assert.equal(formatShortcut('Shift+Enter', true), '⇧Enter')
  assert.equal(formatShortcut('Plus', false), '+')
})

test('existing settings gain reading defaults without losing theme, opacity or zoom', () => {
  const previous = { theme: 'clear', clearAppearance: 'dark', opacity: 0.6, defaultZoom: 1.25 }
  assert.deepEqual(plain(normalizeSettings(previous)), {
    ...previous,
    language: 'system',
    paperTone: 'white',
    readingWidth: 'standard',
    lineSpacing: 'standard',
    pdfCleanCopy: true,
    readingFont: 'sans',
    textAlignment: 'left',
    readingProgress: 'time',
    windowSize: 'remember'
  })
})

test('the paper tone is kept, defaults to white, and rejects other colors', () => {
  const saved = { ...plain(DEFAULT_SETTINGS), paperTone: 'warm' }
  assert.deepEqual(plain(normalizeSettings(saved)), saved)
  assert.equal(normalizeSettings({ ...saved, paperTone: 'pink' }).paperTone, 'white')
  assert.equal(isSettingsPatch({ paperTone: 'gray' }), true)
  assert.equal(isSettingsPatch({ paperTone: '#fff' }), false)
})

test('the reading progress is kept, and an unknown one falls back to the time left', () => {
  const saved = { ...plain(DEFAULT_SETTINGS), readingProgress: 'off' }
  assert.deepEqual(plain(normalizeSettings(saved)), saved)
  assert.equal(normalizeSettings({ ...saved, readingProgress: true }).readingProgress, 'time')
  assert.equal(isSettingsPatch({ readingProgress: 'percent' }), true)
  assert.equal(isSettingsPatch({ readingProgress: 'pages' }), false)
})

test('language choice survives storage, defaults for old files, and rejects invalid patches', () => {
  for (const language of ['system', 'en', 'ko']) {
    const saved = { ...plain(DEFAULT_SETTINGS), language }
    assert.deepEqual(plain(normalizeSettings(JSON.parse(JSON.stringify(saved)))), saved)
    assert.equal(isSettingsPatch({ language }), true)
  }
  for (const language of ['ja', 'ko-KR', null, 1]) {
    assert.equal(normalizeSettings({ language, theme: 'dark' }).language, 'system')
    assert.equal(normalizeSettings({ language, theme: 'dark' }).theme, 'dark')
    assert.equal(isSettingsPatch({ language, theme: 'dark' }), false)
  }
})

const { resolveAppLanguage, createI18n } = loadTs(resolve('src/shared/i18n.ts'), {
  i18next: { default: require('i18next') },
  './locales/en.json': { default: require('../src/shared/locales/en.json') },
  './locales/ko.json': { default: require('../src/shared/locales/ko.json') }
})

test('explicit language overrides the OS, system narrows locales with an English fallback', () => {
  assert.equal(resolveAppLanguage('ko', 'en-US'), 'ko')
  assert.equal(resolveAppLanguage('en', 'ko-KR'), 'en')
  assert.equal(resolveAppLanguage('system', 'ko_KR'), 'ko')
  assert.equal(resolveAppLanguage('system', 'en-GB'), 'en')
  assert.equal(resolveAppLanguage('system', 'ja-JP'), 'en')
  assert.equal(resolveAppLanguage('system', undefined), 'en')
})

test('shared resources update UI and menu strings synchronously when the language changes', async () => {
  const instance = createI18n('en')
  assert.equal(instance.t('settings.general'), 'General')
  const changed = instance.changeLanguage('ko')
  assert.equal(instance.t('settings.general'), '일반')
  assert.equal(instance.t('menu.file'), '파일')
  await changed
  await instance.changeLanguage('en')
  assert.equal(instance.t('menu.file'), 'File')
})

test('joining the lines copied from a PDF is on until switched off', () => {
  assert.equal(normalizeSettings({ pdfCleanCopy: false }).pdfCleanCopy, false)
  assert.equal(normalizeSettings({ pdfCleanCopy: 0 }).pdfCleanCopy, true)
  assert.equal(isSettingsPatch({ pdfCleanCopy: false }), true)
  assert.equal(isSettingsPatch({ pdfCleanCopy: '1' }), false)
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

test('font and alignment are kept, and fall back one by one', () => {
  const saved = { ...plain(DEFAULT_SETTINGS), readingFont: 'serif', textAlignment: 'justify' }
  assert.deepEqual(plain(normalizeSettings(saved)), saved)
  assert.deepEqual(plain(normalizeSettings({ ...saved, readingFont: 'batang' })), {
    ...saved,
    readingFont: 'sans'
  })
  assert.equal(normalizeSettings({ ...saved, textAlignment: true }).textAlignment, 'left')
  assert.equal(isSettingsPatch({ readingFont: 'serif', textAlignment: 'justify' }), true)
  assert.equal(isSettingsPatch({ readingFont: 'mono' }), false)
  assert.equal(isSettingsPatch({ readingFont: 'serif', textAlignment: 'center' }), false)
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
