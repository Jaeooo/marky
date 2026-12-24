import { useEffect, useRef, useState } from 'react'
import type { OutputDocument, OutputPdf, OutputText } from '../../../shared/document-output'
import MarkdownView from '../components/MarkdownView'
import { preparePdfSheets } from './pdf-sheets'
import { prepareOutputDocument } from './prepare-document'
import { loadReadingFont } from '../reading/reading-font'
import './print.css'

/** With its font, so that the first layout is the one that is paginated. */
async function loadOutputDocument(): Promise<OutputDocument> {
  const document = await window.marky.getOutputDocument()
  if ('source' in document) await loadReadingFont(document.readingFont, document.source)
  return document
}

export default function PrintDocument(): JSX.Element {
  const [payload, setPayload] = useState<OutputDocument | null>(null)
  useEffect(() => {
    let cancelled = false
    void loadOutputDocument().then(
      (document) => {
        if (!cancelled) {
          window.document.title = document.title
          setPayload(document)
        }
      },
      (error) => {
        if (!cancelled) window.marky.outputReady(String(error))
      }
    )
    return () => {
      cancelled = true
    }
  }, [])

  if (!payload) return <></>
  return 'data' in payload ? <PrintPdf pdf={payload} /> : <PrintText text={payload} />
}

/** Tells main when the prepared content can be printed, or why it cannot. */
function prepare(run: (signal: AbortSignal) => Promise<void>): () => void {
  const controller = new AbortController()
  void run(controller.signal).then(
    () => {
      if (!controller.signal.aborted) window.marky.outputReady()
    },
    (error) => {
      if (!controller.signal.aborted)
        window.marky.outputReady(error instanceof Error ? error.message : String(error))
    }
  )
  return () => controller.abort()
}

function PrintPdf({ pdf }: { pdf: OutputPdf }): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      prepare((signal) =>
        preparePdfSheets(rootRef.current!, pdf, signal, window.marky.reportOutputProgress)
      ),
    [pdf]
  )
  return <div ref={rootRef} />
}

function PrintText({ text }: { text: OutputText }): JSX.Element {
  const articleRef = useRef<HTMLElement>(null)
  useEffect(() => prepare((signal) => prepareOutputDocument(articleRef.current!, signal)), [text])
  return (
    <MarkdownView
      source={text.source}
      articleRef={articleRef}
      zoom={1}
      readingWidth="standard"
      lineSpacing={text.lineSpacing}
      readingFont={text.readingFont}
      textAlignment={text.textAlignment}
      baseUrl={text.baseUrl}
      codeTools={false}
    />
  )
}
