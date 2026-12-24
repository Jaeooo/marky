const assert = require('node:assert/strict')
const { readdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')

const ROOT = 'src/renderer/src'
// Document text, which scales with the document, and the home screen's small copies of it.
const DOCUMENT =
  /FileCover\.css$|MarkdownView\.(?:tsx|css)$|ReadingPreview\.tsx$|table\.css$|fonts\.css$|print\.css$|globals\.css$/

test('UI text takes its size from the type scale in tailwind.config.js', () => {
  const stray = readdirSync(ROOT, { recursive: true })
    .filter((file) => /\.(tsx|css)$/.test(file) && !DOCUMENT.test(file))
    .flatMap((file) =>
      [
        ...readFileSync(join(ROOT, file), 'utf8').matchAll(
          /\btext-(?:xs|sm|base|lg|\d?xl|\[[\d.]+\w+\])(?![\w-])|font-size:[^;]+/g
        )
      ].map(([size]) => `${file}: ${size}`)
    )
  // Only the file type badge, which is an icon made of letters.
  assert.deepEqual(stray, [`${join('styles', 'ui.css')}: text-[10px]`])
})
