import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import { toHtml } from 'hast-util-to-html'
import type { Element, ElementContent, Root, RootContent } from 'hast'

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkRehype)

/** Quick Look can preview a file before the user decides to open or trust it. */
function preparePreview(node: Root | RootContent): void {
  if (node.type !== 'root' && node.type !== 'element') return
  if (node.type === 'element') {
    if (node.tagName === 'a') {
      const href = String(node.properties.href ?? '')
      if (!/^(https?:\/\/|mailto:|#)/i.test(href)) delete node.properties.href
    }
    if (node.tagName === 'img') {
      const alt = String(node.properties.alt || 'Image')
      // No network or access to neighboring files is needed for a text preview.
      node.tagName = 'span'
      node.properties = { className: ['preview-image'] }
      node.children = [{ type: 'text', value: `[${alt}]` }]
    }
  }
  for (const child of node.children) preparePreview(child)
}

export function renderMarkdown(source: string): string {
  const tree = parser.runSync(parser.parse(source)) as Root
  preparePreview(tree)
  const article: Element = {
    type: 'element',
    tagName: 'article',
    properties: { className: ['prose', 'dark:prose-invert'] },
    children: tree.children.filter((child): child is ElementContent => child.type !== 'doctype')
  }
  return toHtml(article)
}
