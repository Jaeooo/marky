import type { PDFDocumentProxy } from 'pdfjs-dist'
import { EventBus, PDFFindController, SimpleLinkService } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { matchPlaces, pageText, type PageText } from './match-places'
import type { PageBox } from './viewport'

export interface PdfSearchSnapshot {
  query: string
  total: number
  activeIndex: number
  pending: boolean
  revision: number
  navigation: number
}

interface Options {
  getPage: () => number
  navigate: (page: number) => void
  onUpdate: (snapshot: PdfSearchSnapshot) => void
}

/** Use PDF.js's normalization and original text offsets, including ligatures and line breaks. */
export function createPdfSearchEngine(doc: PDFDocumentProxy, options: Options) {
  const bus = new EventBus()
  let disposed = false
  let open = false
  let query: string | undefined
  let pending = false
  let revision = 0
  let navigation = 0
  const texts: PageText[] = []

  class SearchLinks extends SimpleLinkService {
    get pagesCount(): number {
      return doc.numPages
    }
    get page(): number {
      return options.getPage()
    }
    set page(page: number) {
      if (disposed || !open) return
      navigation++
      options.navigate(page)
    }
  }

  const finder = new PDFFindController({
    linkService: new SearchLinks(),
    eventBus: bus,
    updateMatchesCountOnProgress: false
  })
  finder.onIsPageVisible = (page: number): boolean => page === options.getPage()
  // The finder reads every page once; keep where its text is.
  finder.setDocument({
    getPage: async (number: number) => {
      const page = await doc.getPage(number)
      return {
        getTextContent: async (params: Parameters<typeof page.getTextContent>[0]) => {
          const content = await page.getTextContent(params)
          texts[number - 1] = pageText(page, content)
          return content
        }
      }
    }
  } as PDFDocumentProxy)

  const publish = (): void => {
    if (disposed) return
    const pages: number[][] = finder.pageMatches ?? []
    const selected = finder.selected
    const total = pending ? 0 : pages.reduce((count, matches) => count + (matches?.length ?? 0), 0)
    const activeIndex =
      total && selected && selected.pageIdx >= 0
        ? pages
            .slice(0, selected.pageIdx)
            .reduce((count, matches) => count + (matches?.length ?? 0), 0) + selected.matchIdx
        : 0
    options.onUpdate({
      query: query ?? '',
      total,
      activeIndex,
      pending,
      revision: ++revision,
      navigation
    })
  }
  const finish = (): void => {
    pending = false
    publish()
  }
  bus.on('updatefindmatchescount', finish)
  bus.on('updatefindcontrolstate', publish)
  bus.on('updatetextlayermatches', publish)

  const dispatch = (type: string, previous = false): void => {
    bus.dispatch('find', {
      type,
      query: query ?? '',
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: previous,
      matchDiacritics: true
    })
  }

  return {
    search(value: string): void {
      if (disposed) return
      const reopening = !open
      open = true
      const next = value.trim() ? value : ''
      const changed = next !== query
      query = next
      if (changed) pending = Boolean(next)
      publish()
      // A non-empty event type searches immediately; PDF.js replaces superseded queries.
      dispatch(changed ? 'input' : 'highlightallchange')
      const selectedPage = finder.selected?.pageIdx ?? -1
      if (reopening && !changed && !pending && selectedPage >= 0) {
        navigation++
        options.navigate(selectedPage + 1)
        publish()
      }
    },
    move(direction: 1 | -1): void {
      if (disposed || !open || pending || !query) return
      dispatch('again', direction === -1)
    },
    close(): void {
      if (disposed || !open) return
      open = false
      bus.dispatch('findbarclose', {})
    },
    matches(page: number): { starts: number[]; lengths: number[]; selected: number } {
      if (disposed || !open || pending || !query || !finder.highlightMatches)
        return { starts: [], lengths: [], selected: -1 }
      return {
        starts: finder.pageMatches?.[page - 1] ?? [],
        lengths: finder.pageMatchesLength?.[page - 1] ?? [],
        selected: finder.selected?.pageIdx === page - 1 ? finder.selected.matchIdx : -1
      }
    },
    /** How far down their page the matches of this page are, from 0 to 1. */
    places(page: number, box?: PageBox): number[] {
      const { starts } = this.matches(page)
      return starts.length ? matchPlaces(texts[page - 1], starts, box) : []
    },
    dispose(): void {
      disposed = true
      open = false
      bus.dispatch('findbarclose', {})
      bus.off('updatefindmatchescount', finish)
      bus.off('updatefindcontrolstate', publish)
      bus.off('updatetextlayermatches', publish)
      // Do not reset the controller while extraction is in flight: PDF.js 4.10
      // still calculates those matches against its state after the read resolves.
      // Detached listeners/guarded navigation discard them; PdfView destroys the doc.
    }
  }
}

export type PdfSearchEngine = ReturnType<typeof createPdfSearchEngine>
