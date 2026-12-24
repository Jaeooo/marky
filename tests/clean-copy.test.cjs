const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { cleanText } = loadTs(resolve('src/renderer/src/pdf/clean-copy.ts'))
const { koreanSpace, readKorean } = loadTs(resolve('src/renderer/src/pdf/korean-space.ts'))

// Lines as pdf.js gave them for real files, their pieces put together:
// left, baseline, width, letter height, text and, for code, the font.
const item = ([x, y, width, height, str, fontName = 'f1']) => ({
  str,
  transform: [height, 0, 0, height, x, y],
  width,
  height,
  fontName,
  hasEOL: true
})
const page = (rows, more = {}) => ({ items: rows.map(item), ...more })
const clean = (...pages) => cleanText(pages).split('\n')
/** Full lines of 100 with a short last one, each 10 high. */
const lines = (...texts) =>
  page(texts.map((text, i) => [0, 500 - i * 14, i < texts.length - 1 ? 300 : 200, 10, text]))

test('English columns: hyphens go, paragraphs stay, a sentence goes on in the next column', () => {
  const rows = [
    [63, 674.7, 195.5, 9.5, 'same place every morning, so that the com'],
    [258.5, 674.7, 14.8, 9.5, 'par'],
    [273.3, 674.7, 2.6, 9.5, 'i'],
    [275.9, 674.7, 9.5, 9.5, '‐', 'f69'],
    [63, 660.4, 222.4, 9.5, 'son between days does not depend on the shape'],
    [63, 646.2, 222.3, 9.5, 'of the shore. A long and careful observation is'],
    [63, 631.9, 152.8, 9.5, 'worth more than many short ones.'],
    [63, 610.2, 222.4, 9.5, 'As Figure 4 shows, the spacing settles after a few'],
    [63, 595.9, 222.4, 9.5, 'minutes. Waves that travel over shallow water'],
    [63, 581.7, 222.4, 9.5, 'change their spacing before they change their'],
    [310.9, 717.4, 222.4, 9.5, 'height so that the days of the week, and the shape'],
    [310.9, 703.2, 222.3, 9.5, 'of the shore. A long and careful observation is'],
    [310.9, 688.9, 152.8, 9.5, 'worth more than many short ones.']
  ]
  const copied = page(rows, { fixedFonts: new Set(['f69']) })
  // pdf.js ends no line between the pieces of one.
  for (const piece of copied.items.slice(0, 3)) piece.hasEOL = false
  const [first, second, ...rest] = clean(copied)
  assert.equal(
    first,
    'same place every morning, so that the comparison between days does not depend on the shape of the shore. A long and careful observation is worth more than many short ones.'
  )
  assert.match(second, /^As Figure 4 .* change their height so that .* short ones\.$/)
  assert.equal(rest.length, 0)
})

test('Korean lines join inside a word and between two', () => {
  const rows = [
    [63, 745.9, 200.6, 22, '물결 무늬 관찰 보고서'],
    [63, 713.7, 142.3, 11, '무늬 시험용 문서 · 책갈피 없음'],
    [
      63,
      651.4,
      470.2,
      11,
      '실제로는 간격과 높이가 있습니다. 관찰 기록은 날짜, 풍속, 물결 간격의 세 항목으로 이루'
    ],
    [63, 633.4, 280.5, 11, '어집니다. 결과를 비교할 때는 같은 시각의 값만 사용했습니다.'],
    [
      63,
      607.2,
      470.2,
      11,
      '물결 하나를 오래 들여다보면 되풀이되는 것처럼 보이지만, 실제로는 간격과 높이가 조금씩'
    ],
    [
      63,
      589.2,
      470.2,
      11,
      '어긋나 있습니다. 측정은 아침과 저녁에 한 번씩 했고, 따로 표시했습니다. 값이 크'
    ],
    [
      63,
      571.2,
      470.2,
      11,
      '게 튀는 날은 이유를 적었습니다. 이 문서는 직접 쓴 글입니다. 넓은 들판을 지나 강가'
    ],
    [63, 552.4, 293.7, 11, '에 이르면 바람의 방향이 바뀌고, 물결의 무늬도 함께 달라집니다.'],
    [63, 526.2, 470.2, 11, '전체 흐름은 그림 1과 표 1에 정리했습니다. 자세한 비교는 그림 3과'],
    [63, 508.2, 256.9, 11, 'Table 2에 있습니다. 앞으로의 계획은 5장에 적었습니다.']
  ]
  const text = clean(page(rows))
  assert.equal(text.length, 5)
  assert.match(text[2], /항목으로 이루어집니다\. /)
  assert.match(text[3], /조금씩 어긋나 .* 값이 크게 튀는 .* 강가에 이르면/)
  assert.match(text[4], /그림 3과 Table 2에/)
})

