import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { FileInfo } from '../../../shared/document-info'
import { countLines, countText, shortSize, type TextStats } from '../info/details'
import type { PdfInfo } from '../info/pdf-info'
import { collectDocumentText } from '../search/document-text-index'
import { Button, CloseIcon, IconButton } from './ui'
import './DocumentInfo.css'

interface Props {
  file: FileInfo
  pdf: PdfInfo | null
  source?: string
  headings: number
  viewRef: RefObject<HTMLElement>
  trigger: HTMLElement | null
  onClose: () => void
}

type Row = [label: string, value: string | false | null | undefined]

export default function DocumentInfo({
  file,
  pdf,
  source,
  headings,
  viewRef,
  trigger,
  onClose
}: Props): JSX.Element {
  const { t, i18n } = useTranslation()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const pointerStart = useRef<EventTarget | null>(null)
  const [stats, setStats] = useState<TextStats>()
  // Text and code files are one code block; what is around it was added to show them.
  const plain = file.kind === 'text' || file.kind === 'code'
  const raw = plain ? source?.replace(/^.*\n/, '').replace(/\n.*\n$/, '') : source

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    bodyRef.current?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [trigger])

  // A long text takes a moment to count: the window is drawn first.
  useEffect(() => {
    if (raw === undefined) return
    const timer = setTimeout(() => {
      const article = viewRef.current?.querySelector('article')
      setStats(
        countText(plain ? [raw] : article ? collectDocumentText(article).map((s) => s.text) : [])
      )
    }, 50)
    return () => clearTimeout(timer)
  }, [raw, plain, viewRef])

  // Searching needs the keyboard and the document.
  useEffect(() => {
    const offs = [
      window.marky.onDocumentFind(onClose),
      // The menu's Select all means this window's text, not the PDF page behind it.
      window.marky.onDocumentSelectAll(() => {
        if (bodyRef.current) window.getSelection()?.selectAllChildren(bodyRef.current)
      })
    ]
    return () => offs.forEach((off) => off())
  }, [onClose])

  const number = (value: number | undefined): string =>
    value === undefined ? '…' : value.toLocaleString(i18n.language)
  const date = (value: number | Date | null | undefined): string | undefined =>
    value == null
      ? undefined
      : new Date(value).toLocaleString(i18n.language, { dateStyle: 'long', timeStyle: 'short' })

  const fileRows: Row[] = [
    [t('info.name'), file.name],
    [t('info.folder'), file.folder],
    [
      t('info.kind'),
      t(`info.kinds.${file.kind}`) +
        (['code', 'image', 'media', 'sheet'].includes(file.kind) && file.extension
          ? ` (${file.extension})`
          : '')
    ],
    [
      t('info.size'),
      file.size !== undefined &&
        (file.size < 1024
          ? t('info.bytes', { count: file.size, bytes: number(file.size) })
          : t('info.sizeBytes', {
              size: shortSize(file.size, i18n.language),
              bytes: number(file.size)
            }))
    ],
    [t('info.created'), date(file.created)],
    [t('info.changed'), date(file.changed)]
  ]

  const image = file.kind === 'image' ? viewRef.current?.querySelector('img') : null
  const contentRows: Row[] = []
  if (raw !== undefined)
    contentRows.push(
      [t('info.words'), number(stats?.words)],
      [t('info.characters'), number(stats?.characters)],
      [t('info.letters'), number(stats?.letters)],
      [t('info.lines'), file.kind !== 'notebook' && number(countLines(raw))],
      [t('info.headings'), !plain && headings > 0 && number(headings)]
    )
  else if (image?.naturalWidth)
    contentRows.push([
      t('info.imageSize'),
      `${number(image.naturalWidth)} × ${number(image.naturalHeight)} px`
    ])
  else if (pdf) {
    const { width, height, paper } = pdf.size
    const mm = `${number(width)} × ${number(height)} mm`
    const limits = pdf.forbidden.map((name) => t(`info.forbidden.${name}`)).join(', ')
    const protection = [
      file.password && t('info.password'),
      limits && t('info.limits', { limits }),
      pdf.encrypted && !file.password && !limits && t('info.encrypted')
    ].filter(Boolean)
    contentRows.push(
      [t('info.pages'), number(pdf.pages)],
      [
        t('info.pageSize'),
        paper ? `${paper} ${t(width > height ? 'info.landscape' : 'info.portrait')} (${mm})` : mm
      ],
      [t('info.title'), pdf.title],
      [t('info.author'), pdf.author],
      [t('info.subject'), pdf.subject],
      [t('info.keywords'), pdf.keywords],
      [t('info.creator'), pdf.creator],
      [t('info.producer'), pdf.producer !== pdf.creator && pdf.producer],
      [t('info.pdfCreated'), date(pdf.created)],
      [t('info.pdfChanged'), date(pdf.changed)],
      [t('info.protection'), protection.join(' · ') || t('info.unprotected')]
    )
  }

  const group = (title: string, rows: Row[]): JSX.Element => (
    <section aria-label={title}>
      <h3 className="document-info-group">{title}</h3>
      <dl>
        {rows.map(
          ([label, value]) =>
            value && (
              <div key={label} className="document-info-row">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            )
        )}
      </dl>
    </section>
  )

  return createPortal(
    <dialog
      ref={dialogRef}
      className="document-info-overlay"
      aria-labelledby="document-info-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onPointerDown={(event) => {
        pointerStart.current = event.target
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && event.target === pointerStart.current) onClose()
      }}
      // Neither turns or zooms the page behind.
      onKeyDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <div className="document-info">
        <header className="document-info-head">
          <h2 id="document-info-title" className="text-ui-body font-medium">
            {t('menu.documentInfo')}
          </h2>
          <IconButton size="sm" label={t('info.close')} title="Esc" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </header>
        <div ref={bodyRef} tabIndex={-1} className="document-info-body">
          {group(t('info.file'), fileRows)}
          {contentRows.length > 0 &&
            group(t(pdf ? 'info.pdf' : image ? 'info.image' : 'info.content'), contentRows)}
        </div>
        <footer className="document-info-foot">
          <Button size="sm" onClick={() => void navigator.clipboard.writeText(file.path)}>
            {t('context.copyPath')}
          </Button>
          <Button size="sm" onClick={() => window.marky.showInFolder()}>
            {t(
              navigator.platform.toLowerCase().includes('mac')
                ? 'context.showInFinder'
                : 'context.showInFolder'
            )}
          </Button>
        </footer>
      </div>
    </dialog>,
    document.body
  )
}
