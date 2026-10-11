const assert = require('node:assert/strict')
const { join } = require('node:path')
const { test } = require('node:test')
const { MessageChannel } = require('node:worker_threads')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const loadTs = require('./helpers/load-ts.cjs')
const { rehypeCodeBlocks } = loadTs(join(__dirname, '../src/renderer/src/markdown/code-blocks.ts'))
const { codeLanguage, highlightCode } = loadTs(
  join(__dirname, '../src/renderer/src/markdown/highlight-code.ts'),
  {},
  { MessageChannel }
)
const { default: HighlightedCode, codeTokenElements } = loadTs(
  join(__dirname, '../src/renderer/src/components/HighlightedCode.tsx'),
  { './HighlightedCode.css': {} }
)

async function parse(source) {
  const [{ default: Markdown }, { default: raw }] = await Promise.all([
    import('react-markdown'),
    import('rehype-raw')
  ])
  const blocks = []
  const html = renderToStaticMarkup(
    React.createElement(Markdown, {
      children: source,
      rehypePlugins: [raw, rehypeCodeBlocks],
      components: {
        code({ node, children, ...props }) {
          const block = node.data?.markyCodeBlock
          if (block) {
            assert.equal(block.text, blocks.at(-1).text)
            return React.createElement(HighlightedCode, { ...props, ...block }, children)
          }
          return React.createElement('code', props, children)
        },
        pre({ node, children }) {
          if (node.data?.markyCodeBlock) blocks.push(node.data.markyCodeBlock)
          return React.createElement('pre', null, children)
        }
      }
    })
  )
  return { blocks, html }
}

