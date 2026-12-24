import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type RefObject
} from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { FileInfo } from '../../../shared/document-info'
import type { PdfInfo } from './pdf-info'

const DocumentInfo = lazy(() => import('../components/DocumentInfo'))

/** The window waits this long for the PDF's own facts, so that it opens with them in it. */
const PDF_WAIT_MS = 300

interface Options {
  /** The open document; none while it is hidden behind something else. */
  path: string | undefined
  /** Markdown, text and code: the text as it is shown. */
  source: string | undefined
  headings: number
  pdfRef: MutableRefObject<PDFDocumentProxy | null>
  viewRef: RefObject<HTMLElement>
}

interface Shown {
  file: FileInfo
  pdf: PdfInfo | null
  trigger: HTMLElement | null
}

/** The document information window: opened and closed by the menus; it goes with its document. */
export function useDocumentInfo(options: Options): JSX.Element | null {
  const { path, source, headings, viewRef } = options
  const [shown, setShown] = useState<Shown | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const shownRef = useRef(shown)
  shownRef.current = shown
  const close = useCallback(() => setShown(null), [])
  useEffect(close, [path, close])

  useEffect(
    () =>
      window.marky.onDocumentInfo(async () => {
        const { path, pdfRef } = optionsRef.current
        if (shownRef.current || !path) return close()
        const trigger =
          document.activeElement instanceof HTMLElement ? document.activeElement : null
        const doc = pdfRef.current
        const reading = doc
          ? import('./pdf-info').then(({ readPdfInfo }) => readPdfInfo(doc)).catch(() => null)
          : null
        const [file, pdf] = await Promise.all([
          window.marky.getFileInfo(),
          reading &&
            Promise.race([
              reading,
              new Promise<null>((resolve) => setTimeout(() => resolve(null), PDF_WAIT_MS))
            ])
        ])
        if (!file || file.path !== optionsRef.current.path) return
        setShown({ file, pdf, trigger })
        if (!reading || pdf) return
        // A busy document: its part comes below what is there already.
        const late = await reading
        setShown((now) => (now?.file === file ? { ...now, pdf: late } : now))
      }),
    [close]
  )

  if (!shown || shown.file.path !== path) return null
  return (
    <Suspense fallback={null}>
      <DocumentInfo
        {...shown}
        source={source}
        headings={headings}
        viewRef={viewRef}
        onClose={close}
      />
    </Suspense>
  )
}
