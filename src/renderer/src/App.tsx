import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import DocumentSkeleton from './components/DocumentSkeleton'
import AgentPanel from './components/AgentPanel'
import type { AgentSubject } from '../../shared/agent'
import RegionPicker from './components/RegionPicker'
import ResizeEdge from './components/ResizeEdge'
import { useTranslation } from 'react-i18next'
import Toolbar from './components/Toolbar'
import OutputProgressNote from './output/OutputProgressNote'
import { TooltipHost } from './components/ui'
import EmptyState from './components/EmptyState'
import type { PreviewMedia, OpenMediaPreview } from './media/media-preview'
import DocumentSearchBar from './components/DocumentSearchBar'
import GoToLine from './components/GoToLine'
import ChangeMarks from './components/ChangeMarks'
import { useDocumentSearch } from './search/useDocumentSearch'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { activeOutlineId, type PdfOutlineItem } from './pdf/outline'
import type { PagePoint } from './pdf/heading-guess'
import type { DocumentSearchController } from './search/search-controller'
import { useActiveHeading } from './headings/useActiveHeading'
import { usePage } from './html/usePage'
import { installHandPan } from './reading/hand-pan'
import { scrollEnd, useReadingScroll } from './reading/useReadingScroll'
import { useTextCover } from './covers/useCover'
import { foldMenuState, openFolds, unfoldedTop } from './folding/fold-view'
import { useHighlights } from './highlights/useHighlights'
import { cleanSelection, copyClean } from './pdf/copy'
import { clickedTable } from './table/table-copy'
import { useDocumentInfo } from './info/useDocumentInfo'
import { linkNumber, placeOfArrival } from './landing/arrival'
import { cancelLanding, markLanding } from './landing/landing'
import { leaveBy } from './landing/left'
import { placeOf } from './landing/places'
import { linkAt } from './pdf/links'
import FocusHint from './focus/FocusHint'
import { inFocusMode, leaveFocusMode, useFocusMode } from './focus/focus-mode'
import type { ReadingPosition } from '../../shared/reading-position'
import { EMPTY_NAVIGATION, type NavigationState } from '../../shared/navigation'
import { DEFAULT_SETTINGS, type AppSettings } from '../../shared/settings'
import type { ThemeState } from '../../preload'
import { applyRootTheme } from './theme'
import {
  DEFAULT_DOCUMENT_ZOOM_INDEX,
  DOCUMENT_ZOOM_STEPS,
  nextZoomIndex,
  type ZoomAction
} from '../../shared/zoom'
// Each viewer loads when a document needs it, so the home screen opens without the
// Markdown, PDF and settings code.
const MarkdownView = lazy(() => import('./components/MarkdownView'))
const MarkdownLinks = lazy(() => import('./components/MarkdownLinks'))
const MediaPreview = lazy(() => import('./components/MediaPreview'))
const QuickOpen = lazy(() => import('./components/QuickOpen'))
const PdfView = lazy(() => import('./components/PdfView'))
const PdfPassword = lazy(() => import('./components/PdfPassword'))
const ImageView = lazy(() => import('./components/ImageView'))
const HtmlView = lazy(() => import('./components/HtmlView'))
const SettingsPage = lazy(() => import('./components/SettingsPage'))
import TextProgress from './progress/TextProgress'
import Sidebar, {
  type Heading,
  type SidebarTab,
  MIN_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  SidebarRail,
  SIDEBAR_RAIL_WIDTH
} from './components/Sidebar'
import { sidebarTabs, sidebarView, UNREAD_HEADINGS, type SidebarView } from './sidebar-tabs'

// HTML pages, office files and e-books keep a reading position (main follows their
// scroll); images, audio and video do not. Extensions: CONVERT_EXTENSIONS in main/convert.ts.
const PAGE_PATH =
  /\.(html?|doc[xm]?|odt|rtf|pp[ts][xm]?|hwpx?|xlsx|xls|xlsm|ods|csv|tsv|epub|tiff?)$/i

const SIDEBAR_PREF_KEY = 'marky.sidebarOpen'
const SIDEBAR_WIDTH_KEY = 'marky.sidebarWidth'
const FOLDER_KEY = 'marky.folder'
const DEFAULT_SIDEBAR_WIDTH = 200
const AGENT_WIDTH_KEY = 'marky.agentWidth'
const DEFAULT_AGENT_WIDTH = 460
const MIN_AGENT_WIDTH = 320
const MAX_AGENT_WIDTH = 800
/** What dragging the Ask panel wider leaves of the document. */
const MIN_DOCUMENT_WIDTH = 320

interface OpenFile {
  path: string
  content: string
  code?: boolean
  baseUrl?: string
  position?: ReadingPosition
  arrived?: boolean
  hash?: string
}

interface OpenPdf {
  path: string
  data: Uint8Array
  position?: ReadingPosition
  arrived?: boolean
  password?: string
}

interface OpenHtml {
  path: string
  url: string
  image?: { data: Uint8Array; siblings: string[] }
  locked?: { wrong: boolean }
}

function basename(p: string): string {
  return p.split(/[/\\]/).pop() ?? p
}

// macOS uses a hidden-inset title bar, so the strip needs to clear the
// traffic lights. Other platforms keep their native title bar above it.
const isMac = navigator.platform.toLowerCase().includes('mac')

/**
 * A yes/no preference kept in this page's localStorage under `key` as `on` or `off`;
 * anything else stored (or nothing) reads as `initial`.
 */
const SLIDE = 'width var(--duration-slide) var(--ease-ui), visibility var(--duration-slide)'

/**
 * Whether a side panel is mid-slide. Its width animates only then: a width change from
 * dragging the panel's edge must follow the pointer at once.
 */
function useSlide(open: boolean): [sliding: boolean, end: () => void] {
  const [shown, setShown] = useState(open)
  const [sliding, setSliding] = useState(false)
  // Set during render, so the frame that moves the panel already has the transition.
  if (shown !== open) {
    setShown(open)
    setSliding(!matchMedia('(prefers-reduced-motion: reduce)').matches)
  }
  useEffect(() => {
    if (!sliding) return
    // A fallback only: a slow frame can stretch the slide, so transitionend ends it.
    const timer = setTimeout(() => setSliding(false), 1000)
    return () => clearTimeout(timer)
  }, [sliding, shown])
  const end = useCallback(() => setSliding(false), [])
  return [sliding, end]
}

