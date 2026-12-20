const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { rehypeStripActiveHtml } = loadTs(resolve('src/renderer/src/markdown/strip-active-html.ts'))

const el = (tagName, properties = {}, children = []) => ({
  type: 'element',
  tagName,
  properties,
  children
})

test('raw HTML in Markdown loses active elements and event handlers, keeps the rest', () => {
  const tree = {
    type: 'root',
    children: [
      el('iframe', { srcDoc: '<script>parent.marky</script>' }),
      el('div', { className: ['note'], onClick: 'steal()', onerror: 'x' }, [
        el('SCRIPT'),
        el('img', { src: 'a.png', onError: 'steal()' }),
        el('object', { data: 'x.swf' }),
        el('a', { xLinkHref: ' JavaScript:steal()', title: 'kept' }),
        { type: 'text', value: 'kept' }
      ])
    ]
  }
  rehypeStripActiveHtml()(tree)
  assert.equal(tree.children.length, 1)
  const div = tree.children[0]
  assert.deepEqual(Object.keys(div.properties), ['className'])
  assert.deepEqual(
    div.children.map((c) => c.tagName ?? c.value),
    ['img', 'a', 'kept']
  )
  assert.deepEqual(Object.keys(div.children[1].properties), ['title'])
  assert.deepEqual(Object.keys(div.children[0].properties), ['src'])
})
