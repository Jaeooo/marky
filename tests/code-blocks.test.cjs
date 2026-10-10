const assert = require('node:assert/strict')
const { join } = require('node:path')
const { test } = require('node:test')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const loadTs = require('./helpers/load-ts.cjs')
const { rehypeCodeBlocks } = loadTs(join(__dirname, '../src/renderer/src/markdown/code-blocks.ts'))

async function parse(source) {
  const [{ default: Markdown }, { default: highlight }, { default: raw }] = await Promise.all([
    import('react-markdown'),
    import('rehype-highlight'),
    import('rehype-raw')
  ])
  const blocks = []
  const html = renderToStaticMarkup(
    React.createElement(Markdown, {
      children: source,
      rehypePlugins: [raw, rehypeCodeBlocks, [highlight, { detect: true, ignoreMissing: true }]],
      components: {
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
  assert.match(html, /hljs-keyword/)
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

test('auto highlighting does not invent a declared language for the toolbar', async () => {
  const { blocks } = await parse('```\nfunction greet(name) { return name; }\n```')
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].language, undefined)
  assert.equal(blocks[0].text, 'function greet(name) { return name; }\n')
})

test('unknown languages retain their text and label without requiring a highlighter', async () => {
  const { blocks } = await parse('```custom-lang\n  value: \\literal\n```')
  assert.equal(blocks[0].language, 'custom-lang')
  assert.equal(blocks[0].text, '  value: \\literal\n')
})

test('Mermaid is identified separately and raw preformatted prose gets no code toolbar', async () => {
  const { blocks } = await parse('```mermaid\ngraph LR\n  A --> B\n```\n\n<pre>plain prose</pre>')
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].language, 'mermaid')
  assert.equal(blocks[0].text, 'graph LR\n  A --> B\n')
})
