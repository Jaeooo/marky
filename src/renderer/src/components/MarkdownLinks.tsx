import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import MarkdownView from './MarkdownView'
import { rehypeLinkFile } from '../markdown/link-file'
import { copyTarget } from '../markdown/link-target'
import type { AppSettings } from '../../../shared/settings'

// As for the links of a PDF (PdfLinks.tsx, PdfLinkCard.tsx).
/** What a card shares with the document's look. */
type Style = Pick<AppSettings, 'lineSpacing' | 'readingFont' | 'textAlignment'>

/** The mouse rests this long on a link before its card shows, in ms. */
const REST_MS = 350
/** Time to move the mouse from the link into the card. */
const LEAVE_MS = 250
const WIDTH = 560
const HEIGHT = 260
const GAP = 6
/** The text is a little smaller than in the document. */
const ZOOM = 0.85

type Target =
  | { kind: 'web'; url: string }
  | { kind: 'here'; article: HTMLElement; note: boolean }
  | { kind: 'file'; source: string; id: string; baseUrl: string }

interface Props {
  articleRef: RefObject<HTMLElement>
  /** The part of the window that scrolls. */
  areaRef: RefObject<HTMLElement>
  source: string
  baseUrl?: string
  zoom: number
  style: Style
}

async function findTarget(
  anchor: Element,
  article: HTMLElement,
  baseUrl: string
): Promise<Target | null> {
  // Back from a footnote to its mark: the reader has just come from there.
  if (anchor.hasAttribute('data-footnote-backref')) return null
  const url = new URL(anchor.getAttribute('href') ?? '', baseUrl)
  if (/^(https?|mailto):$/.test(url.protocol)) {
    const bare = (address: string): string => address.trim().replace(/^mailto:|\/$/g, '')
    // An address that is written out needs no card.
    return bare(anchor.textContent ?? '') === bare(url.href) ? null : { kind: 'web', url: url.href }
  }
  if (url.protocol !== 'file:') return null
  const id = decodeURIComponent(url.hash.slice(1))
  const { href } = url
  url.hash = ''
  if (url.href === new URL(baseUrl).href) {
    // A heading of the document is a link to itself.
    if (!id || anchor.closest('h1, h2, h3, h4, h5, h6')?.id === id) return null
    const copy = copyTarget(article, id)
    return copy && { kind: 'here', ...copy }
  }
  const source = await window.marky.previewDocumentLink(href)
  return source?.trim() ? { kind: 'file', source, id, baseUrl: url.href } : null
}

/** Shows what a link in the Markdown document leads to when the mouse rests on it. */
export default function MarkdownLinks({
  articleRef,
  areaRef,
  source,
  baseUrl,
  zoom,
  style
}: Props): JSX.Element | null {
  const [card, setCard] = useState<{ target: Target; at: DOMRect; area: DOMRect } | null>(null)
  const close = (): void => setCard(null)

  useEffect(() => {
    const area = areaRef.current
    if (!area || !baseUrl) return
    let timer: ReturnType<typeof setTimeout> | undefined
    /** Counts what the mouse did, so that a file read too late shows no card. */
    let turn = 0
    /** The link the mouse is on, or the card. */
    let resting: Element | null = null
    const hide = (): void => {
      turn++
      clearTimeout(timer)
      setCard(null)
    }
    const show = async (anchor: Element, y: number): Promise<void> => {
      const mine = ++turn
      const article = articleRef.current
      const target = article && (await findTarget(anchor, article, baseUrl).catch(() => null))
      if (mine !== turn) return
      // A link can run over two lines: beside the one the mouse is on.
      const lines = Array.from(anchor.getClientRects())
      const at = lines.find((line) => y >= line.top && y <= line.bottom) ?? lines[0]
      setCard(target && at ? { target, at, area: area.getBoundingClientRect() } : null)
    }
    const rest = (over: Element | null, y: number): void => {
      if (over === resting) return
      resting = over
      turn++
      clearTimeout(timer)
      if (over?.matches('[data-link-card]')) return
      timer = setTimeout(over ? () => void show(over, y) : hide, over ? REST_MS : LEAVE_MS)
    }
    const onMove = (e: PointerEvent): void => {
      if (!(e.target instanceof Element)) return
      const inside = e.target.closest('[data-link-card]')
      const anchor = e.buttons ? null : e.target.closest('a[href]')
      rest(inside ?? (anchor && articleRef.current?.contains(anchor) ? anchor : null), e.clientY)
    }
    const onLeave = (): void => rest(null, 0)
    const onDown = (e: PointerEvent): void => {
      if (!(e.target instanceof Element && e.target.closest('[data-link-card]'))) hide()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      // So that it closes only the card, and not focus mode too.
      if (document.querySelector('[data-link-card]')) e.preventDefault()
      hide()
    }
    area.addEventListener('pointermove', onMove)
    area.addEventListener('pointerleave', onLeave)
    area.addEventListener('pointerdown', onDown)
    area.addEventListener('scroll', hide, { passive: true })
    window.addEventListener('keydown', onKey)
    return () => {
      hide()
      area.removeEventListener('pointermove', onMove)
      area.removeEventListener('pointerleave', onLeave)
      area.removeEventListener('pointerdown', onDown)
      area.removeEventListener('scroll', hide)
      window.removeEventListener('keydown', onKey)
    }
  }, [articleRef, areaRef, source, baseUrl, zoom])

  return (
    card && <LinkCard key={`${card.at.x} ${card.at.y}`} {...card} style={style} onFollow={close} />
  )
}

