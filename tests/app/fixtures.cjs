// Small files made for the checks of the running app.
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg=='

/** A PDF of plain pages that say "alpha" and their number. */
function pdf(pages, pad = 0) {
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'
  ]
  const kids = []
  for (let page = 1; page <= pages; page++) {
    const text = `BT /F 32 Tf 72 700 Td (alpha ${page}) Tj ET\n%${'x'.repeat(pad)}\n`
    objects.push(`<</Length ${text.length}>>stream\n${text}endstream`)
    kids.push(`${objects.length + 1} 0 R`)
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${objects.length} 0 R` +
        '/Resources<</Font<</F 3 0 R>>>>>>'
    )
  }
  objects[1] = `<</Type/Pages/Count ${pages}/Kids[${kids.join(' ')}]>>`
  let file = '%PDF-1.4\n'
  const places = objects.map((body, index) => {
    const at = file.length
    file += `${index + 1} 0 obj${body}endobj\n`
    return at
  })
  const xref = file.length
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const at of places) file += `${String(at).padStart(10, '0')} 00000 n \n`
  file += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(file, 'latin1')
}

/** Writes the files into `root` and returns their paths. */
function write(root) {
  const folder = join(root, '한글 폴더 #1')
  mkdirSync(join(folder, 'img'), { recursive: true })
  const put = (name, data) => {
    writeFileSync(join(folder, name), data)
    return join(folder, name)
  }
  put('img/그림 하나.png', Buffer.from(PNG, 'base64'))
  return {
    folder,
    markdown: put(
      '첫 문서.md',
      '# 첫 제목\n\n본문 alpha\n\n![그림](img/그림%20하나.png)\n\n[다음 문서](둘째.md#%EB%81%9D)\n\n' +
        '[없는 문서](없음.md)\n\n[밖](https://example.com/x)\n\n' +
        Array.from({ length: 80 }, (_, i) => `문단 ${i}\n\n`).join('') +
        '## 마지막 제목\n\n끝 문단\n'
    ),
    second: put(
      '둘째.md',
      `# 둘째\n\n${'줄\n\n'.repeat(90)}## 끝\n\n여기까지\n\n${'줄\n\n'.repeat(60)}`
    ),
    cp949: put('옛글.txt', Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x0a])),
    code: put('code.py', 'x = 1\nprint(x)\n'),
    pdf: put('논문.pdf', pdf(3)),
    bigPdf: put('큰 파일.pdf', pdf(3, 20 << 20)),
    picture: put('사진.png', Buffer.from(PNG, 'base64')),
    missing: join(folder, '사라짐.md')
  }
}

module.exports = { write, pdf }
