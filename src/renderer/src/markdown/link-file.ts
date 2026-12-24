import type { Element, Root, RootContent } from 'hast'
import { headingLevel, sectionEnd } from './link-target'

/** Attributes that load something. Links keep their address, and images of the disk theirs. */
const LOADING = new Set([
  'src',
  'srcset',
  'href',
  'xlinkhref',
  'poster',
  'data',
  'background',
  'ping'
])
const DROPPED = new Set(['style', 'video', 'audio'])

const textLength = (node: RootContent): number =>
  node.type === 'text'
    ? node.value.length
    : node.type === 'element'
      ? node.children.reduce((sum, child) => sum + textLength(child), 0)
      : 0

const levelOf = (node: RootContent): number =>
  node.type === 'element' ? headingLevel(node.tagName, 'dataFootnotes' in node.properties) : 0

/** The blocks around the one with this id, and its place among them. */
function find(parent: Root | Element, id: string): [RootContent[], number] | null {
  for (const [i, child] of parent.children.entries()) {
    if (child.type !== 'element') continue
    if (child.properties.id === id) return [parent.children, i]
    const inside = find(child, id)
    // A heading starts its section; anything else shows with the whole block it is in.
    if (inside) return levelOf(inside[0][inside[1]]) ? inside : [parent.children, i]
  }
  return null
}

/** An image beside the file or inside it: not from the web, nor from another computer. */
function isLocal(src: unknown, base: string): boolean {
  try {
    const url = new URL(String(src), base)
    return url.protocol === 'data:' || (url.protocol === 'file:' && url.host === new URL(base).host)
  } catch {
    return false
  }
}

/**
 * Prepares another file for a link's card: leaves the section with this id, or the beginning,
 * and takes out ids and whatever would load something from the network. Nobody has opened
 * this file; resting the mouse on a link must not tell anyone. Runs as the last plugin.
 */
export function rehypeLinkFile(id: string, base: string) {
  return () =>
    (tree: Root): void => {
      const found = id ? find(tree, id) : null
      const [blocks, start] = found ?? [tree.children, 0]
      if (blocks.length)
        tree.children = blocks.slice(
          start,
          sectionEnd(blocks, start, found ? levelOf : () => 0, textLength)
        )
      const clean = (node: Root | Element): void => {
        node.children = node.children.filter(
          (child: RootContent) =>
            child.type !== 'element' || !DROPPED.has(child.tagName.toLowerCase())
        )
        for (const child of node.children) {
          if (child.type !== 'element') continue
          const { tagName, properties } = child
          for (const [key, value] of Object.entries(properties)) {
            const name = key.toLowerCase()
            if (
              name === 'id' ||
              (LOADING.has(name) &&
                !(tagName === 'a' && name === 'href') &&
                !(tagName === 'img' && name === 'src' && isLocal(value, base))) ||
              // Styles and SVG paints load what url() names; an escape can hide the word.
              (typeof value === 'string' &&
                (name === 'style' ? /[(\\]/ : /url\s*\(|\\/i).test(value))
            )
              delete properties[key]
          }
          if (tagName === 'a') properties.tabIndex = -1
          // Diagrams can load images too: their text shows instead.
          if (child.data?.markyCodeBlock?.language === 'mermaid')
            child.data.markyCodeBlock = { ...child.data.markyCodeBlock, language: 'text' }
          clean(child)
        }
      }
      clean(tree)
    }
}
