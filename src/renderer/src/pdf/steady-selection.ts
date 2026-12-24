const SHEET = 'pdf-selection-sheet'

interface Place {
  piece: Element
  /** Before or after it; none when the point is just above or below its text. */
  side?: 'before' | 'after'
}

/** The text a blank point of a page stands for: that of the closest line. */
function nearestText(layer: Element, x: number, y: number): Place | undefined {
  let best: { piece: Element; rect: DOMRect; dx: number; dy: number } | undefined
  for (const piece of layer.querySelectorAll('span')) {
    if (!piece.textContent?.trim()) continue
    const rect = piece.getBoundingClientRect()
    const dx = Math.max(rect.left - x, x - rect.right, 0)
    const dy = Math.max(rect.top - y, y - rect.bottom, 0)
    // The line first, then the place in it. Pieces of one line differ a little in height.
    if (!best || dy < best.dy - 2 || (dy <= best.dy + 2 && dx < best.dx))
      best = { piece, rect, dx, dy }
  }
  if (!best) return
  const { piece, rect, dx, dy } = best
  if (dx > 0) return { piece, side: x < rect.left ? 'before' : 'after' }
  if (dy <= rect.height) return { piece }
  // Well above or below: all of that line.
  const below = y > rect.bottom
  let edge = piece
  let edgeRect = rect
  for (;;) {
    const next = below ? edge.nextElementSibling : edge.previousElementSibling
    const nextRect = next?.getBoundingClientRect()
    if (!next || !nextRect || next.nodeName !== 'SPAN') break
    const gap = below ? nextRect.left - edgeRect.right : edgeRect.left - nextRect.right
    if (nextRect.top > rect.bottom || nextRect.bottom < rect.top || gap > rect.height * 2) break
    edge = next
    edgeRect = nextRect
  }
  return { piece: edge, side: below ? 'after' : 'before' }
}

/** A place as a point in the DOM. */
function pointAt({ piece, side }: Place, x: number): { node: Node; offset: number } | undefined {
  const text = piece.firstChild
  if (!text) return
  if (side) return { node: text, offset: side === 'before' ? 0 : (text.nodeValue?.length ?? 0) }
  const rect = piece.getBoundingClientRect()
  const caret = document.caretRangeFromPoint(x, rect.top + rect.height / 2)
  return caret ? { node: caret.startContainer, offset: caret.startOffset } : undefined
}

/** The page a point outside all pages is closest to. */
function nearestPage(x: number, y: number): Element | undefined {
  let best: { layer: Element; dx: number; dy: number } | undefined
  for (const layer of document.querySelectorAll('.pdf-text-layer')) {
    if (!layer.firstElementChild) continue
    const rect = layer.getBoundingClientRect()
    const dx = Math.max(rect.left - x, x - rect.right, 0)
    const dy = Math.max(rect.top - y, y - rect.bottom, 0)
    if (!best || dy < best.dy || (dy === best.dy && dx < best.dx)) best = { layer, dx, dy }
  }
  return best?.layer
}

/** The mouse is on the desk around the pages, and not on its scroll bars. */
function onDesk({ target, clientX, clientY }: PointerEvent): boolean {
  const desk = target instanceof Element && target.closest('[data-scroller]')
  const dot = target instanceof HTMLElement && target.matches(`.${SHEET}[style]`)
  if (!desk || (!dot && (target as Element).closest('.pdf-text-layer, button, a, input')))
    return false
  const { left, top } = desk.getBoundingClientRect()
  return clientX < left + desk.clientWidth && clientY < top + desk.clientHeight
}

/**
 * Where a page has no text, Chromium ends a selection at some far piece of it, so a drag
 * between two lines selected half the page for a moment. As in pdf.js's own viewer: while
 * the mouse is down, an empty unselectable sheet lies under the text, and a selection that
 * reaches the sheet ends where the sheet stands in the DOM. Between lines that is next to
 * the selection's moving end; on other blank paper it is at the closest line, and a drag
 * can begin there too. Around the pages there is no sheet, so there the end is set here.
 */