test('numbered rules: each its own, but "다." at a line start is no number', () => {
  const rows = [
    [271.8, 742.2, 51.1, 11, '제1장 총칙'],
    [90.7, 716.7, 401.5, 11, '제1조(목적) 이 규칙은 그 결과를 기록하는 방법을 정한다.'],
    [90.7, 698.7, 309.6, 11, '관찰은 아침과 저녁에 한 번씩 하고, 제2장에서 정한 도구를 쓴다.'],
    [90.7, 675.4, 412.9, 11, '제2조(적용 범위) 이 규칙은 그 결과를 기록하는 방법을 정한'],
    [90.7, 657.4, 327.2, 11, '다. 관찰은 아침과 저녁에 한 번씩 한다.']
  ]
  assert.deepEqual(clean(page(rows)), [
    '제1장 총칙',
    `${rows[1][4]} ${rows[2][4]}`,
    '제2조(적용 범위) 이 규칙은 그 결과를 기록하는 방법을 정한다. 관찰은 아침과 저녁에 한 번씩 한다.'
  ])
})

const body = (y, ...texts) => texts.map((text, i) => [102.7, y - i * 15.5, 390.8, 11, text])

test('titles, names, contents and headings stay apart; a sentence goes on over the page', () => {
  const first = page([
    [114.8, 739.2, 366.6, 20, 'Observing the Spacing of Waves over'],
    [140.1, 714.4, 316, 20, 'Shallow Water in Three Seasons'],
    [238.4, 685.2, 119.4, 11, 'A. Writer and B. Reader'],
    [245.8, 669.4, 104.6, 11, 'writer@example.org'],
    [102.7, 490.2, 390.8, 11, '1 Introduction. . . . . . . . . . . . . . . . . . . . . . 2'],
    [102.7, 474.4, 390.8, 11, '2 Related Observations . . . . . . . . . . . . . . . . . 3'],
    [102.7, 397.9, 85.3, 12, '1 Introduction'],
    ...body(89.7, 'Waves that travel over shallow water change their spacing before they'),
    ...body(73.9, 'change their height. The measurements in this section were taken at the'),
    [245.4, 820.2, 104.5, 6.7, 'Observing the Spacing of Waves'],
    [296.3, 16.2, 2.7, 6.7, '1']
  ])
  const second = page([
    ...body(761.7, 'same place every morning. A long and careful observation is worth more'),
    [102.7, 745.9, 253.1, 11, 'than many short ones.'],
    [245.4, 820.2, 104.5, 6.7, 'Observing the Spacing of Waves'],
    [295.6, 16.2, 4.1, 6.7, '2']
  ])
  const text = clean(first, second)
  assert.deepEqual(
    text.slice(0, 7),
    first.items.slice(0, 7).map(({ str }) => str)
  )
  assert.equal(
    text[7],
    'Waves that travel over shallow water change their spacing before they change their height. The measurements in this section were taken at the same place every morning. A long and careful observation is worth more than many short ones.'
  )
  assert.deepEqual(text.slice(8), ['Observing the Spacing of Waves', '2'])
  // A page that ends with a sentence keeps its number: nothing goes on over it.
  first.items[8].str = 'change their height.'
  assert.equal(clean(first, second).length, 13)
})

test('lists, tables and code keep their lines', () => {
  const code = new Set(['mono'])
  const rows = [
    ...body(700, 'Before the list there is a line as wide as the page, and one more line'),
    ...body(684.5, 'that is as wide, so that the edge of the text is known by these lines.'),
    [106, 660, 380, 11, '1. Waves that travel over shallow water change their spacing before'],
    [119, 644.5, 120, 11, 'they change their height'],
    [106, 629, 380, 11, '2. The measurements in this section were taken at the same place and'],
    [119, 613.5, 120, 11, 'in the morning'],
    [102.7, 590, 60, 11, '• short'],
    [102.7, 574.5, 60, 11, '• also short'],
    [102.7, 552, 50, 11, '첫 줄은'],
    [102.7, 536.5, 50, 11, '둘째 줄'],
    [102.7, 521, 50, 11, '셋째 줄'],
    [217.8, 495, 30, 11, 'Depth'],
    [300, 495, 40, 11, 'Spacing'],
    [217.8, 475, 30, 11, '1.0 m'],
    [300, 475, 26, 11, '7 cm'],
    [
      102.7,
      500,
      390.6,
      10,
      'const spacing = measure(waves, { from: morning, to: evening, n: 1 })',
      'mono'
    ],
    [
      102.7,
      486,
      391.1,
      10,
      'return spacing.map((value) => value * scale).filter((value) => value)',
      'mono'
    ]
  ]
  const copied = page(rows, { fixedFonts: code })
  // No line ends between two cells.
  for (const cell of ['Depth', '1.0 m']) copied.items.find(({ str }) => str === cell).hasEOL = false
  const text = clean(copied)
  assert.equal(text.length, 12)
  assert.equal(
    text[1],
    '1. Waves that travel over shallow water change their spacing before they change their height'
  )
  assert.deepEqual(text.slice(3, 10), [
    '• short',
    '• also short',
    '첫 줄은',
    '둘째 줄',
    '셋째 줄',
    'Depth Spacing',
    '1.0 m 7 cm'
  ])
})

