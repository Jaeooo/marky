import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentSubject } from '../../../shared/agent'
import { boxBetween, MIN_REGION, pageRegion, type Box } from '../pdf/page-region'
import { regionPicture } from '../pdf/region-picture'

const NOTE =
  'pointer-events-none absolute left-1/2 top-12 z-20 -translate-x-1/2 rounded-full bg-ink px-3 py-1 text-ui-caption text-canvas shadow-lg'

interface Drag {
  bounds: Box
  start: [number, number]
  /** Began beside the pages. */
  outside: boolean
  box: Box
}

const pdfPages = (): NodeListOf<HTMLElement> =>
  document.querySelectorAll<HTMLElement>('[data-pdf-page]')

/** Where a region can reach: across all the pages, as far as they show. */
function pagesArea(): Box | null {
  const pages = [...pdfPages()]
  let scroller = pages[0]?.parentElement
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY))
    scroller = scroller.parentElement
  if (!scroller) return null
  const view = scroller.getBoundingClientRect()
  const at = pages.map((page) => page.getBoundingClientRect())
  return {
    left: Math.max(view.left, Math.min(...at.map((r) => r.left))),
    top: Math.max(view.top, Math.min(...at.map((r) => r.top))),
    right: Math.min(view.right, Math.max(...at.map((r) => r.right))),
    bottom: Math.min(view.bottom, Math.max(...at.map((r) => r.bottom)))
  }
}

/**
 * Marks a part of the PDF pages on screen to ask about: by dragging with Alt held, or once after
 * `armed` is set. From the menu, the part is copied as a picture instead. Covers the document
 * meanwhile, so the drag selects no text.
 */
export default function RegionPicker({
  armed,
  onDisarm,
  onPick
}: {
  armed: boolean
  onDisarm: () => void
  onPick: (subject: AgentSubject) => void
}): JSX.Element | null {
  const { t } = useTranslation()
  const [alt, setAlt] = useState(false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const cover = useRef<HTMLDivElement>(null)
  const [copying, setCopying] = useState(false)
  const [note, setNote] = useState<'copyingRegion' | 'copiedRegion' | 'copyRegionFailed'>()
  const lastCopy = useRef(0)
  const active = armed || copying || alt || drag !== null

  // The menu and the panel's button: what was chosen last counts.
  useEffect(
    () =>
      window.marky.onPdfCopyRegion(() => {
        onDisarm()
        setNote(undefined)
        setCopying(true)
      }),
    [onDisarm]
  )
  useEffect(() => {
    if (armed) setCopying(false)
  }, [armed])

  useEffect(() => {
    // Pointer events tell of Alt too, when the keys go to the tab bar's page. With Ctrl it
    // is AltGr, a typing key.
    const track = (e: KeyboardEvent | globalThis.PointerEvent): void =>
      setAlt(e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey)
    const blur = (): void => {
      setAlt(false)
      setDrag(null)
    }
    window.addEventListener('keydown', track)
    window.addEventListener('keyup', track)
    window.addEventListener('pointermove', track)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', track)
      window.removeEventListener('keyup', track)
      window.removeEventListener('pointermove', track)
      window.removeEventListener('blur', blur)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setDrag(null)
        setAlt(false)
        setCopying(false)
        onDisarm()
      }
    }
    // Released by itself, Alt would move the keys to the window's menu on Windows.
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
    }
  }, [active, onDisarm])

  if (!active)
    return note ? (
      <p
        key={note}
        role="status"
        className={`${NOTE} ${note === 'copyingRegion' ? 'late-note' : 'passing-note'}`}
        onAnimationEnd={() => note !== 'copyingRegion' && setNote(undefined)}
      >
        {t(`viewer.${note}`)}
      </p>
    ) : null

  const disarm = (): void => {
    setCopying(false)
    onDisarm()
  }
  const copy = async (box: Box): Promise<void> => {
    const turn = ++lastCopy.current
    setNote('copyingRegion')
    let copied = false
    try {
      const png = await regionPicture(pdfPages(), box)
      // A later copy is not replaced by a slower one before it.
      if (turn !== lastCopy.current) return
      if (!png) return setNote(undefined)
      copied = await window.marky.copyPicture(png)
    } catch {
      // The file closed or changed meanwhile, or the page cannot be drawn.
    }
    if (turn === lastCopy.current) setNote(copied ? 'copiedRegion' : 'copyRegionFailed')
  }

  const down = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    const { clientX: x, clientY: y } = e
    const bounds = pagesArea()
    if (!bounds) return disarm()
    const outside = x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom
    // To copy, a drag may come in from beside the page, to get all of its edge.
    if (outside && !copying) return disarm()
    e.currentTarget.setPointerCapture(e.pointerId)
    const start: [number, number] = [x, y]
    setDrag({ bounds, start, outside, box: boxBetween(start, start, bounds) })
  }
  const move = (e: PointerEvent): void => {
    if (!drag) return
    setDrag({ ...drag, box: boxBetween(drag.start, [e.clientX, e.clientY], drag.bounds) })
  }
  const up = (): void => {
    if (!drag) return
    const { box } = drag
    setDrag(null)
    if (box.right - box.left < MIN_REGION || box.bottom - box.top < MIN_REGION) {
      if (drag.outside) disarm()
      return
    }
    if (copying) {
      disarm()
      void copy(box)
      return
    }
    const subject = pageRegion(pdfPages(), box)
    onDisarm()
    if (subject) onPick(subject)
  }
  const origin = cover.current?.getBoundingClientRect()

  return (
    <div
      ref={cover}
      className="absolute inset-0 z-20 cursor-crosshair touch-none overflow-hidden"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
    >
      {(armed || copying) && !drag && (
        <p className={NOTE}>{t(copying ? 'viewer.copyRegionHint' : 'agent.regionHint')}</p>
      )}
      {drag && origin && (
        <div
          // The shadow dims everything but the region.
          className="absolute rounded-sm border border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]"
          style={{
            left: drag.box.left - origin.left,
            top: drag.box.top - origin.top,
            width: drag.box.right - drag.box.left,
            height: drag.box.bottom - drag.box.top
          }}
          data-region
        />
      )}
    </div>
  )
}
