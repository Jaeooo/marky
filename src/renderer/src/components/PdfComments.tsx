import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { commentAt, hitOf, placeOn, type CommentHit } from '../pdf/comment-marks'
import { scanComments, type PdfComment } from '../pdf/comments'
import type { BoxOf } from '../pdf/crop'
import { linkAt } from '../pdf/links'
import { pageViewport } from '../pdf/viewport'
import PdfCommentCard from './PdfCommentCard'
import PdfCommentList from './PdfCommentList'

/** As PdfLinks.tsx has them. */
const CLICK_SLACK = 4
const REST_MS = 350
const LEAVE_MS = 250
/** Part of the page left above a comment that the list goes to. */
const ABOVE = 0.08
/** A page that was gone to is in place once its mark has not moved for this many frames. */
const STILL = 8
const GIVE_UP_MS = 5000

const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve))

/** The comments other programs left in a PDF: a card at each mark, and the sidebar's list. */
export default function PdfComments({
  doc,
  labels,
  ready,
  areaRef,
  boxOf,
  slot,
  onFound,
  onGo
}: {
  doc: PDFDocumentProxy | null
  /** The PDF's own names for its pages, if it has any. */
  labels: string[] | null
  /** A page is drawn, so there is time to look for comments in the others. */
  ready: boolean
  areaRef: RefObject<HTMLElement>
  boxOf?: BoxOf
  /** Where the sidebar wants the list; none while it shows something else. */
  slot: HTMLElement | null
  /** Whether there is anything to list. */
  onFound: (found: boolean) => void
  /** `top`: how far down the page, from 0 to 1. */
  onGo: (page: number, top: number) => void
}): JSX.Element {
  const [comments, setComments] = useState<PdfComment[]>([])
  const [card, setCard] = useState<(CommentHit & { area: DOMRect; listed: boolean }) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  /** Counts what was asked to show, so that only the last of it does. */
  const turn = useRef(0)
  const keepCard = (): void => clearTimeout(timer.current)
  const leaveCard = (): void => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCard(null), LEAVE_MS)
  }

  const [drawnDoc, setDrawnDoc] = useState<PDFDocumentProxy | null>(null)
  if (ready && doc !== drawnDoc) setDrawnDoc(doc)
  const scanning = doc !== null && doc === drawnDoc
  const listedRef = useRef(comments)
  listedRef.current = comments
  useEffect(() => {
    if (!doc || !scanning) return
    const stop = new AbortController()
    // After a change on disk the old list stays until the new one is whole.
    const again = listedRef.current.length > 0
    void scanComments(
      doc,
      (found, done) => {
        if (done || !again) setComments(found)
      },
      stop.signal
    )
    return () => stop.abort()
  }, [doc, scanning])
  const found = comments.length > 0
  useEffect(() => {
    if (!found) return
    onFound(true)
    return () => onFound(false)
  }, [found, onFound])

  useEffect(() => {
    const area = areaRef.current
    if (!area) return
    let pressed: [number, number] | undefined
    /** The comment the mouse is on. */
    let resting: string | undefined
    const open = (hit: CommentHit): void =>
      setCard({ ...hit, area: area.getBoundingClientRect(), listed: false })
    const rest = (hit?: CommentHit): void => {
      if (hit?.comment.id === resting) return
      resting = hit?.comment.id
      turn.current++
      clearTimeout(timer.current)
      timer.current = setTimeout(() => (hit ? open(hit) : setCard(null)), hit ? REST_MS : LEAVE_MS)
    }
    const close = (): void => {
      turn.current++
      clearTimeout(timer.current)
      setCard(null)
    }
    // Anything done elsewhere may move the page under the card.
    const onOther = (e: Event): void => {
      if (!(e.target instanceof Element && e.target.closest('[data-comment-card]'))) close()
    }
    const onDown = (e: PointerEvent): void => {
      pressed = [e.clientX, e.clientY]
    }
    const onScroll = (): void => {
      clearTimeout(timer.current)
      setCard(null)
    }
    const onMove = (e: PointerEvent): void => {
      // The card of a link under a mark comes first: PdfLinks.tsx shows it.
      const free = !e.buttons && !linkAt(e.target, e.clientX, e.clientY)
      rest(free ? commentAt(e.target, e.clientX, e.clientY) : undefined)
    }
    const onClick = (e: MouseEvent): void => {
      const mark = e.target instanceof Element && e.target.closest<HTMLElement>('.pdf-comment')
      const hit = mark && hitOf(mark)
      if (!hit) return
      if (
        e.detail &&
        pressed &&
        Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > CLICK_SLACK
      )
        return
      clearTimeout(timer.current)
      open(hit)
    }
    const onOut = ({ relatedTarget }: PointerEvent): void => {
      // Into the card, which has already said so: this event comes after React's.
      if (relatedTarget instanceof Element && relatedTarget.closest('[data-comment-card]'))
        resting = undefined
      else rest()
    }
    area.addEventListener('pointerdown', onDown)
    area.addEventListener('pointerleave', onOut)
    area.addEventListener('scroll', onScroll, { passive: true })
    area.addEventListener('pointermove', onMove)
    area.addEventListener('click', onClick)
    const others = ['pointerdown', 'keydown', 'wheel', 'resize']
    others.forEach((type) => window.addEventListener(type, onOther, { passive: true }))
    return () => {
      close()
      area.removeEventListener('pointerdown', onDown)
      area.removeEventListener('pointerleave', onOut)
      area.removeEventListener('scroll', onScroll)
      area.removeEventListener('pointermove', onMove)
      area.removeEventListener('click', onClick)
      others.forEach((type) => window.removeEventListener(type, onOther))
    }
  }, [doc, areaRef, boxOf])

  /** From the list: goes to the comment, unless it is in view, and opens its card there. */
  const show = async ({ id, page: number, areas }: PdfComment): Promise<void> => {
    const area = areaRef.current
    if (!doc || !area) return
    const mine = ++turn.current
    const view = area.getBoundingClientRect()
    const find = (): CommentHit | undefined => {
      const element = area.querySelector<HTMLElement>(`[data-comment="${CSS.escape(id)}"]`)
      return element ? hitOf(element) : undefined
    }
    let hit = find()
    const inView =
      hit &&
      hit.at.top >= view.top &&
      hit.at.bottom <= view.bottom &&
      hit.at.left >= view.left &&
      hit.at.right <= view.right
    if (!inView) {
      const [page, box] = await Promise.all([doc.getPage(number), boxOf?.(number)])
      if (mine !== turn.current) return
      const [, top] = placeOn(pageViewport(page, 1, box), areas[0])
      onGo(number, Math.max(0, top - ABOVE))
      const start = performance.now()
      for (let still = 0; still < STILL;) {
        await nextFrame()
        if (mine !== turn.current || performance.now() - start > GIVE_UP_MS) return
        const before = hit?.at
        hit = find()
        // Zoomed in, it can be beside the window.
        if (!before) hit?.element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        still = before && hit?.at.top === before.top && hit.at.left === before.left ? still + 1 : 0
      }
    }
    if (hit) setCard({ ...hit, area: view, listed: true })
  }

  // The mark that the list went to is outlined as long as its card is open.
  useEffect(() => {
    if (!card?.listed) return
    card.element.dataset.shown = ''
    return () => {
      delete card.element.dataset.shown
    }
  }, [card])

  return (
    <>
      {card && (
        <PdfCommentCard
          key={card.comment.id}
          comment={card.comment}
          at={card.at}
          area={card.area}
          onEnter={keepCard}
          onLeave={leaveCard}
        />
      )}
      {slot &&
        createPortal(
          <PdfCommentList
            labels={labels}
            comments={comments}
            onSelect={(comment) => void show(comment).catch(() => undefined)}
          />,
          slot
        )}
    </>
  )
}
