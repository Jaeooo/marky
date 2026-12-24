import type { FocusState } from '../shared/focus-mode'

type Shown = FocusState['show']

/** The mouse is this close to an edge, in px. It may be past it, on the window's own border. */
const EDGE = 5
const BORDER = 8
/** The mouse may leave what shows by this much before it hides. */
const SLACK = 24
/** Looks in a row (see TICK_MS in focus-mode.ts) before something shows, or hides. */
const SHOW_AFTER = 2
const HIDE_AFTER = 4

/**
 * Decides what the mouse at a window's edges brings up. Call it with every look at the
 * mouse: its place in the window (null while the window is not in front), the window's
 * size, and how far the bars and the sidebar reach into it.
 */
export function edgeWatcher(): (
  mouse: { x: number; y: number } | null,
  size: { width: number; height: number },
  reach: { bars: number; sidebar: number }
) => Shown {
  let shown: Shown = null
  let looks = 0
  // Where the mouse was when this began does not count: it has to come to the edge.
  let armed = false
  return (mouse, { width, height }, reach) => {
    const inside =
      mouse !== null &&
      mouse.x >= -BORDER &&
      mouse.x < width + BORDER &&
      mouse.y >= -BORDER &&
      mouse.y < height + BORDER
    const edge: Shown = !inside ? null : mouse.y < EDGE ? 'bars' : mouse.x < EDGE ? 'sidebar' : null
    if (!edge) armed = true
    const over =
      inside &&
      (shown === 'bars'
        ? mouse.y < reach.bars + SLACK
        : shown === 'sidebar' && mouse.x < reach.sidebar + SLACK)
    const next = edge ?? (over ? shown : null)
    if (next === shown || !armed) looks = 0
    else if (++looks >= (next ? SHOW_AFTER : HIDE_AFTER)) {
      looks = 0
      shown = next
    }
    return shown
  }
}
