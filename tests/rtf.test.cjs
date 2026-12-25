const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { rtfHtml } = loadTs(resolve('src/main/rtf.ts'))

const page = (body, page = 949) =>
  rtfHtml(
    Buffer.from(
      `{\\rtf1\\ansi\\ansicpg${page}\\deff0{\\fonttbl{\\f0\\fcharset129 Batang;}{\\f1\\fcharset2 Symbol;}{\\f2 It's;}{\\f3\\fcharset128 Mincho;}}{\\colortbl ;\\red255\\green0\\blue0;}{\\stylesheet{\\s1\\b heading 1;}}{\\info{\\title no}}${body}}`,
      'latin1'
    )
  )
const words = (html) => html.replace(/<[^>]+>/g, '')

test('RTF text is read in the code page of its font', () => {
  // The second byte of the first letter is an ASCII one.
  assert.equal(words(page("{\\f3\\'83A}\\'b9\\'e6\\par")), 'ア방\n')
  assert.equal(words(page('\\uc1\\u47932?\\u44208?\\uc0\\u-10240\\par')), '물결\ud800\n')
  assert.equal(words(page("{\\f2 \\'93a\\'94 \\'96}\\par", 1252)), '“a” –\n')
  assert.equal(words(page("{\\f1\\'b7}\\tab a\\{b\\}\\par")), '•\ta{b}\n')
})

test('RTF styles, links and headings', () => {
  const html = page(
    '\\pard\\qc\\s1\\b A\\par\\pard\\b0{\\listtext\\pard\\li0 1.}\\cf1 b\\plain  c<\\par' +
      '{\\field{\\*\\fldinst HYPERLINK "https://a.b/?c&d"}{\\fldrslt link}}' +
      '{\\field{\\*\\fldinst HYPERLINK "javascript:x"}{\\fldrslt no}}{\\*\\unknown skipped}'
  )
  assert.match(
    html,
    /<h1 style="text-align:center"><span [^>]*font-weight:bold[^>]*>A<\/span><\/h1>/
  )
  assert.match(html, /color:rgb\(255,0,0\)[^>]*>b</)
  assert.match(html, /<a href="https:\/\/a\.b\/\?c&amp;d">link<\/a>/)
  assert.doesNotMatch(html, /javascript|skipped|title/)
  assert.equal(words(html), 'A\n1.b c&lt;\nlinkno\n')
})

test('RTF tables join cells, and pictures and notes stay in place', () => {
  const html = page(
    'before\\par\\trowd\\clvmgf\\clbrdrt\\brdrs\\cellx1000\\clmgf\\cellx2000\\clmrg\\cellx3000\\intbl a\\cell b\\cell\\cell\\row' +
      '\\trowd\\clvmrg\\cellx1000\\cellx2000\\cellx3000\\intbl\\cell c\\cell d\\cell\\row\\pard ' +
      'x{\\footnote note}{\\pict\\pngblip\\picwgoal200\\pichgoal100 8950}y\\par'
  )
  assert.match(html, /^<p>.*before.*<\/p>\n<table>/)
  assert.match(
    html,
    /<td class="line" rowspan="2">[\s\S]*?a[\s\S]*?<\/td><td colspan="2">[\s\S]*?b/
  )
  assert.match(html, /<img alt="" src="data:image\/png;base64,iVA=" style="width:10pt;height:5pt">/)
  assert.equal(words(html), 'before\na\nb\nc\nd\nx1y\n1note\n')
})
