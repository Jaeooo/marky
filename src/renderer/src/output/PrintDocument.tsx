import { useEffect, useRef, useState } from 'react'
import type { OutputDocument } from '../../../shared/document-output'
import MarkdownView from '../components/MarkdownView'
import { prepareOutputDocument } from './prepare-document'
import './print.css'

export default function PrintDocument(): JSX.Element {
  const [payload, setPayload] = useState<OutputDocument | null>(null)
  const articleRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let cancelled = false
    void window.marky.getOutputDocument().then(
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
      baseUrl={payload.baseUrl}
      codeTools={false}
    />
  ) : (
    <></>
  )
}
