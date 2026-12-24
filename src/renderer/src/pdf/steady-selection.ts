const SHEET = 'pdf-selection-sheet'

interface Place {
  piece: Element
  /** Before or after it; none when the point is just above or below its text. */
  side?: 'before' | 'after'
}

interface Box {
  piece: Element
  left: number
  right: number
  top: number
  bottom: number
}

/** Where each piece of a page's text is on the page. */
function measure(layer: Element): Box[] {
  const origin = layer.getBoundingClientRect()
  const boxes: Box[] = []
  for (const piece of layer.querySelectorAll('span')) {
    if (!piece.textContent?.trim()) continue
    const { left, right, top, bottom } = piece.getBoundingClientRect()
    boxes.push({
      piece,
      left: left - origin.left,
      right: right - origin.left,
      top: top - origin.top,
      bottom: bottom - origin.top
    })
  }
  return boxes
}

/** Measured once in a drag; a page drawn again has a new layer. */
let measured = new WeakMap<Element, Box[]>()

type Mouse = Pick<PointerEvent, 'target' | 'clientX' | 'clientY'>

/** The text a blank point of a page stands for: that of the closest line. */
function nearestText(layer: Element, x: number, y: number): Place | undefined {
  let boxes = measured.get(layer)
  if (!boxes) measured.set(layer, (boxes = measure(layer)))
  const origin = layer.getBoundingClientRect()
  const px = x - origin.left
  const py = y - origin.top
  let best: { box: Box; dx: number; dy: number } | undefined
  for (const box of boxes) {
    const dx = Math.max(box.left - px, px - box.right, 0)
    const dy = Math.max(box.top - py, py - box.bottom, 0)
    // The line first, then the place in it. Pieces of one line differ a little in height.
    if (!best || dy < best.dy - 2 || (dy <= best.dy + 2 && dx < best.dx)) best = { box, dx, dy }
  }
  if (!best) return
  const { box, dx, dy } = best
  const { piece } = box
  const height = box.bottom - box.top
  if (dx > 0) return { piece, side: px < box.left ? 'before' : 'after' }
  if (dy <= height) return { piece }
  // Well above or below: all of that line.
  const below = py > box.bottom
  const rect = piece.getBoundingClientRect()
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
function onDesk({ target, clientX, clientY }: Mouse): boolean {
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
  let moved: Mouse | undefined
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
      // On the side the drag comes from, so a page scrolled under the mouse is not all taken.
      const from = document.getSelection()?.anchorNode
      const after = from && layer.compareDocumentPosition(from) === Node.DOCUMENT_POSITION_PRECEDING
      if (after) layer.prepend(sheet)
      else layer.append(sheet)
      sheets.set(layer, sheet)
    }
    return sheet
  }
  /** The page whose blank paper the mouse is on. */
  const blankOf = ({ target }: Mouse): Element | null =>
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
  const move = (event: Mouse): void => {
    if (!down) return
    moved = event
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
    down = onBlank = begun = false
    moved = undefined
    measured = new WeakMap()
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
    const page = desk && nearestPage(desk.x, desk.y)
    for (const [layer, sheet] of sheets) {
      if (layer === page || !sheet.hasAttribute('style')) continue
      sheet.removeAttribute('style')
      ;(layer as HTMLElement).style.overflow = ''
    }
    const place = desk && page && nearestText(page, desk.x, desk.y)
    if (!desk || !page || !place) return
    const sheet = sheetOf(page)
    const { left, right, top, bottom } = page.getBoundingClientRect()
    // The page's own way up: the dot is placed inside the layer, which turns as a whole.
    const [x, y] = {
      '90': [desk.y - top, right - desk.x],
      '180': [right - desk.x, bottom - desk.y],
      '270': [bottom - desk.y, desk.x - left]
    }[(page as HTMLElement).dataset.mainRotation ?? ''] ?? [desk.x - left, desk.y - top]
    ;(page as HTMLElement).style.overflow = 'visible'
    sheet.style.inset = `${y - 2}px auto auto ${x - 2}px`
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
    // The pages move under a mouse that stays.
    if (!moved) return
    const { clientX, clientY } = moved
    move({ target: document.elementFromPoint(clientX, clientY), clientX, clientY })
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
