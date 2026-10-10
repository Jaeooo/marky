const assert = require('node:assert/strict')
const { join } = require('node:path')
const { test } = require('node:test')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const loadTs = require('./helpers/load-ts.cjs')
const { rehypeMediaImages } = loadTs(
  join(__dirname, '../src/renderer/src/markdown/media-images.ts')
)
const { fitMediaScale, diagramPreview } = loadTs(
  join(__dirname, '../src/renderer/src/media/media-preview.ts'),
  {},
  {
    XMLSerializer: class {
      serializeToString(copy) {
        return copy.markup
      }
    }
  }
)

async function previewTargets(source) {
  const [{ default: Markdown }, { default: raw }] = await Promise.all([
    import('react-markdown'),
    import('rehype-raw')
  ])
  const targets = []
  const html = renderToStaticMarkup(
    React.createElement(Markdown, {
      children: source,
      rehypePlugins: [raw, rehypeMediaImages],
      components: {
        img({ node, ...props }) {
          if (node.data?.markyPreviewImage) targets.push(props.alt)
          return React.createElement('img', props)
        }
      }
    })
  )
  return { targets, html }
}

test('Markdown and author HTML images are eligible without changing their content', async () => {
  const { targets, html } = await previewTargets(
    '![한글 도표](./figure.png "Figure")\n\n<picture><img src="other.png" alt="Second" /></picture>'
  )
  assert.deepEqual(targets, ['한글 도표', 'Second'])
  assert.match(html, /src="\.\/figure.png" alt="한글 도표" title="Figure"/)
})

test('linked images and images inside author controls retain their existing interaction', async () => {
  const { targets, html } = await previewTargets(
    '[![Link](link.png)](https://example.com)\n\n<button><img src="control.png" alt="Control" /></button>\n\n<details><summary><img src="summary.png" alt="Summary" /></summary></details>'
  )
  assert.deepEqual(targets, [])
  assert.match(html, /<a href="https:\/\/example.com"><img/)
})

test('code containing image syntax stays code and inline math SVGs do not become targets', async () => {
  const { targets } = await previewTargets(
    '`![Code](code.png)`\n\n```html\n<img src="code.png" />\n```\n\n<svg><path d="M0 0" /></svg>'
  )
  assert.deepEqual(targets, [])
})

test('wide and tall images fit both bounds without stretching or enlarging small bitmaps', () => {
  assert.equal(fitMediaScale({ width: 2000, height: 1000 }, 800, 600), 0.4)
  assert.equal(fitMediaScale({ width: 1000, height: 2000 }, 800, 600), 0.3)
  assert.equal(fitMediaScale({ width: 100, height: 80 }, 800, 600), 1)
})

test('vector diagrams fill the available area and unavailable layout dimensions stay valid', () => {
  assert.equal(fitMediaScale({ width: 100, height: 80, diagram: true }, 800, 600), 7.5)
  assert.equal(fitMediaScale({ width: 100, height: 80 }, 0, 600), 1)
  assert.equal(fitMediaScale({ width: 0, height: 0 }, 800, 600), 1)
})

test('diagram snapshots preserve markup and Unicode without modifying the document SVG', () => {
  const changes = []
  const markup =
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject>한글 &amp; text</foreignObject></svg>'
  const svg = {
    viewBox: { baseVal: { width: 900, height: 300 } },
    cloneNode: () => ({
      markup,
      setAttribute: (key, value) => changes.push([key, value]),
      style: { removeProperty() {} }
    })
  }
  const result = diagramPreview(svg, 'Diagram')
  assert.equal(result.width, 900)
  assert.equal(result.height, 300)
  assert.equal(result.diagram, true)
  assert.equal(decodeURIComponent(result.src.split(',')[1]), markup)
  assert.ok(changes.some(([key, value]) => key === 'width' && value === '900'))
  assert.equal(svg.viewBox.baseVal.width, 900)
})
