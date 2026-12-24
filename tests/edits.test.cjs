const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { splitEdits, applyEdit, undoEdit, wordDiff } = loadTs(resolve('src/shared/edits.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))
const block = (before, after) =>
  `<muni-edit>\n<old>\n${before}\n</old>\n<new>\n${after}\n</new>\n</muni-edit>`

test('an answer is split into text and edits; an unfinished edit is not one', () => {
  assert.deepEqual(plain(splitEdits(`고쳤어요.\n\n${block('가\n나', '다')}\n\n끝`)), {
    parts: ['고쳤어요.\n\n', { old: '가\n나', new: '다' }, '\n\n끝'],
    writing: false,
    broken: false
  })
  assert.deepEqual(plain(splitEdits(block('지움', ''))).parts, [{ old: '지움', new: '' }])
  assert.deepEqual(plain(splitEdits('글 <muni-edit>\n<old>\n가\n</old>')), {
    parts: ['글 '],
    writing: true,
    broken: false
  })
  assert.deepEqual(plain(splitEdits('글 <muni-e')).parts, ['글 '])
  assert.deepEqual(plain(splitEdits('a < b')).parts, ['a < b'])
})

test('an edit without its first tag still counts, and a broken one is left out', () => {
  const lost = block('가', '나').replace('<old>\n', '')
  assert.deepEqual(plain(splitEdits(lost)).parts, [{ old: '가', new: '나' }])
  const split = plain(splitEdits(`앞 <muni-edit>\n가\n</muni-edit> 뒤\n${block('다', '라')}`))
  assert.deepEqual(split, {
    parts: ['앞  뒤\n', { old: '다', new: '라' }],
    writing: false,
    broken: true
  })
})

test('an edit keeps line endings, the byte order mark and dollar signs, and can be undone', () => {
  const text = '\uFEFF# 제목\r\n가격은 $5 (추정)\r\n둘째 줄\r\n끝\r\n'
  const done = applyEdit(text, { old: '가격은 $5 (추정)\n둘째 줄', new: '$$x$$\n$& 줄\n셋' })
  assert.equal(done.text, '\uFEFF# 제목\r\n$$x$$\r\n$& 줄\r\n셋\r\n끝\r\n')
  assert.equal(undoEdit(done.text, done.undo).text, text)
  // Elsewhere the file may have changed since; at the place itself it may not.
  assert.equal(undoEdit(`${done.text}더`, done.undo).text, `${text}더`)
  assert.equal(undoEdit(done.text.replace('셋', '넷'), done.undo), 'changed')
})

test('an edit whose place is missing or unclear changes nothing', () => {
  assert.equal(applyEdit('가 나 가', { old: '가', new: '다' }), 'repeated')
  assert.equal(applyEdit('가 나', { old: '다', new: '라' }), 'missing')
  assert.equal(applyEdit('가 나', { old: '', new: '라' }), 'missing')
  assert.equal(applyEdit('', { old: '', new: '라' }).text, '라')
  // A deletion is found again by the text around it.
  const cut = applyEdit('하나 둘 셋', { old: ' 둘', new: '' })
  assert.equal(undoEdit(cut.text, cut.undo).text, '하나 둘 셋')
})

test('a change is shown word by word', () => {
  assert.deepEqual(plain(wordDiff('빠른 갈색 여우', '빠른 붉은 여우')), [
    { kind: 'same', text: '빠른 ' },
    { kind: 'old', text: '갈색' },
    { kind: 'new', text: '붉은' },
    { kind: 'same', text: ' 여우' }
  ])
  assert.deepEqual(plain(wordDiff('', '새 글')), [{ kind: 'new', text: '새 글' }])
})

test('a file is changed and restored byte for byte, and never when it is not UTF-8', async () => {
  const { mkdtempSync, readFileSync, writeFileSync, rmSync } = require('node:fs')
  const dir = mkdtempSync(resolve(require('node:os').tmpdir(), 'muni-edit-'))
  const { changeDocument, isEditable } = loadTs(
    resolve('src/main/document-edit.ts'),
    {},
    {
      TextDecoder,
      TypeError
    }
  )
  try {
    const path = resolve(dir, '노트.md')
    const original = Buffer.from('\uFEFF# 가\r\n나\r\n다\r\n')
    writeFileSync(path, original)
    const one = { old: '나', new: '너', applied: false }
    const two = { old: '다', new: '더', applied: false }
    // Two clicks at once both count.
    await Promise.all([changeDocument(path, [one], true), changeDocument(path, [two], true)])
    assert.equal(readFileSync(path, 'utf8'), '\uFEFF# 가\r\n너\r\n더\r\n')
    await changeDocument(path, [one, two], false)
    assert.deepEqual(readFileSync(path), original)
    assert.equal(one.applied, false)

    const korean = Buffer.from([0xb0, 0xa1, 0x0a, 0x61]) // EUC-KR
    writeFileSync(path, korean)
    const edit = { old: 'a', new: 'b', applied: false }
    await changeDocument(path, [edit], true)
    assert.equal(edit.problem, 'encoding')
    assert.deepEqual(readFileSync(path), korean)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  assert.deepEqual(
    ['a.md', 'a.TXT', 'a.py', 'a.ipynb', 'a.html', 'a.pdf', 'a.docx', 'md'].map(isEditable),
    [true, true, true, false, false, false, false, false]
  )
})

test('only an explicit yes lets answers change the document without asking', () => {
  const { parseAgentRequest } = loadTs(resolve('src/shared/agent.ts'))
  const request = { id: 'a', model: 'codex:', question: '고쳐줘' }
  assert.equal(parseAgentRequest(request).allowEdits, false)
  assert.equal(parseAgentRequest({ ...request, allowEdits: 'ask' }).allowEdits, false)
  assert.equal(parseAgentRequest({ ...request, allowEdits: true }).allowEdits, true)
})