function useStoredFlag(
  key: string,
  initial: boolean,
  on = '1',
  off = '0'
): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => {
    const saved = localStorage.getItem(key)
    return saved === on ? true : saved === off ? false : initial
  })
  const change = useCallback(
    (next: boolean) => {
      setValue(next)
      localStorage.setItem(key, next ? on : off)
    },
    [key, on, off]
  )
  return [value, change]
}

export default function App(): JSX.Element {
  const { t } = useTranslation()
  const [file, setFile] = useState<OpenFile | null>(null)
  const [pdf, setPdf] = useState<OpenPdf | null>(null)
  // The sidebar's Pages tab, while it shows; PdfView draws the list into it.
  const [pagesSlot, setPagesSlot] = useState<HTMLElement | null>(null)
  const [commentsSlot, setCommentsSlot] = useState<HTMLElement | null>(null)
  const [pdfComments, setPdfComments] = useState(false)
  // In the toolbar; the open document's view writes how far the reader is there.
  const [progressSlot, setProgressSlot] = useState<HTMLElement | null>(null)
  const [pdfGoTo, setPdfGoTo] = useState<ReadingPosition | null>(null)
  // Set while a part of a page is fitted to the window: a zoom between the steps, never saved.
  const [pdfAreaZoom, setPdfAreaZoom] = useState<number | null>(null)
  const [html, setHtml] = useState<OpenHtml | null>(null)
  const htmlPage = html !== null && PAGE_PATH.test(html.path)
  const page = usePage(htmlPage ? html.path : null, html?.url ?? null)
  const [theme, setTheme] = useState<ThemeState>({
    dark: false,
    mode: 'system',
    opacity: 1,
    paper: 'white'
  })
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  // A tab made for settings starts on them (no home-screen flash first).
  const [settingsOpen, setSettingsOpen] = useState(window.marky.settingsTab)
  // This tab was opened just for settings: leaving them closes it, unless a file took its place.
  const settingsTabRef = useRef(window.marky.settingsTab)
  // shortcut: kept in localStorage, not in the settings file; move it there if it needs syncing.
  const [pdfSpread, changeSpread] = useStoredFlag('pdfSpread', false)
  useEffect(() => window.marky.onPdfSpread(changeSpread), [changeSpread])
  const [pdfContinuous, changeContinuous] = useStoredFlag('pdfContinuous', true)
  useEffect(() => window.marky.onPdfContinuous(changeContinuous), [changeContinuous])
  const [pdfFitWidth, changeFitWidth] = useStoredFlag('pdfFit', false, 'width', 'page')
  const pdfFit = pdfFitWidth ? 'width' : 'page'
  const changeFit = useCallback(
    (fit: 'page' | 'width') => changeFitWidth(fit === 'width'),
    [changeFitWidth]
  )
  const [pdfCrop, changeCrop] = useStoredFlag('pdfCrop', false)
  const [pdfInvert, changeInvert] = useStoredFlag('pdfInvert', false)
  useEffect(() => (settings.pdfCleanCopy ? copyClean() : undefined), [settings.pdfCleanCopy])
  // The agent panel on the right, kept open or closed across launches.
  const [agentStored, storeAgentOpen] = useStoredFlag('agentOpen', false)
  // With two documents side by side each has half the room: both start without the Ask
  // panel, the right one without the sidebar too, and what is opened there is not kept.
  const [agentHere, setAgentHere] = useState<boolean | null>(null)
  const agentOpen = agentHere ?? agentStored
  const inPane = agentHere !== null
  const changeAgentOpen = useCallback(
    (open: boolean) => {
      if (open) leaveFocusMode()
      if (inPane) setAgentHere(open)
      else storeAgentOpen(open)
    },
    [inPane, storeAgentOpen]
  )
  const rightPaneRef = useRef(false)
  const [navigation, setNavigation] = useState<NavigationState>(EMPTY_NAVIGATION)
  const [quickOpen, setQuickOpen] = useState<{
    trigger: HTMLElement | null
    focusRequest: number
  } | null>(null)
  const closeQuickOpen = useCallback(() => setQuickOpen(null), [])
  const [mediaPreview, setMediaPreview] = useState<{
    media: PreviewMedia
    trigger: HTMLElement
  } | null>(null)
  const openMediaPreview = useCallback<OpenMediaPreview>((media, trigger) => {
    setMediaPreview({ media, trigger })
  }, [])
  const closeMediaPreview = useCallback(() => setMediaPreview(null), [])
  useEffect(closeMediaPreview, [file?.path, file?.content, settingsOpen, closeMediaPreview])
  const defaultZoomRef = useRef(DEFAULT_SETTINGS.defaultZoom)
  const settingsLoadedRef = useRef(false)
  const readingZoomAppliedRef = useRef(false)
  const [dragging, setDragging] = useState(false)
  const [headings, setHeadings] = useState<Heading[]>(UNREAD_HEADINGS)
  const [zoomIndex, setZoomIndex] = useState(DEFAULT_DOCUMENT_ZOOM_INDEX)
  const [sidebarOpen, setSidebarOpen] = useState(
    () => localStorage.getItem(SIDEBAR_PREF_KEY) !== '0'
  )
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY))
    return saved >= MIN_SIDEBAR_WIDTH && saved <= MAX_SIDEBAR_WIDTH ? saved : DEFAULT_SIDEBAR_WIDTH
  })
  const [agentWidth, setAgentWidth] = useState(() => {
    const saved = Number(localStorage.getItem(AGENT_WIDTH_KEY))
    return saved >= MIN_AGENT_WIDTH && saved <= MAX_AGENT_WIDTH ? saved : DEFAULT_AGENT_WIDTH
  })
  useEffect(
    () =>
      window.marky.onPane((side) => {
        const wasRight = rightPaneRef.current
        rightPaneRef.current = side === 'right'
        setAgentHere(side && false)
        if (side === 'right') setSidebarOpen(false)
        else if (wasRight) setSidebarOpen(localStorage.getItem(SIDEBAR_PREF_KEY) !== '0')
      }),
    []
  )
  // shortcut: the folder is remembered in localStorage per app, not per window; move it to settings if windows need their own.
  const [folder, setFolder] = useState<string | null>(() => localStorage.getItem(FOLDER_KEY))
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('files')
  const chooseFolder = useCallback(async () => {
    const picked = await window.marky.pickFolder()
    if (!picked) return
    setFolder(picked)
    setSidebarTab('files')
    setSidebarOpen(true)
  }, [])
  const closeFolder = useCallback(() => setFolder(null), [])
  useEffect(() => {
    if (folder) localStorage.setItem(FOLDER_KEY, folder)
    else localStorage.removeItem(FOLDER_KEY)
  }, [folder])
  useEffect(() => window.marky.onFolderPickRequest(() => void chooseFolder()), [chooseFolder])
  const scrollRef = useRef<HTMLDivElement>(null)
  const articleRef = useRef<HTMLElement>(null)
  const markdownSearch = useDocumentSearch({
    articleRef,
    scrollRef,
    documentKey: file?.path ?? null,
    suspended: settingsOpen
  })
  const [embeddedSearch, setEmbeddedSearch] = useState<{
    path: string
    controller: DocumentSearchController
  } | null>(null)
  const handleEmbeddedSearchChange = useCallback(
    (path: string, controller: DocumentSearchController) => {
      setEmbeddedSearch({ path, controller })
    },
    []
  )
  const embeddedPath = pdf?.path ?? html?.path
  const search =
    embeddedPath && embeddedSearch?.path === embeddedPath
      ? embeddedSearch.controller
      : markdownSearch

  const { openSearch, closeSearch, isOpen: searchOpen } = search
  // A folder search result opens its file with the searched text found in it.
  const filePath = file?.path ?? embeddedPath
  const [pendingFind, setPendingFind] = useState<{ path: string; query: string } | null>(null)
  const openFolderFile = useCallback(
    (path: string, find?: string) => {
      setPendingFind(find ? { path, query: find } : null)
      // Already open: a reload would restore the saved scroll and pull the view off the match.
      if (!(find && path === filePath)) void window.marky.openPath(path)
    },
    [filePath]
  )
  // The file did not open and the reader went elsewhere: do not search it on a later visit.
  useEffect(() => {
    if (filePath) setPendingFind((find) => (find?.path === filePath ? find : null))
  }, [filePath])
  const { openSearch: openMarkdownSearch, updateQuery: updateMarkdownQuery } = markdownSearch
  useEffect(() => {
    // A PDF or a page has its own search. A page first goes where it was left, then to the match.
    if (!pendingFind || embeddedPath !== pendingFind.path || embeddedSearch?.path !== embeddedPath)
      return
    if (html && !page.ready) return
    setPendingFind(null)
    embeddedSearch.controller.openSearch()
    embeddedSearch.controller.updateQuery(pendingFind.query)
  }, [pendingFind, embeddedPath, embeddedSearch, html, page.ready])
  useEffect(() => {
    // `headings`: the first Markdown view loads lazily and reports them once its article exists.
    if (!pendingFind || file?.path !== pendingFind.path || !articleRef.current) return
    setPendingFind(null)
    openMarkdownSearch()
    updateMarkdownQuery(pendingFind.query)
  }, [pendingFind, file?.path, headings, openMarkdownSearch, updateMarkdownQuery])
  useEffect(
    () =>
      window.marky.onQuickOpen(() => {
        if (mediaPreview) return
        setQuickOpen((current) =>
          current
            ? { ...current, focusRequest: current.focusRequest + 1 }
            : {
                trigger:
                  document.activeElement instanceof HTMLElement ? document.activeElement : null,
                focusRequest: 0
              }
        )
      }),
    [mediaPreview]
  )
  useEffect(
    () =>
      window.marky.onDocumentFind(() => {
        if (!mediaPreview && !quickOpen) openSearch()
      }),
    [openSearch, mediaPreview, quickOpen]
  )
  // F3 / Shift+F3: next or previous match, opening the search bar if it is closed.
  const { move: moveMatch } = search
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'F3' || event.ctrlKey || event.altKey || event.metaKey) return
      event.preventDefault()
      if (mediaPreview || quickOpen) return
      if (searchOpen) moveMatch(event.shiftKey ? -1 : 1)
      else openSearch()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [searchOpen, moveMatch, openSearch, mediaPreview, quickOpen])
  useEffect(
    () =>
      window.marky.onDocumentFindClose(() => {
        if (searchOpen && !settingsOpen) closeSearch()
      }),
    [searchOpen, closeSearch, settingsOpen]
  )

  const applyTheme = useCallback((state: ThemeState) => {
    setTheme(state)
    // Windows: main uncovers the window once this page and the tab bar have drawn it.
    void applyRootTheme(state).then(() => window.marky.themePainted())
  }, [])

  useEffect(() => {
    void window.marky.getTheme().then(applyTheme)
    return window.marky.onThemeUpdated(applyTheme)
  }, [applyTheme])

  const applySettings = useCallback((next: AppSettings) => {
    if (!settingsLoadedRef.current) {
      setZoomIndex((current) =>
        readingZoomAppliedRef.current ? current : DOCUMENT_ZOOM_STEPS.indexOf(next.defaultZoom)
      )
      settingsLoadedRef.current = true
    }
    defaultZoomRef.current = next.defaultZoom
    setSettings(next)
  }, [])

  useEffect(() => {
    void window.marky.getSettings().then(applySettings)
    return window.marky.onSettingsUpdated(applySettings)
  }, [applySettings])

  useEffect(() => {
    const offOpen = window.marky.onSettingsOpen((dedicated) => {
      setQuickOpen(null)
      if (dedicated) settingsTabRef.current = true
      setSettingsOpen(true)
    })
    const offClose = window.marky.onSettingsClose(() => setSettingsOpen(false))
    return () => {
      offOpen()
      offClose()
    }
  }, [])

  useEffect(() => {
    if (!settingsOpen) return
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) setSettingsOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [settingsOpen])

  useEffect(() => {
    const offNavigation = window.marky.onNavigationUpdated(setNavigation)
    const offOpened = window.marky.onFileOpened((data) => {
      setQuickOpen(null)
      setSettingsOpen(false)
      readingZoomAppliedRef.current = true
      setZoomIndex(DOCUMENT_ZOOM_STEPS.indexOf(data.position?.zoom ?? defaultZoomRef.current))
      setFile(data)
      setPdf(null)
      setHtml(null)
    })
    const offChanged = window.marky.onFileChanged((data) =>
      setFile((current) =>
        current?.path === data.path ? { ...current, content: data.content } : current
      )
    )
    const offClosed = window.marky.onFileClosed(() => {
      setQuickOpen(null)
      setFile(null)
      setPdf(null)
      setHtml(null)
      setHeadings(UNREAD_HEADINGS)
    })
    const offPdf = window.marky.onPdfOpened((data) => {
      setQuickOpen(null)
      setSettingsOpen(false)
      readingZoomAppliedRef.current = true
      setZoomIndex(DOCUMENT_ZOOM_STEPS.indexOf(data.position?.zoom ?? defaultZoomRef.current))
      setPdf(data)
      setPdfAreaZoom(null)
      setPdfGoTo(null)
      setFile(null)
      setHtml(null)
      setHeadings(UNREAD_HEADINGS)
    })
    const offPdfGo = window.marky.onPdfGo((_path, position) => {
      setQuickOpen(null)
      setZoomIndex(DOCUMENT_ZOOM_STEPS.indexOf(position.zoom))
      setPdfAreaZoom(null)
      setPdfGoTo(position)
    })
    // PdfView keeps the reader's page, scroll and zoom across the reload.
    const offPdfChanged = window.marky.onPdfChanged((data) =>
      setPdf((current) => (current?.path === data.path ? { ...current, data: data.data } : current))
    )
    const offHtml = window.marky.onHtmlOpened((data) => {
      setQuickOpen(null)
      setSettingsOpen(false)
      readingZoomAppliedRef.current = true
      setZoomIndex(DOCUMENT_ZOOM_STEPS.indexOf(defaultZoomRef.current))
      setHtml(data)
      setFile(null)
      setPdf(null)
      // Images and media never have any.
      setHeadings(PAGE_PATH.test(data.path) && !data.locked ? UNREAD_HEADINGS : [])
    })
    // Listeners are attached now, so it is safe for main to send a file that
    // was queued by a Finder / CLI launch.
    void window.marky.notifyReady()
    return () => {
      offNavigation()
      offOpened()
      offChanged()
      offClosed()
      offPdf()
      offPdfGo()
      offPdfChanged()
      offHtml()
    }
  }, [])

  // In focus mode a panel's own command brings the panel back, and with it everything else.
  const toggleSidebar = useCallback(() => {
    const left = leaveFocusMode()
    setSidebarOpen((v) => left || !v)
  }, [])
  useEffect(() => window.marky.onSidebarToggle(toggleSidebar), [toggleSidebar])

  const title = pdf
    ? basename(pdf.path)
    : html
      ? basename(html.path)
      : file
        ? basename(file.path)
        : 'Muni'

  useEffect(() => {
    document.title = settingsOpen ? t('settings.title') : title
  }, [title, settingsOpen, t])

  useEffect(() => {
    if (settingsOpen) window.marky.growWindow()
  }, [settingsOpen])

  useEffect(() => {
    if (!rightPaneRef.current) localStorage.setItem(SIDEBAR_PREF_KEY, sidebarOpen ? '1' : '0')
  }, [sidebarOpen])

  useEffect(() => {
    const syncSidebar = (event: StorageEvent): void => {
      if (event.key === SIDEBAR_PREF_KEY && !rightPaneRef.current)
        setSidebarOpen(event.newValue !== '0')
    }
    window.addEventListener('storage', syncSidebar)
    return () => window.removeEventListener('storage', syncSidebar)
  }, [])

  useEffect(
    () =>
      window.marky.onSettingsReset(() => {
        setSidebarOpen(true)
        setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)
        setAgentWidth(DEFAULT_AGENT_WIDTH)
      }),
    []
  )

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth))
  }, [sidebarWidth])
  useEffect(() => {
    localStorage.setItem(AGENT_WIDTH_KEY, String(agentWidth))
  }, [agentWidth])

  const toggleTheme = useCallback(() => void window.marky.toggleTheme(), [])
  const handleHeadings = useCallback((h: Heading[]) => setHeadings(h), [])
  // `html`: opened again, the same page stays as it is and does not report a second time.
  useLayoutEffect(() => {
    // Right after another file is opened, `page` still holds the last one.
    if (html && page.ready?.path === html.path) setHeadings(page.ready.headings)
  }, [html, page.ready])
  // A PDF's outline reuses the heading list; its entries jump to pages instead of scrolling.
  type GoInPdf = (page: number, at?: PagePoint, title?: string) => void
  const pdfNavRef = useRef<{
    items: Map<string, PdfOutlineItem>
    pages: Map<string, number>
    go: GoInPdf
  } | null>(null)
  const [pdfPage, setPdfPage] = useState(1)
  const handlePdfOutline = useCallback((items: PdfOutlineItem[], go: GoInPdf) => {
    pdfNavRef.current = {
      items: new Map(items.map((item) => [item.id, item])),
      pages: new Map(items.map((item) => [item.id, item.page])),
      go
    }
    setHeadings(items.map(({ page: _, at: __, ...heading }) => heading))
  }, [])
  const scrollToHeading = useCallback((id: string) => {
    if (id.startsWith('page-heading-')) return void window.marky.callPage('goTo', id)
    const item = pdfNavRef.current?.items.get(id)
    if (item) {
      pdfNavRef.current?.go(item.page, item.at, item.text)
      return
    }
    const heading = document.getElementById(id)
    if (!heading || !scrollRef.current) return
    openFolds(heading)
    heading.scrollIntoView({ behavior: 'smooth', block: 'start' })
    markLanding(scrollRef.current, () => placeOf(heading))
  }, [])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    window.marky.openFiles([...e.dataTransfer.files].map((file) => window.marky.pathForFile(file)))
  }, [])

  useEffect(installHandPan, [])

  // Keys scroll what has the focus, and a document just opened has none until it is clicked.
  const canScroll = Boolean(file || pdf) && !settingsOpen && !mediaPreview && !quickOpen
  useEffect(() => {
    if (!canScroll) return
    const onKey = (event: KeyboardEvent): void => {
      if (document.activeElement !== document.body) return
      if (!/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(event.key)) return
      const area = scrollRef.current
      const scroller = area?.querySelector<HTMLElement>('[data-scroller]') ?? area
      scroller?.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canScroll])

  const goToHighlightPage = useCallback((page: number) => pdfNavRef.current?.go(page), [])
  const highlights = useHighlights({
    containerRef: scrollRef,
    articleRef,
    path: pdf?.path ?? file?.path ?? (htmlPage ? html.path : null),
    pdf: pdf !== null,
    page: htmlPage,
    pageReady: page.ready,
    goToPage: goToHighlightPage
  })

  const hasDocument = Boolean(file || pdf || html)
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null)
  const documentInfo = useDocumentInfo({
    path:
      settingsOpen || mediaPreview || quickOpen
        ? undefined
        : (pdf?.path ?? html?.path ?? file?.path),
    source: file?.content,
    headings: headings.length,
    pdfRef: pdfDocRef,
    viewRef: scrollRef
  })
  // Windows keeps the sidebar's tabs in an icon rail; with Bookmarks always there,
  // every document has a sidebar.
  const rail = window.marky.tabbed && hasDocument
  const hasSidebarContent =
    headings.length > 0 || folder !== null || highlights.list.length > 0 || pdf !== null || rail
  const showSidebar = sidebarOpen && hasSidebarContent
  const showAgent = agentOpen && hasDocument && !settingsOpen
  const toggleAgent = useCallback(
    () => changeAgentOpen(inFocusMode() || !agentOpen),
    [agentOpen, changeAgentOpen]
  )
  const [sidebarSlide, endSidebarSlide] = useSlide(showSidebar)
  const [agentSlide, endAgentSlide] = useSlide(showAgent)

  const focus = useFocusMode({
    scrollRef,
    articleRef,
    searchOpen,
    railWidth: rail ? SIDEBAR_RAIL_WIDTH : 0,
    sidebarWidth
  })

  // Windows' tab bar lines up with the document card and slides with the panels: the part
  // over the card takes its color, so the card's top corners are the bar's.
  const edgeLeft = settingsOpen
    ? 0
    : (rail ? SIDEBAR_RAIL_WIDTH : 0) + (showSidebar ? sidebarWidth : 0)
  // In half a window the panel leaves the document what room it can, down to its own least.
  const panelWidth = inPane
    ? Math.max(
        MIN_AGENT_WIDTH,
        Math.min(agentWidth, window.innerWidth - edgeLeft - MIN_DOCUMENT_WIDTH)
      )
    : agentWidth
  const edgeRight = showAgent ? panelWidth : 0
  const resizeAgent = (x: number): void => {
    const room = window.innerWidth - edgeLeft - MIN_DOCUMENT_WIDTH
    setAgentWidth(Math.max(MIN_AGENT_WIDTH, Math.min(MAX_AGENT_WIDTH, room, window.innerWidth - x)))
  }
  const sliding = sidebarSlide || agentSlide
  useLayoutEffect(() => {
    if (!window.marky.tabbed) return
    const edges = { left: edgeLeft, right: edgeRight }
    if (!sliding) return window.marky.reportPanelEdges(edges, null)
    // At once, so the tabs start moving soon; then with the frame the slide began on,
    // which the tab bar uses to line its animation up with this one.
    window.marky.reportPanelEdges(edges, performance.timeOrigin + performance.now())
    const frame = requestAnimationFrame((time) =>
      window.marky.reportPanelEdges(edges, performance.timeOrigin + time)
    )
    return () => cancelAnimationFrame(frame)
  }, [edgeLeft, edgeRight, sliding])

  // Ctrl+E from the View menu; with no document there is nothing to ask about.
  useEffect(() => {
    return window.marky.onAgentToggle(() => {
      if (hasDocument) toggleAgent()
    })
  }, [hasDocument, toggleAgent])
  // "Ask About Selection" or "Ask About Page" opens the panel with what was picked.
  const [agentSubject, setAgentSubject] = useState<AgentSubject | null>(null)
  const clearAgentSubject = useCallback(() => setAgentSubject(null), [])
  useEffect(() => clearAgentSubject, [pdf?.path, html?.path, file?.path, clearAgentSubject])
  useEffect(
    () =>
      window.marky.onAgentSubject((subject) => {
        setAgentSubject(subject)
        changeAgentOpen(true)
      }),
    [changeAgentOpen]
  )
  // Marking a part of a PDF page to ask about, from the panel's button; Alt+drag needs no button.
  const [pickingRegion, setPickingRegion] = useState(false)
  const pickRegion = useCallback(() => setPickingRegion(true), [])
  const stopPickingRegion = useCallback(() => setPickingRegion(false), [])
  useEffect(() => stopPickingRegion, [pdf?.path, stopPickingRegion])
  const goToPdfPage = useCallback((page: number) => pdfNavRef.current?.go(page), [])
  const lastSideRef = useRef<SidebarView | null>(null)
  const side = sidebarView(
    sidebarTabs(folder, headings, highlights.list, pdf !== null, pdfComments),
    sidebarTab,
    headings,
    lastSideRef.current
  )
  if (headings !== UNREAD_HEADINGS) lastSideRef.current = side
  const selectRailTab = (tab: SidebarTab): void => {
    if (focus.on) setSidebarTab(tab)
    else if (showSidebar && tab === side.current) setSidebarOpen(false)
    else {
      setSidebarTab(tab)
      setSidebarOpen(true)
    }
  }

  useEffect(() => {
    if (settingsOpen || !settingsTabRef.current) return
    settingsTabRef.current = false
    if (!hasDocument) window.marky.closeSelfTab()
  }, [settingsOpen, hasDocument])
  const zoom = DOCUMENT_ZOOM_STEPS[zoomIndex]
  // What the reader sees; only the step is saved.
  const shownZoom = (pdf && pdfAreaZoom) ?? zoom
  const placeInFile = useCallback((): ReadingPosition | null => {
    const scroller = scrollRef.current
    if (!scroller) return null
    return {
      zoom,
      scrollTop: unfoldedTop(articleRef.current, scroller.scrollTop),
      scrollLeft: scroller.scrollLeft,
      end: scrollEnd(scroller, articleRef.current)
    }
  }, [zoom])
  /** From the outline: back returns to the place left. PDFs and pages remember it themselves. */
  const goToHeading = useCallback(
    (id: string) => {
      const position = file && placeInFile()
      if (position) window.marky.rememberPlace(file.path, position)
      scrollToHeading(id)
    },
    [file, placeInFile, scrollToHeading]
  )
  const saveReadingScroll = useCallback(
    (position: ReadingPosition) => {
      if (file) window.marky.saveReadingPosition(file.path, position)
    },
    [file]
  )
  useReadingScroll({
    scrollRef,
    contentRef: articleRef,
    documentKey: file?.path ?? null,
    initialPosition: file?.position,
    initialAnchor: file?.hash,
    zoom,
    onChange: saveReadingScroll
  })
  // Opened by a link to a place in it, or by back, forward or a bookmark: that line glows.
  useEffect(() => {
    if (file && scrollRef.current && (file.hash || file.arrived)) {
      const scroller = scrollRef.current
      markLanding(scroller, () => placeOfArrival(scroller, file))
    }
    return cancelLanding
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each opening, not each save
  }, [file?.position])
  const markdownHeadingId = useActiveHeading({
    articleRef,
    scrollRef,
    documentKey: file?.path ?? null,
    headings,
    zoom,
    suspended: settingsOpen
  })
  useTextCover(articleRef, file)
  // A PDF's current outline entry follows the page being read.
  const activeHeadingId = pdf
    ? activeOutlineId(pdfNavRef.current?.pages ?? new Map(), pdfPage)
    : markdownHeadingId
  const currentHeadingId = htmlPage ? page.headingId : activeHeadingId
  const bookmarkLabelRef = useRef('')
  bookmarkLabelRef.current = headings.find((h) => h.id === currentHeadingId)?.text ?? ''
  const currentSection = useCallback(() => bookmarkLabelRef.current, [])
  // Ctrl+D, the toolbar button and the context menu: bookmark this spot, or un-bookmark it.
  const toggleBookmarkHere = useCallback(
    (page?: number) => {
      if (!(file || pdf || htmlPage) || settingsOpen) return
      void window.marky.toggleBookmark(bookmarkLabelRef.current, page).then((result) => {
        if (result !== 'added' || inFocusMode()) return
        setSidebarTab('bookmarks')
        setSidebarOpen(true)
      })
    },
    [file, pdf, htmlPage, settingsOpen]
  )
  useEffect(() => window.marky.onBookmarkAddRequest(toggleBookmarkHere), [toggleBookmarkHere])
  // Filled bookmark button while the reader is at a bookmarked spot.
  const [bookmarkedHere, setBookmarkedHere] = useState(false)
  useEffect(() => window.marky.onBookmarkHere(setBookmarkedHere), [])
  // The open file was deleted or moved: the reader keeps the copy on screen, with a note.
  const [fileMissing, setFileMissing] = useState(false)
  useEffect(() => window.marky.onFileMissing(setFileMissing), [])
  const openPath = pdf?.path ?? file?.path ?? html?.path
  useEffect(() => setFileMissing(false), [openPath])
  const bookmarkPath = pdf?.path ?? file?.path ?? (htmlPage ? html?.path : undefined)
  useEffect(() => {
    if (bookmarkPath) void window.marky.bookmarkHere().then(setBookmarkedHere)
    else setBookmarkedHere(false)
  }, [bookmarkPath])
  const changeZoom = useCallback(
    (action: ZoomAction) => {
      // Fitted to a part of a page, a PDF can be larger than the last step.
      if (action === 'in' && pdfAreaZoom && pdfAreaZoom >= DOCUMENT_ZOOM_STEPS.at(-1)!) return
      setPdfAreaZoom(null)
      setZoomIndex((index) =>
        // Ctrl+0 goes back to the zoom chosen in settings, not always 100%.
        action === 'reset'
          ? DOCUMENT_ZOOM_STEPS.indexOf(defaultZoomRef.current)
          : nextZoomIndex(pdfAreaZoom ?? DOCUMENT_ZOOM_STEPS[index], action)
      )
    },
    [pdfAreaZoom]
  )

  useEffect(() => {
    return window.marky.onDocumentZoom((action) => {
      if (hasDocument && !settingsOpen && !mediaPreview && !quickOpen) changeZoom(action)
    })
  }, [hasDocument, settingsOpen, mediaPreview, quickOpen, changeZoom])

  // Ctrl + wheel (a trackpad pinch arrives the same way) zooms the document, a step at a time.
  useEffect(() => {
    let last = 0
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey || !hasDocument || settingsOpen || mediaPreview || quickOpen) return
      event.preventDefault()
      const now = performance.now()
      if (event.deltaY === 0 || now - last < 90) return
      last = now
      changeZoom(event.deltaY < 0 ? 'in' : 'out')
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => window.removeEventListener('wheel', onWheel)
  }, [hasDocument, settingsOpen, mediaPreview, quickOpen, changeZoom])

  useEffect(() => {
    const state = {
      zoom,
      hasHeadings: Boolean((file || pdf || htmlPage) && headings.length),
      hasFolder: folder !== null,
      sidebarOpen: showSidebar && !focus.on,
      settingsOpen,
      pdfSpread: Boolean(pdf) && pdfSpread
    }
    // Report after this page has drawn the change: the Windows tab bar follows the
    // sidebar from this report and, being light, would otherwise redraw first.
    // The timer covers a hidden tab, where animation frames do not run.
    let sent = false
    const send = (): void => {
      if (sent) return
      sent = true
      window.marky.updateDocumentView(state)
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(send)
    })
    const timer = setTimeout(send, 100)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [
    zoom,
    file,
    pdf,
    htmlPage,
    headings.length,
    folder,
    showSidebar,
    focus.on,
    settingsOpen,
    pdfSpread
  ])

  useEffect(() => {
    const offSelectAll = window.marky.onDocumentSelectAll(() => {
      const editable = document.activeElement
      if (editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement) {
        editable.select()
        return
      }
      const article = scrollRef.current?.querySelector('article')
      if (!article) return
      const content = article.querySelector('.pdf-text-layer') ?? article
      const range = document.createRange()
      range.selectNodeContents(content)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    })
    const offOpenAnchor = window.marky.onDocumentOpenAnchor((hash) => {
      try {
        scrollToHeading(decodeURIComponent(hash.slice(1)))
      } catch {
        // An invalid fragment cannot identify a heading.
      }
    })
    return () => {
      offSelectAll()
      offOpenAnchor()
    }
  }, [scrollToHeading])

  const onDocumentContextMenu = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (!file && !pdf) return // HTML uses the guest's native context-menu event.
    e.preventDefault()
    const article = e.currentTarget.querySelector('article')
    const selection = window.getSelection()
    const selectionText =
      article &&
      selection &&
      article.contains(selection.anchorNode) &&
      article.contains(selection.focusNode)
        ? selection.toString()
        : ''
    const anchor = e.target instanceof Element ? e.target.closest('a[href]') : null
    const link = linkAt(e.target, e.clientX, e.clientY)?.link
    // In a spread, the bookmark item marks the page that was clicked.
    const page =
      e.target instanceof Element ? e.target.closest<HTMLElement>('[data-pdf-page]') : null
    window.marky.showContextMenu({
      type: 'document',
      selectionText,
      cleanText: pdf && selectionText ? cleanSelection() : undefined,
      href: anchor?.getAttribute('href') ?? (link && 'url' in link ? link.url : undefined),
      pdfSpread: pdf ? pdfSpread : undefined,
      pdfContinuous: pdf ? pdfContinuous : undefined,
      pdfZoomed: pdf ? pdfAreaZoom !== null : undefined,
      pdfPage: pdf && page ? Number(page.dataset.pdfPage) : undefined,
      highlight: file || pdf ? highlights.menuState(e.clientX, e.clientY) : undefined,
      folds: foldMenuState(articleRef.current, e.target),
      table: file ? clickedTable(e.target) : undefined
    })
  }

  const onDocumentLink = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (!file || event.button === 2) return
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (!anchor || !(articleRef.current?.contains(anchor) || anchor.closest('[data-link-card]')))
      return
    event.preventDefault()
    // Save before dispatch so a click immediately after scrolling/zooming captures this visit.
    const position = placeInFile()
    if (position) {
      window.marky.saveReadingPosition(file.path, position)
      if (articleRef.current) leaveBy(file.path, position, linkNumber(articleRef.current, anchor))
    }
    void window.marky.openDocumentLink(anchor.getAttribute('href') ?? '')
  }

  return (
    <div
      // Windows: the sidebar sits on the title bar's color and the document is a card beside it.
      className={`app-surface relative flex h-screen text-ink ${window.marky.tabbed ? 'bg-chrome' : 'bg-canvas'}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div
        className="flex h-full min-w-0 flex-1"
        style={{ visibility: settingsOpen ? 'hidden' : undefined }}
        aria-hidden={settingsOpen}
      >
        {rail && (
          <SidebarRail
            tabs={side.tabs}
            current={side.current}
            open={showSidebar || focus.on}
            onSelect={selectRailTab}
            style={focus.rail}
          />
        )}
        {hasSidebarContent && (
          <div
            // Slides inside this view only: the Windows tab bar does not follow the sidebar.
            // Anchored right, so the sidebar slides with the edge rather than being uncovered.
            className="flex shrink-0 justify-end overflow-hidden"
            // Hidden once closed, so its buttons leave the tab order.
            style={{
              width: showSidebar ? sidebarWidth : 0,
              visibility: showSidebar ? undefined : 'hidden',
              transition: sidebarSlide ? SLIDE : undefined,
              ...focus.sidebar
            }}
            onTransitionEnd={(e) => e.target === e.currentTarget && endSidebarSlide()}
          >
            <div className="shrink-0" style={{ width: sidebarWidth }}>
              <Sidebar
                headings={headings}
                highlights={highlights.list}
                onHighlight={highlights.jumpTo}
                onPagesSlot={setPagesSlot}
                onCommentsSlot={setCommentsSlot}
                folder={folder}
                currentPath={pdf?.path ?? html?.path ?? file?.path ?? null}
                tabs={side.tabs}
                current={side.current}
                onTabChange={setSidebarTab}
                onPickFolder={() => void chooseFolder()}
                onCloseFolder={closeFolder}
                onOpenFile={openFolderFile}
                activeHeadingId={currentHeadingId}
                onSelect={goToHeading}
                onToggle={toggleSidebar}
                isMac={isMac}
                width={sidebarWidth}
                onWidthChange={setSidebarWidth}
              />
            </div>
          </div>
        )}

        <div
          className={`relative flex min-w-0 flex-1 flex-col ${
            // A card on the gray chrome, running up into the tab bar's band and stopping short
            // of the window's bottom. Its classes must not change with the panels: that
            // restyles every element of a PDF.
            window.marky.tabbed ? 'mb-1.5 overflow-hidden rounded-b-xl bg-canvas' : ''
          }`}
          style={focus.document}
        >
          {/* Windows home screen: theme and settings live in the tab bar's ··· menu, so no toolbar. */}
          {(hasDocument || !window.marky.tabbed) && (
            <Toolbar
              title={hasDocument ? title : ''}
              showDivider={hasDocument}
              dark={theme.dark}
              isMac={isMac}
              onToggleTheme={toggleTheme}
              showSidebarToggle={(!showSidebar || focus.on) && hasSidebarContent}
              reserveLeftInset={!showSidebar || focus.on}
              onToggleSidebar={toggleSidebar}
              navigation={navigation}
              onNavigate={
                hasDocument
                  ? (direction) => void window.marky.navigateDocument(direction)
                  : undefined
              }
              zoom={hasDocument ? shownZoom : undefined}
              canZoomOut={shownZoom > DOCUMENT_ZOOM_STEPS[0]}
              canZoomIn={shownZoom < DOCUMENT_ZOOM_STEPS.at(-1)!}
              onZoom={changeZoom}
              onFind={hasDocument ? search.openSearch : undefined}
              onBookmark={file || pdf || htmlPage ? () => toggleBookmarkHere() : undefined}
              bookmarked={bookmarkedHere}
              onToggleAgent={hasDocument ? toggleAgent : undefined}
              agentOpen={showAgent}
              findOpen={search.isOpen}
              onProgressSlot={setProgressSlot}
              settingsOpen={false}
              onToggleSettings={() =>
                window.marky.tabbed && !settingsOpen
                  ? window.marky.requestSettings()
                  : setSettingsOpen((open) => !open)
              }
            />
          )}

          {hasDocument && fileMissing && !settingsOpen && (
            <p role="status" className="file-missing-note">
              {t('viewer.fileMissing')}
            </p>
          )}

          <OutputProgressNote />

          {hasDocument && search.isOpen && (
            <div
              className="absolute right-3 top-12 z-20 w-[24.5rem] max-w-[calc(100%-24px)]"
              style={focus.search}
            >
              <DocumentSearchBar
                query={search.query}
                activeIndex={search.activeIndex}
                total={search.total}
                focusRequest={search.focusRequest}
                pending={search.pending}
                failed={search.failed}
                wholeWord={!html}
                onQueryChange={search.updateQuery}
                onMove={search.move}
                listMatches={search.listMatches}
                onSelect={search.goTo}
                onClose={search.closeSearch}
              />
            </div>
          )}

          {file?.code && (
            <GoToLine
              key={file.path}
              articleRef={articleRef}
              suspended={settingsOpen || mediaPreview !== null || quickOpen !== null}
              searchOpen={search.isOpen}
              closeSearch={closeSearch}
            />
          )}

          <div
            ref={scrollRef}
            tabIndex={-1}
            onContextMenu={onDocumentContextMenu}
            onClick={onDocumentLink}
            onAuxClick={onDocumentLink}
            className={`relative min-h-0 flex-1 outline-none ${pdf || html || !file ? 'overflow-hidden' : 'overflow-y-auto'}`}
          >
            <Suspense fallback={<DocumentSkeleton />}>
              {pdf ? (
                <PdfView
                  key={pdf.path}
                  data={pdf.data}
                  path={pdf.path}
                  initialPosition={pdf.position}
                  arrived={pdf.arrived}
                  goTo={pdfGoTo}
                  pagesSlot={pagesSlot}
                  commentsSlot={commentsSlot}
                  onComments={setPdfComments}
                  progressSlot={progressSlot}
                  progress={settings.readingProgress}
                  savedPassword={pdf.password}
                  zoom={zoom}
                  areaZoom={pdfAreaZoom}
                  onAreaZoom={setPdfAreaZoom}
                  spread={pdfSpread}
                  onSpreadChange={changeSpread}
                  continuous={pdfContinuous}
                  onContinuousChange={changeContinuous}
                  fit={pdfFit}
                  onFitChange={changeFit}
                  crop={pdfCrop}
                  onCropChange={changeCrop}
                  invert={pdfInvert}
                  onInvertChange={changeInvert}
                  suspended={settingsOpen}
                  onSearchChange={handleEmbeddedSearchChange}
                  onOutline={handlePdfOutline}
                  docRef={pdfDocRef}
                  onPageChange={setPdfPage}
                />
              ) : html?.image ? (
                <ImageView
                  key={html.path}
                  path={html.path}
                  data={html.image.data}
                  siblings={html.image.siblings}
                  zoom={zoom}
                />
              ) : html?.locked ? (
                <PdfPassword
                  key={html.path}
                  wrong={html.locked.wrong}
                  onSubmit={(password) => window.marky.unlockDocument(html.path, password)}
                />
              ) : html ? (
                <HtmlView
                  key={html.path}
                  url={html.url}
                  path={html.path}
                  zoom={zoom}
                  suspended={settingsOpen}
                  onSearchChange={handleEmbeddedSearchChange}
                  menuState={highlights.pageMenuState}
                />
              ) : file ? (
                <MarkdownView
                  key={file.path}
                  source={file.content}
                  articleRef={articleRef}
                  onHeadings={handleHeadings}
                  zoom={zoom}
                  readingWidth={settings.readingWidth}
                  lineSpacing={settings.lineSpacing}
                  readingFont={settings.readingFont}
                  textAlignment={settings.textAlignment}
                  baseUrl={file.baseUrl}
                  codeFile={file.code}
                  onPreview={openMediaPreview}
                  foldPath={file.path}
                />
              ) : (
                <EmptyState invert={pdfInvert} />
              )}
            </Suspense>
            {file && !settingsOpen && (
              <Suspense fallback={null}>
                <MarkdownLinks
                  articleRef={articleRef}
                  areaRef={scrollRef}
                  source={file.content}
                  baseUrl={file.baseUrl}
                  zoom={zoom}
                  style={settings}
                />
              </Suspense>
            )}

            {file && progressSlot && settings.readingProgress !== 'off' && (
              <TextProgress
                key={file.path}
                articleRef={articleRef}
                scrollRef={scrollRef}
                slot={progressSlot}
                mode={settings.readingProgress}
              />
            )}
            {pdf && !settingsOpen && (
              <RegionPicker
                key={pdf.path}
                armed={pickingRegion}
                onDisarm={stopPickingRegion}
                onPick={(subject) => {
                  setAgentSubject(subject)
                  changeAgentOpen(true)
                }}
              />
            )}

            {dragging && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center border-2 border-dashed border-muted bg-canvas/80 text-ui-body font-medium text-ink">
                {t('viewer.dropHere')}
              </div>
            )}
          </div>

          {file && (
            <ChangeMarks
              key={file.path}
              path={file.path}
              content={file.content}
              zoom={zoom}
              articleRef={articleRef}
              scrollRef={scrollRef}
              suspended={settingsOpen || mediaPreview !== null || quickOpen !== null}
            />
          )}
        </div>

        {hasDocument && (
          <div
            // Anchored left, so the panel moves with the document's edge as it slides out past
            // the window's; anchored right it would stay put while the document covered it.
            className="flex shrink-0 overflow-hidden"
            // Hidden once closed, so its controls leave the tab order.
            style={{
              width: showAgent ? panelWidth : 0,
              visibility: showAgent ? undefined : 'hidden',
              transition: agentSlide ? SLIDE : undefined,
              ...focus.agent
            }}
            onTransitionEnd={(e) => e.target === e.currentTarget && endAgentSlide()}
          >
            <div className="relative shrink-0" style={{ width: panelWidth }}>
              <AgentPanel
                key={pdf?.path ?? html?.path ?? file?.path}
                subject={agentSubject}
                onSubjectDone={clearAgentSubject}
                section={currentSection}
                folder={folder}
                onPage={pdf ? goToPdfPage : undefined}
                onPickRegion={pdf ? pickRegion : undefined}
              />
              <ResizeEdge side="right" onDrag={resizeAgent} />
            </div>
          </div>
        )}
      </div>

      {settingsOpen && (
        <div className="absolute inset-0 flex flex-col">
          <Toolbar
            title={t('settings.title')}
            showDivider={false}
            dark={theme.dark}
            isMac={isMac}
            onToggleTheme={toggleTheme}
            showSidebarToggle={false}
            reserveLeftInset
            onToggleSidebar={toggleSidebar}
            canZoomOut={false}
            canZoomIn={false}
            onZoom={changeZoom}
            settingsOpen
            onToggleSettings={() => setSettingsOpen(false)}
          />
          <Suspense fallback={null}>
            {/* Not before the saved settings arrive, or the controls flash their defaults. */}
            {settings !== DEFAULT_SETTINGS && (
              <SettingsPage
                settings={settings}
                dark={theme.dark}
                sidebarOpen={sidebarOpen}
                onChange={async (patch) => applySettings(await window.marky.updateSettings(patch))}
                onReset={async () => {
                  const restored = await window.marky.resetSettings()
                  if (restored) applySettings(restored)
                }}
                onSidebarChange={setSidebarOpen}
                onClose={() => setSettingsOpen(false)}
              />
            )}
          </Suspense>
        </div>
      )}
      <TooltipHost />
      <FocusHint />
      <Suspense fallback={null}>
        {mediaPreview && <MediaPreview {...mediaPreview} onClose={closeMediaPreview} />}
        {quickOpen && <QuickOpen {...quickOpen} onClose={closeQuickOpen} />}
      </Suspense>
      {documentInfo}
    </div>
  )
}
