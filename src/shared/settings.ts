import { DOCUMENT_ZOOM_STEPS } from './zoom'

export const THEME_MODES = ['system', 'light', 'dark', 'clear'] as const
export type ThemeMode = (typeof THEME_MODES)[number]
export const CLEAR_APPEARANCES = ['system', 'light', 'dark'] as const
export type ClearAppearance = (typeof CLEAR_APPEARANCES)[number]
export interface ThemeState {
  dark: boolean
  mode: ThemeMode
  opacity: number
}

export interface AppSettings {
  theme: ThemeMode
  opacity: number
  defaultZoom: number
  clearAppearance: ClearAppearance
}

export const MIN_OPACITY = 0.2
export const MAX_OPACITY = 1
export const OPACITY_STEP = 0.05
export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  opacity: 0.8,
  defaultZoom: 1,
  clearAppearance: 'system'
}

export function normalizeSettings(value: unknown): AppSettings {
  const saved = value && typeof value === 'object' ? (value as Partial<AppSettings>) : {}
  return {
    theme: THEME_MODES.includes(saved.theme as ThemeMode) ? saved.theme! : DEFAULT_SETTINGS.theme,
    opacity:
      typeof saved.opacity === 'number' && Number.isFinite(saved.opacity)
        ? Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, Math.round(saved.opacity * 100) / 100))
        : DEFAULT_SETTINGS.opacity,
    defaultZoom: DOCUMENT_ZOOM_STEPS.includes(saved.defaultZoom!)
      ? saved.defaultZoom!
      : DEFAULT_SETTINGS.defaultZoom,
    clearAppearance: CLEAR_APPEARANCES.includes(saved.clearAppearance!)
      ? saved.clearAppearance!
      : DEFAULT_SETTINGS.clearAppearance
  }
}

export function isSettingsPatch(value: unknown): value is Partial<AppSettings> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value).every(([key, setting]) => {
    if (key === 'theme') return THEME_MODES.includes(setting)
    if (key === 'opacity') return typeof setting === 'number' && Number.isFinite(setting)
    if (key === 'defaultZoom') return DOCUMENT_ZOOM_STEPS.includes(setting)
    if (key === 'clearAppearance') return CLEAR_APPEARANCES.includes(setting)
    return false
  })
}
