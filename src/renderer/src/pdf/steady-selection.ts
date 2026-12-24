/**
 * Between the lines of a page there is no text. A drag that passes there makes Chromium end
 * the selection at some far piece of text, so for a moment half the page is selected.
 * As in pdf.js's own viewer: while the mouse is down, an empty unselectable sheet lies under
 * the text and stands next to the selection's moving end in the DOM, so there it stays.
 */
export function keepSelectionSteady(): () => void {
  const sheets = new Map<Element, HTMLElement>()
  let down = false

  const start = (event: PointerEvent): void => {
    down =
      event.button === 0 &&
      event.target instanceof Element &&
      event.target.closest('.pdf-text-layer') !== null
  }
  const stop = (): void => {
    down = false
    for (const sheet of sheets.values()) sheet.remove()
    sheets.clear()
  }
  const follow = (): void => {
    const selection = document.getSelection()
    if (!down || !selection?.rangeCount) return
    const range = selection.getRangeAt(0)
    for (const layer of document.querySelectorAll('.pdf-text-layer')) {
      if (sheets.has(layer) || !range.intersectsNode(layer)) continue
      const sheet = document.createElement('div')
      sheet.className = 'pdf-selection-sheet'
      layer.append(sheet)
      sheets.set(layer, sheet)
    }
    const { focusNode, focusOffset } = selection
    const backward =
      !range.collapsed && focusNode === range.startContainer && focusOffset === range.startOffset
    const piece = focusNode instanceof Element ? focusNode : focusNode?.parentElement
    const sheet = sheets.get(piece?.parentElement?.closest('.pdf-text-layer') as Element)
    if (piece && sheet && piece !== sheet)
      piece.parentElement!.insertBefore(sheet, backward ? piece : piece.nextSibling)
  }

  document.addEventListener('pointerdown', start)
  document.addEventListener('pointerup', stop)
  document.addEventListener('pointercancel', stop)
  window.addEventListener('blur', stop)
  document.addEventListener('selectionchange', follow)
  return () => {
    stop()
    document.removeEventListener('pointerdown', start)
    document.removeEventListener('pointerup', stop)
    document.removeEventListener('pointercancel', stop)
    window.removeEventListener('blur', stop)
    document.removeEventListener('selectionchange', follow)
  }
}
