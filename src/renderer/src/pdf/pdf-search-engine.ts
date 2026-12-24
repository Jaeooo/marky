import type { PDFDocumentProxy } from 'pdfjs-dist'
import { EventBus, PDFFindController, SimpleLinkService } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { groupOf, type MatchGroup, type SearchMatches } from '../search/match-list'
import { pdfPageText, pdfSnippet, type PdfPageText } from './pdf-page-text'
import { isWholeWord, type MatchOptions } from '../search/find-matches'
import { matchPlaces, pageText, type PageText } from './match-places'
import type { PageBox } from './viewport'

export interface PdfSearchSnapshot {
  query: string
  total: number
  activeIndex: number
  pending: boolean
  revision: number
  navigation: number
  /** The last finished search; the same object until the next one. */
  matches: SearchMatches | null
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
  let matches: SearchMatches | null = null
  const snippetTexts: PdfPageText[] = []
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
  // Always step from the current match. For a page out of view PDF.js would search again from the
  // page being read, and in continuous scrolling that often finds the same match once more.
  finder.onIsPageVisible = (): boolean => true
  // The finder reads every page once; keep what it read for the snippets, and where it is.
  finder.setDocument({
    getPage: async (number: number) => {
      const page = await doc.getPage(number)
      return {
        getTextContent: async (params: Parameters<typeof page.getTextContent>[0]) => {
          const content = await page.getTextContent(params)
          snippetTexts[number - 1] = pdfPageText(content)
          texts[number - 1] = pageText(page, content)
          return content
        }
      }
    }
  } as PDFDocumentProxy)

  const collect = (): SearchMatches => {
    const pages: { starts: number[]; lengths: number[] }[] = []
    const groups: MatchGroup[] = []
    let total = 0
    finder.pageMatches?.forEach((starts: number[], index) => {
      if (!starts.length) return
      groups.push({ page: index + 1, first: total, count: starts.length })
      pages.push({ starts, lengths: finder.pageMatchesLength![index] })
      total += starts.length
    })
    return {
      query: query ?? '',
      groups,
      snippet: (index) => {
        const at = groupOf(groups, index)
        const { page, first } = groups[at]
        const { starts, lengths } = pages[at]
        return pdfSnippet(snippetTexts[page! - 1], starts[index - first], lengths[index - first])
      }
    }
  }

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
      navigation,
      matches
    })
  }
  const finish = (): void => {
    pending = false
    matches = collect()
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
    goTo(index: number): void {
      if (disposed || !open || pending || !query || !matches?.groups.length) return
      const { page, first } = matches.groups[groupOf(matches.groups, index)]
      // PDF.js can only step: stand before the match and step onto it.
      Object.assign(finder._offset!, {
        pageIdx: page! - 1,
        matchIdx: index - first - 1,
        wrapped: false
      })
      dispatch('again')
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
