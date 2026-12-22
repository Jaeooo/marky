import type { Element, ElementContent, Root } from 'hast'

const CITATION = /\bpp?\.\s*\d+(?:\s*[,–-]\s*\d+)*/g
/** The first number keeps its "p."; the ones after it stand alone. */
const NUMBER = /(?:pp?\.\s*)?(\d+)/g

function linked(text: string): ElementContent[] {
  const out: ElementContent[] = []
  let end = 0
  const plain = (to: number): void => {
    if (to > end) out.push({ type: 'text', value: text.slice(end, to) })
  }
  for (const citation of text.matchAll(CITATION))
    for (const number of citation[0].matchAll(NUMBER)) {
      const start = citation.index + number.index
      plain(start)
      end = start + number[0].length
      out.push({
        type: 'element',
        tagName: 'a',
        properties: { href: `#page=${number[1]}` },
        children: [{ type: 'text', value: number[0] }]
      })
    }
  plain(text.length)
  return out
}

/** Turns page citations such as "p. 3" and "pp. 3–5" into #page=N links, except in code and links. */
export function rehypePageLinks() {
  return (tree: Root): void => {
    const walk = (parent: Root | Element): void => {
      parent.children = (parent.children as ElementContent[]).flatMap((child) => {
        if (child.type === 'text') return linked(child.value)
        if (child.type === 'element' && !['a', 'code', 'pre'].includes(child.tagName)) walk(child)
        return [child]
      })
    }
    walk(tree)
  }
}
