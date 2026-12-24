/** A mouse wheel's notch is at least this many pixels; a trackpad sends many small steps. */
const NOTCH = 100
const SWIPE = 60

/**
 * Turns wheel steps into page turns: 1, -1 or 0. Each notch of a mouse wheel turns a page.
 * A trackpad swipe turns one, however long it glides on.
 */
export function wheelTurner(): (deltaY: number, time: number) => number {
  let moved = 0
  let last = -Infinity
  let turnedAt = -Infinity
  let swiped = false
  return (deltaY, time) => {
    if (time - last > 150) {
      moved = 0
      swiped = false
    }
    last = time
    if (Math.abs(deltaY) >= NOTCH) {
      // A wheel spun fast still shows each page for a moment.
      if (time - turnedAt < 80) return 0
      turnedAt = time
      return Math.sign(deltaY)
    }
    moved += deltaY
    if (swiped || Math.abs(moved) < SWIPE) return 0
    swiped = true
    return Math.sign(moved)
  }
}