test('highlighted fenced code preserves tabs, blank lines, Unicode and literal markup', async () => {
  const text = 'function greet() {\n\tconst label = "한글 <tag> & 😀"\n\n  return label\n}\n'
  const { blocks, html } = await parse('```ts\n' + text + '```')
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].text, text)
  assert.equal(blocks[0].language, 'ts')
  assert.match(html, /data-render-pending="true"/)
  const tokens = await highlightCode(blocks[0].text, blocks[0].language)
  assert.ok(tokens.flat().some((token) => token.htmlStyle?.['--shiki-dark'] === '#569CD6'))
  assert.doesNotMatch(blocks[0].text, /<span|```/)
})

test('inline code stays inline while four-space indentation forms a block', async () => {
  const { blocks, html } = await parse('Use `inline()` here.\n\n    first()\n      second()\n')
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].language, undefined)
  assert.equal(blocks[0].text, 'first()\n  second()\n')
  assert.match(html, /<p>Use <code>inline\(\)<\/code> here\.<\/p>/)
})

test('tilde fences and language names containing punctuation are recognized by the parser', async () => {
  const { blocks } = await parse('~~~c++\nint main() { return 0; }\n~~~')
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].language, 'c++')
  assert.equal(blocks[0].text, 'int main() { return 0; }\n')
})

test('unlabelled code remains plain text without guessing a language', async () => {
  const { blocks, html } = await parse('```\nfunction greet(name) { return name; }\n```')
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].language, undefined)
  assert.equal(blocks[0].text, 'function greet(name) { return name; }\n')
  assert.doesNotMatch(html, /data-render-pending|<span/)
  assert.equal(await highlightCode(blocks[0].text), null)
})

test('unknown languages retain their text and label without requiring a highlighter', async () => {
  const { blocks, html } = await parse('```custom-lang\n  value: \\literal\n```')
  assert.equal(blocks[0].language, 'custom-lang')
  assert.equal(blocks[0].text, '  value: \\literal\n')
  assert.doesNotMatch(html, /data-render-pending|<span/)
  assert.equal(await highlightCode(blocks[0].text, blocks[0].language), null)
})

test('Shiki uses VS Code Light+ and Dark+ colours and keeps source exactly selectable', async () => {
  const text = 'const value = "한글 <tag> & 😀";\r\n\t// comment\r\n\r\nvalue\r\n'
  const tokens = await highlightCode(text, 'typescript')
  const keyword = tokens.flat().find((token) => token.content === 'const')
  assert.equal(keyword.htmlStyle['--shiki-light'], '#0000FF')
  assert.equal(keyword.htmlStyle['--shiki-dark'], '#569CD6')
  const html = renderToStaticMarkup(
    React.createElement('code', null, codeTokenElements(text, tokens))
  )
  assert.equal(
    html.replace(/<span[^>]*>|<\/span>/g, ''),
    renderToStaticMarkup(React.createElement('code', null, text))
  )
  assert.doesNotMatch(html, /<tag>/)
})

test('language aliases and concurrent grammar requests highlight consistently', async () => {
  const text = 'function greet(name: string) { return name; }\n'
  const results = await Promise.all([
    highlightCode(text, 'ts'),
    highlightCode(text, 'ts'),
    highlightCode(text, 'TypeScript')
  ])
  assert.equal(JSON.stringify(results[0]), JSON.stringify(results[1]))
  assert.equal(JSON.stringify(results[0]), JSON.stringify(results[2]))
  assert.equal(codeLanguage('objectivec'), 'objective-c')
  assert.equal(codeLanguage('c++'), 'c++')
  assert.equal(codeLanguage('constructor'), null)
  assert.equal(codeLanguage('__proto__'), null)
})

test('highlighting yields between blocks and skips cancelled work without blocking later jobs', async () => {
  const messages = []
  const calls = []
  const highlighter = {
    loadLanguage: async () => {},
    codeToTokens(source) {
      calls.push(source)
      if (source === 'broken') throw new Error('tokenizer failure')
      return { tokens: [[{ content: source, offset: 0 }]] }
    }
  }
  const { highlightCode: queuedHighlight } = loadTs(
    join(__dirname, '../src/renderer/src/markdown/highlight-code.ts'),
    {
      'shiki/langs': { bundledLanguages: { ts: async () => ({}) } },
      'shiki/core': { createHighlighterCore: async () => highlighter },
      'shiki/engine/javascript': { createJavaScriptRegexEngine: () => ({}) },
      '@shikijs/themes/light-plus': {},
      '@shikijs/themes/dark-plus': {}
    },
    {
      MessageChannel: class {
        port1 = { onmessage: null, close() {} }
        port2 = { postMessage: () => messages.push(() => this.port1.onmessage()), close() {} }
      }
    }
  )
  const controller = new AbortController()
  const first = queuedHighlight('first', 'ts')
  const cancelled = queuedHighlight('cancelled', 'ts', controller.signal)
  const failed = queuedHighlight('broken', 'ts')
  const failure = assert.rejects(failed, /tokenizer failure/)
  const last = queuedHighlight('last', 'ts')
  controller.abort()
  const tick = () => new Promise((resolve) => setImmediate(resolve))
  await tick()
  assert.equal(messages.length, 1)
  assert.deepEqual(calls, [])
  messages.shift()()
  await first
  await tick()
  assert.deepEqual(calls, ['first'])
  assert.equal(await cancelled, null)
  assert.equal(messages.length, 1)
  messages.shift()()
  await failure
  await tick()
  assert.deepEqual(calls, ['first', 'broken'])
  assert.equal(messages.length, 1)
  messages.shift()()
  assert.equal((await last)[0][0].content, 'last')
  assert.deepEqual(calls, ['first', 'broken', 'last'])
})

test('long lines, unsupported and very large snippets preserve readable source', async () => {
  const text = 'x'.repeat(10_001) + '\n'
  const tokens = await highlightCode(text, 'javascript')
  assert.equal(
    tokens
      .flat()
      .map((token) => token.content)
      .join(''),
    text.trimEnd()
  )
  assert.equal(await highlightCode('x'.repeat(200_001), 'javascript'), null)
  for (const name of ['text', 'plaintext', 'mermaid', 'custom-language'])
    assert.equal(await highlightCode('literal <tag> & 😀\n', name), null)
})

test('raw no-highlight blocks opt out and inline code never starts highlighting', async () => {
  const { html } = await parse(
    '<pre><code class="lang-ts no-highlight"><strong>const</strong> x = 1;</code></pre>\n\n`const inline = 2`'
  )
  assert.doesNotMatch(html, /data-render-pending/)
  assert.doesNotMatch(html, /shiki-code/)
  assert.match(html, /<strong>const<\/strong>/)
  assert.match(html, /<p><code>const inline = 2<\/code><\/p>/)
})

test('Mermaid is identified separately and raw preformatted prose gets no code toolbar', async () => {
  const { blocks } = await parse('```mermaid\ngraph LR\n  A --> B\n```\n\n<pre>plain prose</pre>')
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].language, 'mermaid')
  assert.equal(blocks[0].text, 'graph LR\n  A --> B\n')
})
