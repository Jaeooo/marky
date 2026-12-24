import { app, BrowserWindow, dialog, ipcMain, nativeTheme } from 'electron'
import { join } from 'path'
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { createI18n, resolveAppLanguage } from '../shared/i18n'
import {
  DEFAULT_SETTINGS,
  THEME_MODES,
  isSettingsPatch,
  normalizeSettings,
  type AppSettings,
  type ClearAppearance,
  type ThemeMode,
  type ThemeState
} from '../shared/settings'
import { activeDoc, broadcast, senderDoc, TABBED } from './docs'
import { isDocumentOutputWindow } from './document-output'
import { errorText } from './error-text'
import { paneDocs, tabbedWindows } from './tabs'
import { coverForTheme } from './theme-sweep'

// The app's settings, its language, and the theme they choose.

/**
 * UI language for this run (see src/shared/i18n.ts). app.getLocale() is only
 * meaningful once the app is ready, so the real instance is built in
 * initI18n() and everything reads it through t().
 */
export let i18n = createI18n(undefined)

export function initI18n(): void {
  i18n = createI18n(settingsLanguage())
}

function settingsLanguage(): string {
  return resolveAppLanguage(
    settings.language,
    app.getLocale() || app.getPreferredSystemLanguages()[0]
  )
}

export function t(key: string, values?: Record<string, unknown>): string {
  return i18n.t(key, values ?? {})
}

/** The menus show the language and the theme; index.ts says how to redraw them. */
let refreshMenus = (): void => {}
export function setMenuRefresh(refresh: () => void): void {
  refreshMenus = refresh
}

// ─── settings (theme, transparency) ─────────────────────────────────────────

let settingsFilePath = ''
export let settings: AppSettings = { ...DEFAULT_SETTINGS }

/** Windows tabs are views stacked over the window; transparent, they leave
 * stale frames behind (Electron/Chromium compositing), so there is no clear
 * theme there: it falls back to its own light or dark. */
export const THEMES = TABBED ? THEME_MODES.filter((mode) => mode !== 'clear') : THEME_MODES
const platformSettings = (s: AppSettings): AppSettings =>
  TABBED && s.theme === 'clear' ? { ...s, theme: s.clearAppearance } : s

export function loadSettings(): void {
  settingsFilePath = join(app.getPath('userData'), 'settings.json')
  try {
    settings = platformSettings(
      normalizeSettings(JSON.parse(readFileSync(settingsFilePath, 'utf-8')))
    )
  } catch {
    // First run keeps the defaults. A damaged file is set aside first, so the next
    // save does not destroy what could still be recovered by hand.
    try {
      if (existsSync(settingsFilePath))
        copyFileSync(settingsFilePath, `${settingsFilePath}.damaged`)
    } catch {
      /* nothing more to keep */
    }
  }
}

function themeState(): ThemeState {
  return {
    dark: nativeTheme.shouldUseDarkColors,
    mode: settings.theme,
    opacity: settings.opacity,
    paper: settings.paperTone
  }
}

/**
 * macOS draws the blur behind the window (vibrancy); Windows 11 has an
 * equivalent in acrylic. Elsewhere the window simply stays see-through and
 * the renderer's alpha is all there is.
 */
const appliedMaterial = new WeakMap<BrowserWindow, boolean>()
export function applyWindowMaterial(win: BrowserWindow): void {
  if (isDocumentOutputWindow(win)) return
  const clear = settings.theme === 'clear'
  // Each call makes the OS recompose the window; skip it for light <-> dark.
  if (appliedMaterial.get(win) === clear) return
  appliedMaterial.set(win, clear)
  if (process.platform === 'darwin') {
    win.setVibrancy(clear ? 'under-window' : null)
  } else if (process.platform === 'win32') {
    win.setBackgroundMaterial(clear && !TABBED ? 'acrylic' : 'none')
  }
}