export function keepSelectionSteady(): () => void {
  const sheets = new Map<Element, HTMLElement>()
  let down = false
  /** Where a drag from blank paper begins. */
  let anchor: { node: Node; offset: number } | undefined
  let moved = false
  let onBlank = false
  /** The mouse, while it is around the pages. */
  let desk: { x: number; y: number } | undefined
  /** Chromium has seen the drag begin, so it scrolls at the edges of the view. */
  let begun = false

  const sheetOf = (layer: Element): HTMLElement => {
    let sheet = sheets.get(layer)
    if (!sheet) {
      sheet = document.createElement('div')
      sheet.className = SHEET
      layer.append(sheet)
      sheets.set(layer, sheet)
    }
    return sheet
  }
  /** The page whose blank paper the mouse is on. */
  const blankOf = ({ target }: PointerEvent): Element | null =>
    target instanceof Element && target.matches(`.pdf-text-layer, .${SHEET}`)
      ? target.closest('.pdf-text-layer')
      : null
  const put = (sheet: HTMLElement, piece: Element, side: 'before' | 'after'): void => {
    if ((side === 'before' ? piece.previousSibling : piece.nextSibling) !== sheet)
      piece[side](sheet)
  }

  const start = (event: PointerEvent): void => {
    stop()
    // Alt picks a region for a question.
    if (event.button !== 0 || event.altKey || !(event.target instanceof Element)) return
    const { clientX: x, clientY: y } = event
    const outside = onDesk(event)
    const layer = outside ? nearestPage(x, y) : event.target.closest('.pdf-text-layer')
    if (!layer) return
    down = true
    // With Shift the selection goes on from where it began.
    if ((!outside && !blankOf(event)) || event.shiftKey) return
    const place = nearestText(layer, x, y)
    anchor = place && pointAt(place, x)
    // After this press: a press on the sheet itself begins no selection.
    setTimeout(() => down && sheetOf(layer))
  }
  const move = (event: PointerEvent): void => {
    if (!down) return
    moved = true
    onBlank = false
    desk = onDesk(event) ? { x: event.clientX, y: event.clientY } : undefined
    dot()
    const layer = blankOf(event)
    const place = layer && nearestText(layer, event.clientX, event.clientY)
    if (!layer || !place?.side) return
    onBlank = true
    put(sheetOf(layer), place.piece, place.side)
  }
  const stop = (): void => {
    down = moved = onBlank = begun = false
    anchor = desk = undefined
    dot()
    for (const sheet of sheets.values()) sheet.remove()
    sheets.clear()
  }
  /**
   * While the mouse is down Chromium works out the selection again in every frame, to scroll
   * at the edges. So a dot of the sheet stays under a mouse that is around the pages.
   */
  const dot = (): void => {
    for (const [layer, sheet] of sheets) {
      sheet.removeAttribute('style')
      ;(layer as HTMLElement).style.overflow = ''
    }
    const layer = desk && nearestPage(desk.x, desk.y)
    const place = desk && layer && nearestText(layer, desk.x, desk.y)
    if (!desk || !layer || !place) return
    const sheet = sheetOf(layer)
    const { left, top } = layer.getBoundingClientRect()
    ;(layer as HTMLElement).style.overflow = 'visible'
    sheet.style.inset = `${desk.y - top - 2}px auto auto ${desk.x - left - 2}px`
    sheet.style.width = sheet.style.height = '4px'
    put(sheet, place.piece, place.side ?? 'after')
  }
  const endAtDesk = (selection: Selection): void => {
    const page = desk && nearestPage(desk.x, desk.y)
    const place = desk && page && nearestText(page, desk.x, desk.y)
    const end = desk && place && pointAt(place, desk.x)
    if (end && (selection.focusNode !== end.node || selection.focusOffset !== end.offset))
      selection.extend(end.node, end.offset)
  }
  // Around the pages Chromium would pick far text at every step; there the drag is ours.
  const drag = (event: MouseEvent): void => {
    if (!down) return
    const selection = document.getSelection()
    if (desk && begun && selection?.rangeCount) {
      event.preventDefault()
      endAtDesk(selection)
    }
    begun = true
  }
  const follow = (): void => {
    const selection = document.getSelection()
    if (!down || !selection?.rangeCount || !selection.focusNode) return
    endAtDesk(selection)
    const { focusNode, focusOffset } = selection
    if (
      anchor?.node.isConnected &&
      moved &&
      (selection.anchorNode !== anchor.node || selection.anchorOffset !== anchor.offset)
    )
      selection.setBaseAndExtent(anchor.node, anchor.offset, focusNode, focusOffset)
    const range = selection.getRangeAt(0)
    for (const layer of document.querySelectorAll('.pdf-text-layer'))
      if (range.intersectsNode(layer)) sheetOf(layer)
    if (onBlank || desk) return
    const backward =
      !range.collapsed && focusNode === range.startContainer && focusOffset === range.startOffset
    const piece = focusNode instanceof Element ? focusNode : focusNode.parentElement
    const sheet = sheets.get(piece?.parentElement?.closest('.pdf-text-layer') as Element)
    if (piece && sheet && piece !== sheet) put(sheet, piece, backward ? 'before' : 'after')
  }

  document.addEventListener('pointerdown', start)
  document.addEventListener('pointermove', move)
  document.addEventListener('mousemove', drag)
  const scrolled = (): void => {
    if (desk) dot()
  }
  document.addEventListener('scroll', scrolled, true)
  document.addEventListener('pointerup', stop)
  document.addEventListener('pointercancel', stop)
  window.addEventListener('blur', stop)
  document.addEventListener('selectionchange', follow)
  return () => {
    stop()
    document.removeEventListener('pointerdown', start)
    document.removeEventListener('pointermove', move)
    document.removeEventListener('mousemove', drag)
    document.removeEventListener('scroll', scrolled, true)
    document.removeEventListener('pointerup', stop)
    document.removeEventListener('pointercancel', stop)
    window.removeEventListener('blur', stop)
    document.removeEventListener('selectionchange', follow)
  }
}