test('indentation begins a paragraph, also under a full line', () => {
  const rows = [
    [73, 500, 290, 10, 'the first line of a paragraph, and the first line goes'],
    [63, 486, 300, 10, 'on here, and this one ends at the very edge of the page'],
    [73, 472, 290, 10, 'a second paragraph, which goes on in'],
    [63, 458, 100, 10, 'its last line']
  ]
  assert.equal(clean(page(rows)).length, 2)
})

test('a hyphen at a line end goes, unless the word is written with one', () => {
  const join = (a, b, more = 'some more words to fill the line') =>
    clean(lines(`${more} ${a}`, `${b} and the last line`))[0]
      .slice(more.length + 1)
      .split(' and the')[0]
  assert.equal(join('meas-', 'urements'), 'measurements')
  assert.equal(join('well-', 'known'), 'well-known')
  assert.equal(join('low-', 'er'), 'lower')
  assert.equal(join('real-', 'ity'), 'reality')
  assert.equal(join('high-', 'quality'), 'high-quality')
  assert.equal(join('sequence-', 'aligned'), 'sequence-aligned')
  assert.equal(join('state-of-', 'the-art'), 'state-of-the-art')
  assert.equal(join('COVID-', '19'), 'COVID-19')
  assert.equal(join('Jean-', 'Paul'), 'Jean-Paul')
  // The page itself knows better.
  assert.equal(join('co-', 'operate', 'they co-operate as before'), 'co-operate')
  assert.equal(join('high-', 'light', 'the highlight is shown'), 'highlight')
  assert.equal(join('https://example.org/a-', 'b/c'), 'https://example.org/a-b/c')
})

test('Chinese and Japanese lines join without a space, and letters are the usual ones', () => {
  assert.equal(
    cleanText([lines('値が⼤きく外れた⽇に', 'は、その理由も書き残')]),
    '値が大きく外れた日には、その理由も書き残'
  )
  assert.equal(cleanText([lines('the eﬀect is', 'known')]), 'the effect is known')
})

test('spaces and hidden hyphens at line ends come from the drawing, where it has them', () => {
  const texts = [
    '바람이 거의 없는 날은 표시',
    '했고 값이 크게 튀는 하루',
    '하루는 이유를 적었는데 다',
    '음과 같다'
  ]
  const copied = lines(...texts)
  copied.drawn = `${texts[0]}${texts[1]} ${texts[2]}${texts[3]}`
  assert.equal(
    cleanText([copied]),
    '바람이 거의 없는 날은 표시했고 값이 크게 튀는 하루 하루는 이유를 적었는데 다음과 같다'
  )
  const soft = lines('taken with the same meas', 'urements')
  soft.drawn = 'taken with the same meas\u00adurements'
  assert.equal(cleanText([soft]), 'taken with the same measurements')
})

test('text from right to left stays as it is', () => {
  const rows = [
    [200, 500, 100, 10, 'שלום לכל'],
    [150, 500, 45, 10, 'הקוראים'],
    [100, 486, 200, 10, 'בעולם']
  ]
  const copied = page(rows)
  copied.items[0].hasEOL = false
  assert.equal(cleanText([copied]), 'שלום לכלהקוראים\nבעולם')
})

test('only the selected part is copied, joined by all of the page', () => {
  const copied = lines('the first line goes on in', 'the second one, and that in', 'the third')
  copied.from = [0, 10]
  copied.to = [1, 10]
  assert.equal(cleanText([copied]), 'line goes on in the second')
  assert.equal(cleanText([]), '')
})

test('whether a space belongs between two lines of Korean', () => {
  const words = new Set(['물결', '간격표를', '넓은', '들판'])
  const text = readKorean(words, [])
  const space = (a, b) => koreanSpace(a, b, text)
  for (const [a, b] of [
    ['있습니다.', '관찰'],
    ['간격은', '다음과'],
    ['넓은', '들판'],
    ['할', '수'],
    ['그림 3과', 'Table']
  ])
    assert.equal(space(a, b), true, `${a}|${b}`)
  for (const [a, b] of [
    ['간격', '표를'],
    ['간', '격표는'],
    ['그렇기 때', '문이다.'],
    ['이유', '를'],
    ['강가', '에서'],
    ['합', '니다.'],
    ['PDF', '를'],
    ['3', '장에'],
    ['(제2', '장)']
  ])
    assert.equal(space(a, b), false, `${a}|${b}`)
  // A page whose lines never end inside a word.
  const whole = readKorean(new Set(), Array(9).fill(['시험', '환경의']))
  assert.equal(koreanSpace('시험', '환경의', whole), true)
})