/** Send the theme to every renderer, once per change (the OS reports its own change too). */
let lastThemeSent = ''
/** Light or dark as last sent; set at launch. */
let shownDark: boolean | undefined
let themeSeq = 0
export async function broadcastTheme(dark?: boolean): Promise<void> {
  const state = dark === undefined ? themeState() : { ...themeState(), dark }
  const key = JSON.stringify(state)
  if (key === lastThemeSent) return
  lastThemeSent = key
  const flip = shownDark !== undefined && shownDark !== state.dark
  shownDark = state.dark
  const seq = ++themeSeq
  if (!TABBED || !flip) {
    broadcast('theme:updated', state)
    return
  }
  // Windows: the tab bar and the document are separate views and cannot animate in
  // step, so each window is covered by one picture of its old look that sweeps away
  // once both have drawn the new theme (theme-sweep.ts).
  const uncovers = await Promise.all(
    tabbedWindows().map((win) =>
      // shortcut: two documents side by side change at once; the sweep pictures only one.
      paneDocs(win) ? undefined : coverForTheme(win, activeDoc(win))
    )
  )
  // A newer change came in while covering; it has sent its own theme.
  if (seq === themeSeq) broadcast('theme:updated', state)
  for (const uncover of uncovers) void uncover?.()
}

/** Push the current theme to the OS, every window's chrome, and the menu. */
function applyTheme(): void {
  const source = settings.theme === 'clear' ? settings.clearAppearance : settings.theme
  // Setting themeSource makes every page restyle for the OS color scheme, which would
  // hold up our own message behind it. For an explicit light or dark the pages get the
  // new theme first; 'system' has to ask the OS, so it goes in order.
  if (source === 'system') nativeTheme.themeSource = source
  for (const win of BrowserWindow.getAllWindows()) applyWindowMaterial(win)
  // Menu work is not needed for the new colors; keep it off the repaint path.
  void broadcastTheme(source === 'system' ? undefined : source === 'dark').then(() =>
    setImmediate(() => {
      nativeTheme.themeSource = source
      refreshMenus()
    })
  )
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const next = platformSettings(normalizeSettings({ ...settings, ...patch }))
  // Commit only after saving succeeds, so the page can report a save failure.
  // Written beside and renamed over, so a crash mid-write never leaves half a file.
  writeFileSync(`${settingsFilePath}.tmp`, JSON.stringify(next, null, 2))
  renameSync(`${settingsFilePath}.tmp`, settingsFilePath)
  const previous = settings
  settings = next
  if (next.language !== previous.language) {
    void i18n.changeLanguage(settingsLanguage())
    broadcast('locale:updated', i18n.language)
    refreshMenus()
  }
  if (next.theme !== previous.theme || next.clearAppearance !== previous.clearAppearance)
    applyTheme()
  else if (next.opacity !== previous.opacity || next.paperTone !== previous.paperTone)
    void broadcastTheme()
  broadcast('settings:updated', settings)
  return settings
}

export function setTheme(mode: ThemeMode): void {
  try {
    updateSettings({ theme: mode })
  } catch (err) {
    dialog.showErrorBox(t('settings.saveFailed'), errorText(err, t, 'write'))
  }
}

export function setClearAppearance(appearance: ClearAppearance): void {
  try {
    updateSettings({ clearAppearance: appearance })
  } catch (err) {
    dialog.showErrorBox(t('settings.saveFailed'), errorText(err, t, 'write'))
  }
}

/** Step the clear theme's background alpha. Only meaningful while it's on. */
export function adjustOpacity(delta: number): void {
  try {
    updateSettings({ opacity: settings.opacity + delta })
  } catch (err) {
    dialog.showErrorBox(t('settings.saveFailed'), errorText(err, t, 'write'))
  }
}

export function toggleTheme(): void {
  const appearance = nativeTheme.shouldUseDarkColors ? 'light' : 'dark'
  if (settings.theme === 'clear') setClearAppearance(appearance)
  else setTheme(appearance)
}

/** At launch: follow the saved theme and note what is showing, before any window opens. */
export function startTheme(): void {
  nativeTheme.themeSource =
    settings.theme === 'light' || settings.theme === 'dark' ? settings.theme : 'system'
  shownDark = nativeTheme.shouldUseDarkColors
}

export function registerSettingsIpc(): void {
  ipcMain.handle('theme:get', () => themeState())
  ipcMain.handle('settings:get', (e) => {
    if (!senderDoc(e)) throw new Error('Invalid settings sender')
    return settings
  })
  ipcMain.handle('settings:update', (e, patch: unknown) => {
    if (!senderDoc(e) || !isSettingsPatch(patch)) {
      throw new Error('Invalid settings update')
    }
    return updateSettings(patch)
  })
  ipcMain.handle('theme:toggle', () => {
    toggleTheme()
    return themeState()
  })
}
