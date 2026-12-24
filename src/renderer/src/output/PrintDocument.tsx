import { useEffect, useRef, useState } from 'react'
import type { OutputDocument } from '../../../shared/document-output'
import MarkdownView from '../components/MarkdownView'
import { prepareOutputDocument } from './prepare-document'
import { loadReadingFont } from '../reading/reading-font'
import './print.css'

/** With its font, so that the first layout is the one that is paginated. */
async function loadOutputDocument(): Promise<OutputDocument> {
  const document = await window.marky.getOutputDocument()
  await loadReadingFont(document.readingFont, document.source)
  return document
}

export default function PrintDocument(): JSX.Element {
  const [payload, setPayload] = useState<OutputDocument | null>(null)
  const articleRef = useRef<HTMLElement>(null)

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

  useEffect(() => {
    if (!payload || !articleRef.current) return
    const controller = new AbortController()
    void prepareOutputDocument(articleRef.current, controller.signal).then(
      () => {
        if (!controller.signal.aborted) window.marky.outputReady()
      },
      (error) => {
        if (!controller.signal.aborted) window.marky.outputReady(String(error))
      }
    )
    return () => controller.abort()
  }, [payload])

  return payload ? (
    <MarkdownView
      source={payload.source}
      articleRef={articleRef}
      zoom={1}
      readingWidth="standard"
      lineSpacing={payload.lineSpacing}
      readingFont={payload.readingFont}
      textAlignment={payload.textAlignment}
      baseUrl={payload.baseUrl}
      codeTools={false}
    />
  ) : (
    <></>
  )
}
