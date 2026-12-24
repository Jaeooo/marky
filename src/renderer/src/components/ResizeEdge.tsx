import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'

/** Drag handle on the edge where a side panel meets the document, with a grip that shows under the pointer. */
export default function ResizeEdge({
  side,
  onDrag
}: {
  /** Which side of the document the panel is on. */
  side: 'left' | 'right'
  /** The pointer's x while dragging. */
  onDrag: (x: number) => void
}): JSX.Element {
  const [dragging, setDragging] = useState(false)
  const drag = useRef(onDrag)
  drag.current = onDrag

  useEffect(() => {
    if (!dragging) return
    const move = (e: globalThis.MouseEvent): void => drag.current(e.clientX)
    const stop = (): void => setDragging(false)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', stop)
    return () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', stop)
    }
  }, [dragging])

  const start = (e: MouseEvent): void => {
    if (e.button !== 0) return
    e.preventDefault()
    setDragging(true)
  }

  return (
    <div
      onMouseDown={start}
      // The whole edge can be dragged; narrower on the sidebar, whose scrollbar is there.
      className={`group absolute inset-y-0 z-10 cursor-col-resize ${side === 'left' ? 'right-0 w-1' : 'left-0 w-2'}`}
      // It overlaps the strip that drags the window on macOS.
      style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
      data-resize-edge={side}
    >
      <div
        className={`absolute top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-full bg-focus transition-opacity ${
          side === 'left' ? 'right-0.5' : 'left-0.5'
        } ${dragging ? '' : 'opacity-0 group-hover:opacity-100'}`}
      />
    </div>
  )
}
