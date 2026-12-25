import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PagePoint } from './heading-guess'

export interface PdfOutlineItem {
  id: string
  text: string
  level: number
  /** 1-based page the entry points at. */
  page: number
  /** Where on the page the heading is, when that is known. */
  at?: PagePoint
  /** Made from the PDF's text (guess-outline.ts), not from its bookmarks. */
  guessed?: boolean
  /** The file shows this entry folded: a negative count of the entries under it. */
  folded?: boolean
}

const MAX_ITEMS = 2000

/** The PDF's bookmarks as a flat list with levels; entries that point nowhere are dropped. */
export async function loadPdfOutline(
  doc: Pick<PDFDocumentProxy, 'getOutline' | 'getDestination' | 'getPageIndex'>
): Promise<PdfOutlineItem[]> {
  const items: PdfOutlineItem[] = []
  const walk = async (
    nodes: Awaited<ReturnType<typeof doc.getOutline>>,
    level: number
  ): Promise<void> => {
    for (const node of nodes ?? []) {
      if (items.length >= MAX_ITEMS) return
      const page = await pageOf(doc, node.dest)
      if (page !== null)
        items.push({
          id: `pdf-outline-${items.length}`,
          text: node.title,
          level,
          page,
          folded: Number(node.count) < 0
        })
      await walk(node.items, level + 1)
    }
  }
  await walk(await doc.getOutline(), 1)
  return items
}

async function pageOf(
  doc: Pick<PDFDocumentProxy, 'getDestination' | 'getPageIndex'>,
  dest: unknown
): Promise<number | null> {
  try {
    const resolved = typeof dest === 'string' ? await doc.getDestination(dest) : dest
    if (!Array.isArray(resolved) || resolved[0] == null) return null
    const target = resolved[0]
    // A destination names a page by reference, or (rarely) by index.
    return typeof target === 'number' ? target + 1 : (await doc.getPageIndex(target)) + 1
  } catch {
    return null
  }
}

/**
 * The outline entry the reader is in: the one pointing at the latest page not after
 * `page`. On a tie the later entry wins, as it starts further down that page.
 */
export function activeOutlineId(pages: Map<string, number>, page: number): string | null {
  let best: string | null = null
  let bestPage = 0
  for (const [id, start] of pages)
    if (start <= page && start >= bestPage) {
      best = id
      bestPage = start
    }
  return best
}
