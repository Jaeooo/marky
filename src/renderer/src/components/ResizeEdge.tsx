import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties
} from 'react'
import type { EdgeLine, PanelSide } from '../../../shared/context-menu'

/** Color of the line on a panel's edge, the same in the document and in the tab bar. */
export const edgeLineColor = (line: EdgeLine): string =>
  `transition-colors ${line === 'drag' ? 'bg-focus' : line === 'hover' ? 'bg-focus/60' : 'bg-transparent'}`

/** Drag handle on the edge where a side panel meets the document. */
export default function ResizeEdge({
  side,
  onDrag
}: {
  /** Which side of the document the panel is on. */
  side: PanelSide
  /** The pointer's x while dragging. */
  onDrag: (x: number) => void
}): JSX.Element {
  const [over, setOver] = useState(false)
  const [dragging, setDragging] = useState(false)
  const drag = useRef(onDrag)
  drag.current = onDrag
  const line: EdgeLine = dragging ? 'drag' : over ? 'hover' : null

  // The Windows tab bar is another page: it draws its own piece of the line.
  useLayoutEffect(() => {
    if (window.marky.tabbed) window.marky.reportEdgeLine(side, line)
  }, [side, line])

  useEffect(() => {
    if (!dragging) return
    const move = (e: MouseEvent): void => drag.current(e.clientX)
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

  const start = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    setDragging(true)
  }, [])

  // On macOS the panel has a border there, which the line covers.
  const border = !window.marky.tabbed
  const place =
    side === 'left' ? (border ? '-right-px' : 'right-0') : border ? '-left-px' : 'left-0'
  return (
    <div
      onMouseDown={start}
      onMouseEnter={() => setOver(true)}
      onMouseLeave={() => setOver(false)}
      className={`absolute inset-y-0 z-10 w-1 cursor-col-resize ${place}`}
      // It overlaps the strip that drags the window on macOS.
      style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
      data-resize-edge={side}
    >
      <div
        className={`absolute inset-y-0 w-px ${side === 'left' ? 'right-0' : 'left-0'} ${edgeLineColor(line)}`}
      />
    </div>
  )
}
