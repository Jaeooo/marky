import type { Element, Root } from 'hast'

declare module 'hast' {
  interface ElementData {
    markyPreviewImage?: boolean
  }
}

/** Keep linked images and author controls in charge of their own interaction. */
export function rehypeMediaImages(): (tree: Root) => void {
  return (tree) => {
    const visit = (node: Root | Element, interactive: boolean): void => {
      if (node.type === 'element') {
        interactive ||= ['a', 'button', 'summary'].includes(node.tagName)
        if (node.tagName === 'img' && !interactive) {
          node.data = { ...node.data, markyPreviewImage: true }
        }
      }
      for (const child of node.children) {
        if (child.type === 'element') visit(child, interactive)
      }
    }
    visit(tree, false)
  }
}
