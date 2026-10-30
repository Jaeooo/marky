const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const vm = require('node:vm')
const { before, after, test } = require('node:test')
const { buildResources } = require('../scripts/build-quick-look.cjs')

const project = resolve(__dirname, '..')
const work = mkdtempSync(join(tmpdir(), 'marky-quick-look-tests-'))
let render

before(async () => {
  await buildResources(project, work)
  // This context deliberately has no DOM, Node, URL, fetch or TextEncoder.
  const context = vm.createContext({})
  vm.runInContext(readFileSync(join(work, 'render.js'), 'utf8'), context)
  render = context.MarkyPreview.renderMarkdown
})
after(() => rmSync(work, { recursive: true, force: true }))

test('Quick Look renders GFM headings, lists, tables, tasks and literal code without a browser', () => {
  const html = render(
    '# 안녕하세요 😀\n\n- [x] checked\n- item\n\n| Name | Value |\n| --- | --- |\n| 한글 | **bold** |\n\n```js\nconst s = "<script> & 한글"\n```'
  )
  assert.match(html, /<h1>안녕하세요 😀<\/h1>/)
  assert.match(html, /<table>/)
  assert.match(html, /<strong>bold<\/strong>/)
  assert.match(html, /type="checkbox"[^>]*checked/)
  assert.match(html, /(?:&lt;|&#x3C;)script(?:&gt;|&#x3E;|>) (?:&amp;|&#x26;) 한글/)
  assert.match(html, /language-js/)
})

test('Quick Look drops author HTML, unsafe links and every external/local image request', () => {
  const html = render(
    '<script>alert(1)</script>\n\n<iframe src="https://example.com"></iframe>\n\n[bad](javascript:alert%281%29) [local](file:///etc/passwd) [web](https://example.com)\n\n![그림](../secret.png) ![remote](https://example.com/tracker.png)'
  )
  assert.doesNotMatch(html, /<script|<iframe|javascript:|file:|<img|tracker\.png|secret\.png/)
  assert.match(html, /href="https:\/\/example.com"/)
  assert.match(html, /\[그림\]/)
})

test('Quick Look keeps escapes, entities and code whitespace, including in an empty document', () => {
  assert.equal(render(''), '<article class="prose dark:prose-invert"></article>')
  const html = render('&copy; &amp;\n\n```text\n\tline 1\n\n  한글 😀\n```')
  assert.match(html, /© (?:&amp;|&#x26;)/)
  assert.match(html, /\tline 1\n\n  한글 😀\n/)
  const css = readFileSync(join(work, 'preview.css'), 'utf8')
  assert.match(css, /prefers-color-scheme: dark/)
  assert.match(css, /--document-line-height-standard/)
  assert.match(css, /\.prose/)
})

test(
  'native JavaScriptCore produces a self-contained page and bounds file reads',
  { skip: process.platform !== 'darwin' },
  () => {
    const executable = join(work, 'preview-test')
    execFileSync(
      'xcrun',
      [
        'swiftc',
        '-parse-as-library',
        '-framework',
        'JavaScriptCore',
        join(project, 'native/quick-look/MarkdownRenderer.swift'),
        join(project, 'tests/helpers/quick-look-main.swift'),
        '-o',
        executable
      ],
      { timeout: 120_000 }
    )
    const input = join(work, '한글 preview.md')
    const output = join(work, 'preview.html')
    writeFileSync(input, '# Native 한글 😀\n\n**bold** and `code`\n')
    execFileSync(executable, [work, input, output])
    const html = readFileSync(output, 'utf8')
    assert.match(html, /<h1>Native 한글 😀<\/h1>/)
    assert.match(html, /Content-Security-Policy/)
    assert.match(html, /default-src 'none'/)
    assert.doesNotMatch(html, /<script|<link/)
    writeFileSync(
      input,
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('# UTF16 한글', 'utf16le')])
    )
    execFileSync(executable, [work, input, output])
    assert.match(readFileSync(output, 'utf8'), /<h1>UTF16 한글<\/h1>/)
    writeFileSync(input, Buffer.alloc(1_048_577, 97))
    let failed = spawnSync(executable, [work, input, output], { encoding: 'utf8' })
    assert.equal(failed.status, 1)
    assert.match(failed.stderr, /too large/)
    writeFileSync(input, Buffer.from([0, 1, 255, 254]))
    failed = spawnSync(executable, [work, input, output], { encoding: 'utf8' })
    assert.equal(failed.status, 1)
    assert.match(failed.stderr, /not UTF-8 or UTF-16/)
  }
)

test(
  'native preview reuses its runtime, observes file edits and access, and isolates concurrent requests',
  {
    skip: process.platform !== 'darwin'
  },
  () => {
    const state = join(work, 'state')
    mkdirSync(join(state, 'resources'), { recursive: true })
    for (const name of ['render.js', 'preview.css']) {
      writeFileSync(join(state, 'resources', name), readFileSync(join(work, name)))
    }
    const executable = join(work, 'state-test')
    execFileSync(
      'xcrun',
      [
        'swiftc',
        '-parse-as-library',
        '-framework',
        'JavaScriptCore',
        join(project, 'native/quick-look/MarkdownRenderer.swift'),
        join(project, 'tests/helpers/quick-look-state.swift'),
        '-o',
        executable
      ],
      { timeout: 120_000 }
    )
    const result = execFileSync(executable, [state], { encoding: 'utf8', timeout: 120_000 })
    assert.match(result, /concurrent requests and failure recovery passed/)
  }
)
