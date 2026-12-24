import { findTextMatches, type MatchOptions } from './find-matches'

/** Elements whose text is not part of what the document says. */
export const SKIPPED_ELEMENTS =
  'script, style, noscript, template, input, textarea, select, title, desc, .katex-mathml, [data-document-ui]'

interface TextPart {
  node: Text
  start: number
  end: number
}

interface TextSegment {
  text: string
  parts: TextPart[]
  /** The heading that the text stands below, or in. */
  heading: { title: string } | null
}

interface MatchContext {
  segment: TextSegment
  start: number
  end: number
}

const contexts = new WeakMap<Range, MatchContext>()

/** Where in the indexed text a found range is: the words around it need no DOM reads. */
export const matchContext = (range: Range): MatchContext | undefined => contexts.get(range)

/** Index visible text once; inline formatting joins, paragraphs and cells stay separate. */
export function collectDocumentText(article: HTMLElement): TextSegment[] {
  const segments: TextSegment[] = []
  let parts: TextPart[] = []
  let text = ''
  let heading: TextSegment['heading'] = null
  const flush = (): void => {
    if (text) segments.push({ text, parts, heading })
    parts = []
    text = ''
  }
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent ?? ''
      if (value) {
        parts.push({ node: node as Text, start: text.length, end: text.length + value.length })
        text += value
      }
      return
    }
    if (!(node instanceof Element)) return
    if (node.matches(SKIPPED_ELEMENTS) || node.hasAttribute('hidden')) {
      flush()
      return
    }
    const style = getComputedStyle(node)
    // A folded part (folding/) can be found: going to a match opens it.
    const folded =
      node.hasAttribute('data-fold-hidden') && (node as HTMLElement).style.display !== 'none'
    if (
      (style.display === 'none' && !folded) ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      flush()
      return
    }
    const boundary = node.tagName === 'BR' || !['inline', 'contents'].includes(style.display)
    if (boundary) flush()
    const first = segments.length
    const title = /^H[1-6]$/.test(node.tagName) ? (heading = { title: '' }) : null
    node.childNodes.forEach(visit)
    if (boundary) flush()
    if (title)
      title.title = segments
        .slice(first)
        .map((segment) => segment.text.trim())
        .join(' ')
  }
  article.childNodes.forEach(visit)
  flush()
  return segments
}

/** Scoped to one article while search is open; discard on DOM or layout changes. */
export class DocumentTextIndex {
  private segments: TextSegment[] | null = null

  constructor(private article: HTMLElement) {}

  invalidate(): void {
    this.segments = null
  }

  find(query: string, options?: MatchOptions): Range[] {
    if (!query.trim()) return []
    this.segments ??= collectDocumentText(this.article)
    const ranges: Range[] = []
    for (const segment of this.segments) {
      const { text, parts } = segment
      let startPart = 0
      let endPart = 0
      for (const match of findTextMatches(text, query, options)) {
        while (parts[startPart].end <= match.start) startPart++
        while (parts[endPart].end < match.end) endPart++
        const range = this.article.ownerDocument.createRange()
        range.setStart(parts[startPart].node, match.start - parts[startPart].start)
        range.setEnd(parts[endPart].node, match.end - parts[endPart].start)
        contexts.set(range, { segment, start: match.start, end: match.end })
        ranges.push(range)
      }
    }
    return ranges
  }
}
