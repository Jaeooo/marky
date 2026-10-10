import type { Element, ElementContent, Root } from 'hast'

export interface CodeBlockData {
  text: string
  language?: string
}

declare module 'hast' {
  interface ElementData {
    markyCodeBlock?: CodeBlockData
  }
}

function textContent(node: ElementContent): string {
  if (node.type === 'text') return node.value
  if (node.type === 'element') return node.children.map(textContent).join('')
  return ''
}

/** Capture parser text and the declared language before highlighting adds spans. */
export function rehypeCodeBlocks() {
  return (tree: Root): void => {
    const visit = (node: Root | Element): void => {
      if (node.type === 'element' && node.tagName === 'pre') {
        const code = node.children.find(
          (child): child is Element => child.type === 'element' && child.tagName === 'code'
        )
        if (code) {
          const classes = code.properties.className
          const language = (Array.isArray(classes) ? classes : []).find(
            (name) =>
              typeof name === 'string' && (name.startsWith('language-') || name.startsWith('lang-'))
          )
          node.data = {
            ...node.data,
            markyCodeBlock: {
              text: code.children.map(textContent).join(''),
              language:
                typeof language === 'string' ? language.slice(language.indexOf('-') + 1) : undefined
            } satisfies CodeBlockData
          }
          code.data = { ...code.data, markyCodeBlock: node.data.markyCodeBlock }
        }
      }
      for (const child of node.children) {
        if (child.type === 'element') visit(child)
      }
    }
    visit(tree)
  }
}
