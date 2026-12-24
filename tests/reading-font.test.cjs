const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

function setup(load = async () => []) {
  const asked = []
  const { loadReadingFont } = loadTs(
    resolve('src/renderer/src/reading/reading-font.ts'),
    { react: {}, '@fontsource-variable/noto-serif-kr/index.css': {} },
    {
      document: {
        fonts: {
          load: (font, text) => {
            asked.push([font, text])
            return load()
          }
        }
      }
    }
  )
  return { loadReadingFont, asked }
}

test('the default font loads nothing', async () => {
  const { loadReadingFont, asked } = setup()
  await loadReadingFont('sans', '물결')
  assert.deepEqual(asked, [])
})

test('the serif is asked for each character of the text once, and for Latin', async () => {
  const { loadReadingFont, asked } = setup()
  await loadReadingFont('serif', '물결 물결 漢字')
  assert.equal(asked.length, 1)
  assert.match(asked[0][0], /Noto Serif KR Variable/)
  assert.equal(asked[0][1], 'a물결 漢字')
})

test('a font that does not load leaves the text in the other one, without an error', async () => {
  const { loadReadingFont } = setup(() => Promise.reject(new Error('no file')))
  await loadReadingFont('serif', '물결')
})

test('the bundled serif has every Hangul syllable', () => {
  const css = require('node:fs').readFileSync(
    require.resolve('@fontsource-variable/noto-serif-kr/index.css'),
    'utf8'
  )
  const has = new Set()
  for (const [, from, to = from] of css.matchAll(/U\+([0-9a-f]+)(?:-([0-9a-f]+))?/gi))
    for (let code = parseInt(from, 16); code <= parseInt(to, 16); code++) has.add(code)
  for (let code = 0xac00; code <= 0xd7a3; code++) assert.ok(has.has(code), code.toString(16))
})
