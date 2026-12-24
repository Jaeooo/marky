/** Raw HTML that only groups: its children belong to the sections around it. */
const GROUPS = new Set(['DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'CENTER'])

export interface Section {
  heading: Element
  level: number
  /** There is something under the heading to hide. */
  foldable: boolean
}

/** What one folded heading hides: the outermost elements, in document order. */
export interface FoldedRun {
  heading: Element
  hidden: Element[]
}

const headingLevel = (element: Element): number =>
  /^H[1-6]$/.test(element.tagName) ? Number(element.tagName[1]) : Infinity

/** The highest heading level in a block, or Infinity. */
function topLevel(block: Element): number {
  if (!GROUPS.has(block.tagName)) return headingLevel(block)
  let level = Infinity
  for (const child of block.children) level = Math.min(level, topLevel(child))
  return level
}

/**
 * One pass over the document. Headings in quotes, lists, tables and the like are no
 * sections, and the footnotes at the end belong to the whole document, not to its last section.
 */
export function readSections(
  article: Element,
  folded: ReadonlySet<string>
): { sections: Section[]; runs: FoldedRun[] } {
  const sections: Section[] = []
  const runs: FoldedRun[] = []
  let fold: { level: number; run: FoldedRun } | null = null
  // A heading whose next block has not been seen yet.
  let waiting: Section | null = null
  const visit = (block: Element, inHidden: boolean): void => {
    if (block.hasAttribute('data-footnotes')) {
      fold = null
      waiting = null
      return
    }
    const level = topLevel(block)
    let hidden = inHidden
    if (fold && level > fold.level && !hidden) {
      fold.run.hidden.push(block)
      hidden = true
    }
    if (level < Infinity && headingLevel(block) === Infinity) {
      for (const child of block.children) visit(child, hidden)
      return
    }
    if (waiting && level > waiting.level) waiting.foldable = true
    waiting = null
    if (level === Infinity) return
    waiting = { heading: block, level, foldable: false }
    sections.push(waiting)
    if (hidden) return
    fold = folded.has(block.id) ? { level, run: { heading: block, hidden: [] } } : null
    if (fold) runs.push(fold.run)
  }
  for (const block of article.children) visit(block, false)
  return { sections, runs: runs.filter((run) => run.hidden.length) }
}

/** The headings whose sections hold a place, given the last heading before it. */
export function sectionsAround(sections: Section[], last: number): Section[] {
  const around: Section[] = []
  let level = Infinity
  for (let i = last; i >= 0; i--) {
    if (sections[i].level >= level) continue
    level = sections[i].level
    around.push(sections[i])
  }
  return around
}

/** Every section, but not the document's title: folding that would leave nothing to read. */
export function sectionsToFold(sections: Section[]): Section[] {
  const foldable = sections.filter((section) => section.foldable)
  const [title, ...rest] = sections
  const isTitle = foldable.length > 1 && rest.every((section) => section.level > title.level)
  return isTitle ? foldable.filter((section) => section !== title) : foldable
}

/** A folded heading on screen, in scroll coordinates. */
export interface FoldEdge {
  heading: Element
  bottom: number
  /** How much is hidden from the top of the document through this section. */
  hidden: number
}

/** Where a scroll position would be with everything unfolded. */
export function toUnfolded(edges: FoldEdge[], top: number): number {
  let hidden = 0
  for (const edge of edges) {
    if (top <= edge.bottom) break
    hidden = edge.hidden
  }
  return top + hidden
}

/** The opposite of toUnfolded, or the folded heading that hides the position. */
export function toFolded(edges: FoldEdge[], top: number): number | Element {
  let hidden = 0
  for (const edge of edges) {
    if (top - hidden <= edge.bottom) break
    if (top - edge.hidden <= edge.bottom) return edge.heading
    hidden = edge.hidden
  }
  return top - hidden
}
