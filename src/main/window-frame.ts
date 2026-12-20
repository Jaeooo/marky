import { app, screen } from 'electron'
import type { BrowserWindow, WebContents } from 'electron'
import { join } from 'path'
import { readFileSync, writeFileSync } from 'fs'
import { settings } from './app-settings'
import { docWindows } from './docs'
import { normalizeSavedWindow, windowBounds, type SavedWindow } from './window-size'

// Where a window opens and how big: the size setting, and the last window's place.

const windowStatePath = (): string => join(app.getPath('userData'), 'window-state.json')

function readSavedWindow(): SavedWindow | null {
  try {
    return normalizeSavedWindow(JSON.parse(readFileSync(windowStatePath(), 'utf-8')))
  } catch {
    return null
  }
}

/** Remember the last window's size and place for the next one. */
export function saveWindow(win: BrowserWindow): void {
  try {
    const saved: SavedWindow = { ...win.getNormalBounds(), maximized: win.isMaximized() }
    writeFileSync(windowStatePath(), JSON.stringify(saved))
  } catch {
    /* best effort: the next window falls back to the size preset */
  }
}

/** Windows still at the home screen's compact size, waiting for their first file. */
export const homeSized = new WeakSet<BrowserWindow>()

export function settingBounds(area: Electron.Rectangle): ReturnType<typeof windowBounds> {
  return windowBounds(
    settings.windowSize,
    area,
    screen.getAllDisplays().map((display) => display.workArea),
    settings.windowSize === 'remember' ? readSavedWindow() : null
  )
}

/** The first file opened from the home screen grows the window to the size setting. */
export function growWindow(doc: WebContents): void {
  const win = docWindows.get(doc)
  if (win) growHome(win)
}

export function growHome(win: BrowserWindow): void {
  if (!homeSized.delete(win) || win.isMaximized() || win.isFullScreen()) return
  const { bounds, maximized } = settingBounds(screen.getDisplayMatching(win.getBounds()).workArea)
  if (maximized) win.maximize()
  else win.setBounds(bounds, true)
}
