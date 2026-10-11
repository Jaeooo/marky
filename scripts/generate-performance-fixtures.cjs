const { mkdirSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')

const directory = resolve(process.argv[2] || '/tmp/marky-performance')
mkdirSync(directory, { recursive: true })

const paragraph =
  'A reading space should stay responsive as a document grows. Search crosses **inline formatting** and includes Korean 한글 검색, punctuation [a+b], and Unicode 😀. Scroll through this section, change the zoom, and save the file to check that the current position is preserved. '

function write(name, source, sections) {
  const path = join(directory, name)
  writeFileSync(path, source)
  console.log(JSON.stringify({ path, bytes: Buffer.byteLength(source), sections }))
}

write(
  'large-prose.md',
  '# Large prose document\n\n' +
    Array.from(
      { length: 1200 },
      (_, i) => `## Section ${i + 1}\n\n${paragraph.repeat(3)}\n\nUnique marker prose-${i + 1}.\n\n`
    ).join(''),
  1200
)

write(
  'large-mixed.md',
  '# Large mixed document\n\n' +
    Array.from(
      { length: 250 },
      (_, i) =>
        `## Section ${i + 1}\n\n${paragraph}\n\n` +
        'Inline math $P(A) = \\frac{1}{3}$ and a display equation:\n\n' +
        '$$\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}$$\n\n' +
        '| Name | Value |\n| --- | --- |\n| Alpha | 1 |\n| Beta | 2 |\n\n' +
        '```typescript\n' +
        Array.from(
          { length: 12 },
          (_, line) =>
            `const item${line} = { section: ${i + 1}, label: "searchable code", enabled: true };`
        ).join('\n') +
        '\n```\n\n' +
        `Unique marker mixed-${i + 1}.\n\n`
    ).join(''),
  250
)
