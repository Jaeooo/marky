import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Toolbar from './components/Toolbar'
import EmptyState from './components/EmptyState'
import MarkdownView from './components/MarkdownView'
import PdfView from './components/PdfView'
import HtmlView from './components/HtmlView'
import {
  DEFAULT_DOCUMENT_ZOOM_INDEX,
  DOCUMENT_ZOOM_STEPS,
  type ZoomAction
} from '../../shared/zoom'
import Sidebar, {
  type Heading,
  MIN_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH
} from './components/Sidebar'

const SIDEBAR_PREF_KEY = 'marky.sidebarOpen'
const SIDEBAR_WIDTH_KEY = 'marky.sidebarWidth'
const DEFAULT_SIDEBAR_WIDTH = 224

interface OpenFile {
  path: string
  content: string
}

interface OpenPdf {
  path: string
  data: Uint8Array
}

interface OpenHtml {
  path: string
  url: string
}

function basename(p: string): string {
  return p.split(/[/\\]/).pop() ?? p
}

// macOS uses a hidden-inset title bar, so the strip needs to clear the
// traffic lights. Other platforms keep their native title bar above it.
const isMac = navigator.platform.toLowerCase().includes('mac')

export default function App(): JSX.Element {
  const { t } = useTranslation()
  const [file, setFile] = useState<OpenFile | null>(null)
  const [pdf, setPdf] = useState<OpenPdf | null>(null)
  const [html, setHtml] = useState<OpenHtml | null>(null)
  const [dark, setDark] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [headings, setHeadings] = useState<Heading[]>([])
  const [zoomIndex, setZoomIndex] = useState(DEFAULT_DOCUMENT_ZOOM_INDEX)
  const [sidebarOpen, setSidebarOpen] = useState(() => localStorage.getItem(SIDEBAR_PREF_KEY) !== '0')
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY))
    return saved >= MIN_SIDEBAR_WIDTH && saved <= MAX_SIDEBAR_WIDTH ? saved : DEFAULT_SIDEBAR_WIDTH
  })
  const scrollRef = useRef<HTMLDivElement>(null)

  const applyTheme = useCallback((isDark: boolean) => {
    setDark(isDark)
    document.documentElement.classList.toggle('dark', isDark)
  }, [])

  useEffect(() => {
    void window.marky.getTheme().then(applyTheme)
    return window.marky.onThemeUpdated(applyTheme)
  }, [applyTheme])

  useEffect(() => {
    const offOpened = window.marky.onFileOpened((data) => {
      setZoomIndex(DEFAULT_DOCUMENT_ZOOM_INDEX)
      setFile(data)
      setPdf(null)
      setHtml(null)
      scrollRef.current?.scrollTo({ top: 0 })
    })
    const offChanged = window.marky.onFileChanged((data) => setFile(data))
    const offClosed = window.marky.onFileClosed(() => {
      setFile(null)
      setPdf(null)
      setHtml(null)
      setHeadings([])
    })
    const offPdf = window.marky.onPdfOpened((data) => {
      setZoomIndex(DEFAULT_DOCUMENT_ZOOM_INDEX)
      setPdf(data)
      setFile(null)
      setHtml(null)
      setHeadings([])
    })
    const offHtml = window.marky.onHtmlOpened((data) => {
      setZoomIndex(DEFAULT_DOCUMENT_ZOOM_INDEX)
      setHtml(data)
      setFile(null)
      setPdf(null)
      setHeadings([])
    })
    // Listeners are attached now, so it is safe for main to send a file that
    // was queued by a Finder / CLI launch.
    void window.marky.notifyReady()
    return () => {
      offOpened()
      offChanged()
      offClosed()
      offPdf()
      offHtml()
    }
  }, [])

  useEffect(() => {
    return window.marky.onSidebarToggle(() => setSidebarOpen((v) => !v))
  }, [])

  const title = pdf
    ? basename(pdf.path)
    : html
      ? basename(html.path)
      : file
        ? basename(file.path)
        : 'Marky'

  useEffect(() => {
    document.title = title
  }, [title])

  useEffect(() => {
    localStorage.setItem(SIDEBAR_PREF_KEY, sidebarOpen ? '1' : '0')
  }, [sidebarOpen])

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth))
  }, [sidebarWidth])

  const toggleTheme = useCallback(() => void window.marky.toggleTheme(), [])
  const toggleSidebar = useCallback(() => setSidebarOpen((v) => !v), [])
  const handleHeadings = useCallback((h: Heading[]) => setHeadings(h), [])
  const scrollToHeading = useCallback((id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const dropped = e.dataTransfer.files[0] as (File & { path?: string }) | undefined
    if (dropped?.path) void window.marky.openPath(dropped.path)
  }, [])

  const showSidebar = sidebarOpen && headings.length > 0
  const hasDocument = Boolean(file || pdf || html)
  const zoom = DOCUMENT_ZOOM_STEPS[zoomIndex]
  const changeZoom = useCallback((action: ZoomAction) => {
    setZoomIndex((index) => {
      if (action === 'reset') return DEFAULT_DOCUMENT_ZOOM_INDEX
      return Math.min(
        DOCUMENT_ZOOM_STEPS.length - 1,
        Math.max(0, index + (action === 'in' ? 1 : -1))
      )
    })
  }, [])

  useEffect(() => {
    return window.marky.onDocumentZoom((action) => {
      if (hasDocument) changeZoom(action)
    })
  }, [hasDocument, changeZoom])


  return (
    <div
      className="flex h-screen bg-canvas text-ink"
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {showSidebar && (
        <Sidebar
          headings={headings}
          onSelect={scrollToHeading}
          onToggle={toggleSidebar}
          isMac={isMac}
          width={sidebarWidth}
          onWidthChange={setSidebarWidth}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Toolbar
          title={file || pdf || html ? title : ''}
          showDivider={Boolean(file || pdf || html)}
          dark={dark}
          isMac={isMac}
          onToggleTheme={toggleTheme}
          showSidebarToggle={!showSidebar && headings.length > 0}
          reserveLeftInset={!showSidebar}
          onToggleSidebar={toggleSidebar}
          zoom={hasDocument ? zoom : undefined}
          canZoomOut={zoomIndex > 0}
          canZoomIn={zoomIndex < DOCUMENT_ZOOM_STEPS.length - 1}
          onZoom={changeZoom}
        />

        <div
          ref={scrollRef}
          className={`relative min-h-0 flex-1 ${pdf || html || !file ? 'overflow-hidden' : 'overflow-y-auto'}`}
        >
          {pdf ? (
            <PdfView data={pdf.data} zoom={zoom} />
          ) : html ? (
            <HtmlView url={html.url} zoom={zoom} />
          ) : file ? (
            <MarkdownView source={file.content} onHeadings={handleHeadings} zoom={zoom} />
          ) : (
            <EmptyState />
          )}

          {dragging && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center border-2 border-dashed border-indigo-400 bg-indigo-50/70 text-lg font-medium text-indigo-600 dark:bg-indigo-950/40">
              {t('viewer.dropHere')}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
