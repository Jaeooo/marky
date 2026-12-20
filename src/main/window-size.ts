import type { WindowSize } from '../shared/settings'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** The last closed window's normal (unmaximized) bounds. */
export interface SavedWindow extends Rect {
  maximized: boolean
}

type Preset = Exclude<WindowSize, 'remember' | 'full'>

/** Share of the work area, then a floor and a ceiling so tiny and huge screens stay sensible. */
const PRESETS: Record<
  Preset,
  { share: [number, number]; min: [number, number]; max: [number, number] }
> = {
  small: { share: [0.6, 0.7], min: [720, 520], max: [1200, 860] },
  medium: { share: [0.75, 0.85], min: [960, 640], max: [1440, 1000] },
  large: { share: [0.9, 0.9], min: [960, 640], max: [Infinity, Infinity] }
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

/** Enough of the window must land on some display to grab it again. */
function onScreen(rect: Rect, displays: Rect[]): boolean {
  return displays.some((d) => {
    const w = Math.min(rect.x + rect.width, d.x + d.width) - Math.max(rect.x, d.x)
    const h = Math.min(rect.y + rect.height, d.y + d.height) - Math.max(rect.y, d.y)
    return w >= 100 && h >= 40
  })
}

/** Where a new window opens: the saved bounds when remembering, else a share of the work area, centered. */
export function windowBounds(
  mode: WindowSize,
  area: Rect,
  displays: Rect[],
  saved?: SavedWindow | null
): { bounds: Rect; maximized: boolean } {
  if (mode === 'remember' && saved && onScreen(saved, displays)) {
    const { maximized, ...bounds } = saved
    return { bounds, maximized }
  }
  // Full opens maximized; un-maximizing lands on Medium.
  const preset = PRESETS[mode === 'remember' || mode === 'full' ? 'medium' : mode]
  const width = Math.round(
    Math.min(area.width, clamp(area.width * preset.share[0], preset.min[0], preset.max[0]))
  )
  const height = Math.round(
    Math.min(area.height, clamp(area.height * preset.share[1], preset.min[1], preset.max[1]))
  )
  return {
    bounds: {
      x: Math.round(area.x + (area.width - width) / 2),
      y: Math.round(area.y + (area.height - height) / 2),
      width,
      height
    },
    maximized: mode === 'full'
  }
}

/** The home screen's compact size, centered; the window grows to the setting once a file opens. */
export function homeBounds(area: Rect): Rect {
  const width = Math.min(area.width, 1000)
  const height = Math.min(area.height, 740)
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height
  }
}

/** Accepts only a well-formed saved window from disk. */
export function normalizeSavedWindow(value: unknown): SavedWindow | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Partial<SavedWindow>
  const nums = [v.x, v.y, v.width, v.height]
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return null
  if (v.width! < 200 || v.height! < 150) return null
  return { x: v.x!, y: v.y!, width: v.width!, height: v.height!, maximized: v.maximized === true }
}
