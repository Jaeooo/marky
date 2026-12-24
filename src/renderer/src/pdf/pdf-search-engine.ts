import type { PDFDocumentProxy } from 'pdfjs-dist'
import { EventBus, PDFFindController, SimpleLinkService } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { isWholeWord, type MatchOptions } from '../search/find-matches'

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
  let { matchCase, wholeWord }: MatchOptions = { matchCase: false, wholeWord: false }
  let pending = false
  let revision = 0
  let navigation = 0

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

  // PDF.js's own whole-word search would miss a noun with a Korean particle.
  class WordFinder extends PDFFindController {
    match(...args: Parameters<PDFFindController['match']>): ReturnType<PDFFindController['match']> {
      const found = super.match(...args)
      return wholeWord
        ? found?.filter(({ index, length }) => isWholeWord(args[1], index, index + length))
        : found
    }
  }

  const finder = new WordFinder({
    linkService: new SearchLinks(),
    eventBus: bus,
    updateMatchesCountOnProgress: false
  })
  finder.onIsPageVisible = (page: number): boolean => page === options.getPage()
  finder.setDocument(doc)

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
      caseSensitive: matchCase,
      entireWord: false,
      highlightAll: true,
      findPrevious: previous,
      matchDiacritics: true
    })
  }

  return {
    search(value: string, how?: MatchOptions): void {
      if (disposed) return
      const reopening = !open
      open = true
      const next = value.trim() ? value : ''
      const changed =
        next !== query ||
        (how !== undefined && (how.matchCase !== matchCase || how.wholeWord !== wholeWord))
      if (how) ({ matchCase, wholeWord } = how)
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
