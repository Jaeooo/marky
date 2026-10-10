import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from './ui'

interface Props {
  data: Uint8Array
  zoom: number
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PdfDocument = any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PdfPage = any

export default function PdfView({ data, zoom }: Props): JSX.Element {
  const { t } = useTranslation()
  const [doc, setDoc] = useState<PdfDocument | null>(null)
  const [numPages, setNumPages] = useState(0)
  const [pageNum, setPageNum] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null)

  // Load the document once per file.
  useEffect(() => {
    let cancelled = false
    setDoc(null)
    setError(null)
    setPageNum(1)

    void (async () => {
      const pdfjs = await import('pdfjs-dist')
      const workerUrl = await import('pdfjs-dist/build/pdf.worker.mjs?url')
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default
      try {
        const loaded: PdfDocument = await pdfjs.getDocument({ data: data.slice() }).promise
        if (cancelled) return
        setDoc(loaded)
        setNumPages(loaded.numPages)
      } catch (err) {
        if (!cancelled) setError(String(err))
      }
    })()

    return () => {
      cancelled = true
    }
  }, [data])

  // Render the current page whenever the doc, page, or zoom changes.
  useEffect(() => {
    if (!doc) return
    let cancelled = false

    void (async () => {
      const page: PdfPage = await doc.getPage(pageNum)
      if (cancelled) return
      const viewport = page.getViewport({ scale: zoom * 1.5 })
      const canvas = canvasRef.current
      if (!canvas) return
      canvas.width = viewport.width
      canvas.height = viewport.height
      canvas.style.width = `${viewport.width / 1.5}px`
      canvas.style.height = `${viewport.height / 1.5}px`
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      renderTaskRef.current?.cancel()
      const task = page.render({ canvasContext: ctx, viewport })
      renderTaskRef.current = task
      try {
        await task.promise
      } catch {
        /* superseded by a newer render — ignore */
      }
    })()

    return () => {
      cancelled = true
    }
  }, [doc, pageNum, zoom])

  if (error) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        {t('viewer.pdfFailed', { error })}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-center gap-4 border-b border-zinc-200 bg-zinc-50 px-4 py-1.5 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
        <div className="flex items-center gap-1.5">
          <Button
            size="none"
            className="px-1.5 py-0.5"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((n) => Math.max(1, n - 1))}
          >
            ‹
          </Button>
          <span className="tabular-nums">
            {pageNum} / {numPages || '–'}
          </span>
          <Button
            size="none"
            className="px-1.5 py-0.5"
            disabled={pageNum >= numPages}
            onClick={() => setPageNum((n) => Math.min(numPages, n + 1))}
          >
            ›
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-zinc-100 dark:bg-zinc-900">
        <div className="flex min-h-full justify-center py-6">
          <canvas ref={canvasRef} className="h-fit shadow-md" />
        </div>
      </div>
    </div>
  )
}
