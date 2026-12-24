import type { Element, Root } from 'hast'

/** What a change can be shown beside. */
const BLOCKS =
  /^(p|h[1-6]|ul|ol|li|dl|dt|dd|blockquote|pre|table|tr|hr|img|div|details|summary|figure)$/

/** Writes on each block which lines of the source it came from: "3-5", counted from 1. */
export function rehypeSourceLines() {
  return (tree: Root): void => {
    const visit = (node: Root | Element): void => {
      if (node.type === 'element' && node.position && BLOCKS.test(node.tagName))
        node.properties.dataSourceLines = `${node.position.start.line}-${node.position.end.line}`
      for (const child of node.children) if (child.type === 'element') visit(child)
    }
    visit(tree)
    // A formula was drawn anew and has lost its place: it has the lines between its neighbors.
    const blocks = tree.children.filter((node): node is Element => node.type === 'element')
    blocks.forEach((node, i) => {
      const start = blocks[i - 1]?.position?.end.line ?? 0
      const end = blocks[i + 1]?.position?.start.line
      if (!node.position && end) node.properties.dataSourceLines = `${start + 1}-${end - 1}`
    })
  }
}
