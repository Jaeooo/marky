import type { Element, Root } from 'hast'

/** A chevron in every heading, beside the link around its text; it shows where there is a section. */
export function rehypeFoldButtons({ label }: { label: string }): (tree: Root) => void {
  const visit = (node: Root | Element): void => {
    for (const child of node.children) if (child.type === 'element') visit(child)
    if (node.type !== 'element' || !/^h[1-6]$/.test(node.tagName)) return
    node.children.unshift({
      type: 'element',
      tagName: 'button',
      properties: {
        type: 'button',
        className: ['fold-toggle'],
        ariaLabel: label,
        ariaExpanded: 'true',
        dataDocumentUi: 'true'
      },
      children: []
    })
  }
  return visit
}