function LinkCard({
  target,
  at,
  area,
  style,
  onFollow
}: {
  target: Target
  /** The link, and the part of the window the card has to stay in. */
  at: DOMRect
  area: DOMRect
  style: Style
  onFollow: () => void
}): JSX.Element {
  const cardRef = useRef<HTMLDivElement>(null)
  const maxWidth = Math.min(WIDTH, area.width - 2 * GAP)

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    if (target.kind === 'here') {
      target.article.style.zoom = String(ZOOM)
      card.replaceChildren(target.article)
    }
    const right = area.right - card.offsetWidth - GAP
    card.style.left = `${Math.max(area.left + GAP, Math.min(at.left, right))}px`
  }, [target, at, area])

  const below = area.bottom - at.bottom > HEIGHT + GAP || at.top - area.top < HEIGHT + GAP
  const side = below ? { top: at.bottom + GAP } : { bottom: window.innerHeight - at.top + GAP }

  if (target.kind === 'web')
    return (
      <div
        ref={cardRef}
        className="pointer-events-none fixed z-20 truncate rounded-control border border-line bg-panel px-2 py-1 text-ui-caption text-muted shadow-md"
        style={{ ...side, maxWidth }}
        aria-hidden="true"
      >
        {target.url}
      </div>
    )
  const note = target.kind === 'here' && target.note
  return (
    <div
      ref={cardRef}
      // Painted inside its own box, so that a file's own HTML cannot cover the window.
      className="fixed z-20 overflow-y-auto overflow-x-hidden overscroll-contain rounded-card border border-control-line bg-canvas shadow-xl outline-none [contain:paint] [&>article]:!max-w-none [&>article]:px-5 [&>article]:py-4 [&>article>:first-child]:mt-0 [&>article>:last-child]:mb-0 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_:is(h1,h2,h3,h4)]:mb-2 [&_p]:my-3 [&_p]:[text-wrap:pretty] [&_pre]:whitespace-pre-wrap [&_pre]:text-ink [&_table]:block [&_table]:overflow-x-auto"
      style={{ ...side, maxWidth, width: note ? 'max-content' : maxWidth, maxHeight: HEIGHT }}
      // A link in the card is followed as one in the document (App.tsx).
      onClick={(e) => e.target instanceof Element && e.target.closest('a[href]') && onFollow()}
      tabIndex={-1}
      aria-hidden="true"
      data-link-card
    >
      {target.kind === 'file' && <LinkedFile {...target} style={style} />}
    </div>
  )
}

function LinkedFile({
  source,
  id,
  baseUrl,
  style
}: {
  source: string
  id: string
  baseUrl: string
  style: Style
}): JSX.Element {
  const articleRef = useRef<HTMLElement>(null)
  const lastPlugin = useMemo(() => rehypeLinkFile(id, baseUrl), [id, baseUrl])
  return (
    <MarkdownView
      source={source}
      articleRef={articleRef}
      zoom={ZOOM}
      readingWidth="standard"
      lineSpacing={style.lineSpacing}
      readingFont={style.readingFont}
      textAlignment={style.textAlignment}
      baseUrl={baseUrl}
      codeTools={false}
      lastPlugin={lastPlugin}
    />
  )
}
