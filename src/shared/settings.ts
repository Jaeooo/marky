import { DOCUMENT_ZOOM_STEPS } from './zoom'

export const THEME_MODES = ['system', 'light', 'dark', 'clear'] as const
export type ThemeMode = (typeof THEME_MODES)[number]
export const CLEAR_APPEARANCES = ['system', 'light', 'dark'] as const
export type ClearAppearance = (typeof CLEAR_APPEARANCES)[number]
/** What the light theme's documents and PDF pages are drawn on. */
export const PAPER_TONES = ['white', 'warm', 'gray'] as const
export type PaperTone = (typeof PAPER_TONES)[number]
export const READING_WIDTHS = ['narrow', 'standard', 'wide'] as const
export type ReadingWidth = (typeof READING_WIDTHS)[number]
export const LINE_SPACINGS = ['compact', 'standard', 'relaxed'] as const
export type LineSpacing = (typeof LINE_SPACINGS)[number]
/** Of Markdown and text documents, on screen and printed. */
export const READING_FONTS = ['sans', 'serif'] as const
export type ReadingFont = (typeof READING_FONTS)[number]
export const TEXT_ALIGNMENTS = ['left', 'justify'] as const
export type TextAlignment = (typeof TEXT_ALIGNMENTS)[number]
/** How far the reader is in a long document, in its toolbar. */
export const READING_PROGRESSES = ['off', 'percent', 'time'] as const
export type ReadingProgress = (typeof READING_PROGRESSES)[number]
export const LANGUAGE_MODES = ['system', 'ko', 'en'] as const
export type LanguageMode = (typeof LANGUAGE_MODES)[number]
/** How big a new window opens: the last window's size, or a share of the screen. */
export const WINDOW_SIZES = ['remember', 'small', 'medium', 'large', 'full'] as const
export type WindowSize = (typeof WINDOW_SIZES)[number]
export interface ThemeState {
  dark: boolean
  mode: ThemeMode
  opacity: number
  paper: PaperTone
}

export interface AppSettings {
  language: LanguageMode
  theme: ThemeMode
  opacity: number
  defaultZoom: number
  readingProgress: ReadingProgress
  clearAppearance: ClearAppearance
  paperTone: PaperTone
  readingWidth: ReadingWidth
  lineSpacing: LineSpacing
  /** Copy text from a PDF in whole paragraphs, not in the lines of its pages. */
  pdfCleanCopy: boolean
  readingFont: ReadingFont
  textAlignment: TextAlignment
  windowSize: WindowSize
}

export const MIN_OPACITY = 0.2
export const MAX_OPACITY = 1
export const OPACITY_STEP = 0.05
export const DEFAULT_SETTINGS: AppSettings = {
  language: 'system',
  theme: 'system',
  opacity: 0.8,
  defaultZoom: 1,
  readingProgress: 'time',
  clearAppearance: 'system',
  paperTone: 'white',
  readingWidth: 'standard',
  lineSpacing: 'standard',
  pdfCleanCopy: true,
  readingFont: 'sans',
  textAlignment: 'left',
  windowSize: 'remember'
}

export function normalizeSettings(value: unknown): AppSettings {
  const saved = value && typeof value === 'object' ? (value as Partial<AppSettings>) : {}
  return {
    language: LANGUAGE_MODES.includes(saved.language!)
      ? saved.language!
      : DEFAULT_SETTINGS.language,
    theme: THEME_MODES.includes(saved.theme as ThemeMode) ? saved.theme! : DEFAULT_SETTINGS.theme,
    opacity:
      typeof saved.opacity === 'number' && Number.isFinite(saved.opacity)
        ? Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, Math.round(saved.opacity * 100) / 100))
        : DEFAULT_SETTINGS.opacity,
    defaultZoom: DOCUMENT_ZOOM_STEPS.includes(saved.defaultZoom!)
      ? saved.defaultZoom!
      : DEFAULT_SETTINGS.defaultZoom,
    readingProgress: READING_PROGRESSES.includes(saved.readingProgress!)
      ? saved.readingProgress!
      : DEFAULT_SETTINGS.readingProgress,
    clearAppearance: CLEAR_APPEARANCES.includes(saved.clearAppearance!)
      ? saved.clearAppearance!
      : DEFAULT_SETTINGS.clearAppearance,
    paperTone: PAPER_TONES.includes(saved.paperTone!)
      ? saved.paperTone!
      : DEFAULT_SETTINGS.paperTone,
    readingWidth: READING_WIDTHS.includes(saved.readingWidth!)
      ? saved.readingWidth!
      : DEFAULT_SETTINGS.readingWidth,
    lineSpacing: LINE_SPACINGS.includes(saved.lineSpacing!)
      ? saved.lineSpacing!
      : DEFAULT_SETTINGS.lineSpacing,
    pdfCleanCopy:
      typeof saved.pdfCleanCopy === 'boolean' ? saved.pdfCleanCopy : DEFAULT_SETTINGS.pdfCleanCopy,
    readingFont: READING_FONTS.includes(saved.readingFont!)
      ? saved.readingFont!
      : DEFAULT_SETTINGS.readingFont,
    textAlignment: TEXT_ALIGNMENTS.includes(saved.textAlignment!)
      ? saved.textAlignment!
      : DEFAULT_SETTINGS.textAlignment,
    windowSize: WINDOW_SIZES.includes(saved.windowSize!)
      ? saved.windowSize!
      : DEFAULT_SETTINGS.windowSize
  }
}

export function isSettingsPatch(value: unknown): value is Partial<AppSettings> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value).every(([key, setting]) => {
    if (key === 'language') return LANGUAGE_MODES.includes(setting)
    if (key === 'theme') return THEME_MODES.includes(setting)
    if (key === 'opacity') return typeof setting === 'number' && Number.isFinite(setting)
    if (key === 'defaultZoom') return DOCUMENT_ZOOM_STEPS.includes(setting)
    if (key === 'readingProgress') return READING_PROGRESSES.includes(setting)
    if (key === 'clearAppearance') return CLEAR_APPEARANCES.includes(setting)
    if (key === 'paperTone') return PAPER_TONES.includes(setting)
    if (key === 'readingWidth') return READING_WIDTHS.includes(setting)
    if (key === 'lineSpacing') return LINE_SPACINGS.includes(setting)
    if (key === 'pdfCleanCopy') return typeof setting === 'boolean'
    if (key === 'readingFont') return READING_FONTS.includes(setting)
    if (key === 'textAlignment') return TEXT_ALIGNMENTS.includes(setting)
    if (key === 'windowSize') return WINDOW_SIZES.includes(setting)
    return false
  })
}
