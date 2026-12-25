const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { joinLetters, ownIds, plainFormulas, shareFonts } = loadTs(resolve('src/main/hwp-page.ts'))

const letter = (text, x, y, more = '') =>
  `<text x="${x}" y="${y}" font-family="&apos;Batang&apos;,serif" font-size="20" fill="#000000"${more}>${text}</text>\n`
const words = (svg) =>
  [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map(([, line]) => line.replace(/<[^>]*>/g, ''))
const run = (text, x, y, step = 20) => ({
  text,
  x,
  y,
  h: 20,
  charX: [...text].map((_, at) => at * step)
})

test('the letters of a line are one text, with the spaces that the document has', () => {
  const svg =
    letter('물', 0, 18) + letter('결', 20, 18) + letter('이', 60, 18) + letter('다', 0, 48)
  const joined = joinLetters(svg, [run('물결 이', 0, 0), run('다', 0, 30)])
  assert.deepEqual(words(joined), ['물결 이', '다'])
  // Each letter stays where it was.
  assert.match(joined, /x="0 20 54 60"/)
  // Set wide apart, but one word.
  const wide = letter('물', 0, 18) + letter('결', 40, 18)
  assert.deepEqual(words(joinLetters(wide, [run('물결', 0, 0, 40)])), ['물결'])
})

test('letters pressed into a width keep the width of the whole word', () => {
  const pressed = ' textLength="8" lengthAdjust="spacingAndGlyphs"'
  const joined = joinLetters(letter('&lt;', 10, 18, pressed) + letter('b', 18, 18, pressed), [
    run('<b', 10, 0, 8)
  ])
  assert.match(joined, /<tspan x="10" textLength="16" lengthAdjust="spacingAndGlyphs"[^>]*>&lt;b</)
})

test('a space before pressed letters takes none of their width', () => {
  const pressed = ' textLength="6" lengthAdjust="spacingAndGlyphs"'
  const svg = letter('장', 0, 18) + letter('1', 30, 18, pressed) + letter('2', 46, 18, pressed)
  const joined = joinLetters(svg, [run('장', 0, 0), run(' 1', 20, 0, 10), run(' 2', 36, 0, 10)])
  assert.deepEqual(words(joined), ['장 1 2'])
  assert.match(joined, /<tspan x="30" textLength="6"[^>]*>1</)
  assert.match(joined, /<tspan x="46" textLength="6"[^>]*>2</)
})

test('narrow letters keep their scale, and a formula is left as it is', () => {
  const narrow = (text, x) =>
    `<text transform="translate(${x},18) scale(0.5000,1)" font-size="20" fill="#000000">${text}</text>\n`
  const joined = joinLetters(narrow('가', 10) + narrow('나', 20), [run('가나', 10, 0, 10)])
  assert.match(joined, /transform="scale\(0.5,1\)"><tspan x="20 40"/)
  const formula = '<text x="0" y="0" transform="matrix(1 0 0 1 5 5)" font-size="14">x</text>\n'
  assert.equal(joinLetters(formula, []).trim(), formula.trim())
})

test('the letters of a formula are plain ones', () => {
  const formula = (code) => `<text font-family="HyhwpEQ">${String.fromCharCode(code)}</text>`
  assert.match(plainFormulas(formula(0xe0fc)), /font-style="italic">x</)
  assert.match(plainFormulas(formula(0xe03d)), /serif">0</)
  assert.match(plainFormulas(formula(0xe055)), />&lt;</)
  assert.equal(plainFormulas(formula(0xe099)), formula(0xe099))
})

test('pages do not share ids, and fonts are named once', () => {
  assert.equal(
    ownIds('<clipPath id="c1"/><g clip-path="url(#c1)"/><use xlink:href="#c1"/>', 2),
    '<clipPath id="p2-c1"/><g clip-path="url(#p2-c1)"/><use xlink:href="#p2-c1"/>'
  )
  const { svg, css } = shareFonts(letter('가', 0, 0) + letter('나', 20, 0))
  assert.equal(css, ".f0{font-family:'Batang',serif}")
  assert.equal(svg.match(/class="f0"/g).length, 2)
  // A name in the file cannot end the style of the page.
  const bad = '<text font-family="a}&lt;/style>">x</text>'
  assert.equal(shareFonts(bad).css, '')
})
