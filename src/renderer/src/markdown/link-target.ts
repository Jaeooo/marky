import { diagramPreview } from '../media/media-preview'

/** A card holds blocks up to about this many characters. */
const MAX_TEXT = 6000

/** Where the part that starts at `start` ends: at the next heading as high, or when it is long. */
export function sectionEnd<T>(
  blocks: T[],
  start: number,
  levelOf: (block: T) => number,
  sizeOf: (block: T) => number
): number {
  const level = levelOf(blocks[start])
  let size = sizeOf(blocks[start])
  let end = start + 1
  for (; end < blocks.length && size < MAX_TEXT; end++) {
    const next = levelOf(blocks[end])
    if (level && next && next <= level) break
    size += sizeOf(blocks[end])
  }
  return end
}

/** 1 to 6 for a heading, else 0. The footnotes at the end belong to no section. */
export const headingLevel = (tag: string, footnotes: boolean): number =>
  footnotes ? 1 : Number(/^h([1-6])$/i.exec(tag)?.[1] ?? 0)

/**
 * A copy of what the id names in the open document: a footnote's text, or the section that
 * starts there. The copy has no ids and no controls. Null when nothing has this id.
 */
export function copyTarget(
  article: HTMLElement,
  id: string
): { article: HTMLElement; note: boolean } | null {
  const target = document.getElementById(id)
  if (!target || target === article || !article.contains(target)) return null
  // Its look, such as the line spacing, without its content.
  const copy = article.cloneNode(false) as HTMLElement
  const note = target.matches('[data-footnotes] li')
  if (note) copy.append(...target.cloneNode(true).childNodes)
  else {
    let block: Element = target
    if (!headingLevel(target.tagName, false))
      while (block.parentElement && block.parentElement !== article) block = block.parentElement
    const blocks = Array.from(block.parentElement?.children ?? [])
    const start = blocks.indexOf(block)
    const end = sectionEnd(
      blocks,
      start,
      (el) => headingLevel(el.tagName, el.hasAttribute('data-footnotes')),
      (el) => el.textContent?.length ?? 0
    )
    copy.append(...blocks.slice(start, end).map((el) => el.cloneNode(true)))
  }
  // Diagrams refer to their own ids, so they become pictures.
  for (const svg of copy.querySelectorAll<SVGSVGElement>('svg:has([id])')) {
    const picture = document.createElement('img')
    picture.src = diagramPreview(svg, '')?.src ?? ''
    svg.replaceWith(picture)
  }
  for (const el of copy.querySelectorAll(
    '[data-footnote-backref], [data-document-ui], .fold-toggle, style, video, audio'
  ))
    el.remove()
  for (const el of [copy, ...copy.querySelectorAll('*')]) {
    for (const name of ['id', 'data-fold-hidden', 'tabindex', 'role', 'title', 'aria-label'])
      el.removeAttribute(name)
    el.classList.remove('media-preview-trigger')
    if (el.tagName === 'A') el.setAttribute('tabindex', '-1')
  }
  return { article: copy, note }
}
