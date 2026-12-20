import type { Element, Root, RootContent } from 'hast'

/**
 * Elements in a document's raw HTML that could run code or load a page with the app's
 * origin (an iframe's srcdoc inherits it, and with it the app's API).
 */
const ACTIVE = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'portal',
  'base',
  'meta',
  'link',
  'form'
])

/**
 * Drop active elements and inline event handlers from author HTML (rehype-raw keeps
 * them), so opening a Markdown file never runs its code. Styling HTML stays.
 */
export function rehypeStripActiveHtml(): (tree: Root) => void {
  const clean = (node: Root | Element): void => {
    node.children = node.children.filter(
      (child: RootContent) => child.type !== 'element' || !ACTIVE.has(child.tagName.toLowerCase())
    )
    for (const child of node.children) {
      if (child.type !== 'element') continue
      for (const key of Object.keys(child.properties)) {
        const value = child.properties[key]
        if (
          /^on/i.test(key) ||
          key.toLowerCase() === 'srcdoc' ||
          // Any attribute, not only href: SVG links and form actions carry URLs too.
          (typeof value === 'string' && /^\s*(javascript|vbscript):/i.test(value))
        )
          delete child.properties[key]
      }
      clean(child)
    }
  }
  return clean
}
