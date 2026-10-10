import i18next, { type i18n } from 'i18next'
import en from './locales/en.json'
import ko from './locales/ko.json'
import type { LanguageMode } from './settings'

export const SUPPORTED_LANGUAGES = ['en', 'ko'] as const
export type Language = (typeof SUPPORTED_LANGUAGES)[number]

export const FALLBACK_LANGUAGE: Language = 'en'

export const resources = { en: { translation: en }, ko: { translation: ko } }

/** Narrow an OS locale ("ko-KR", "en-GB") down to a language we ship. */
export function resolveLanguage(locale: string | undefined): Language {
  const base = (locale ?? '').toLowerCase().split(/[-_]/)[0]
  return SUPPORTED_LANGUAGES.includes(base as Language) ? (base as Language) : FALLBACK_LANGUAGE
}

export function resolveAppLanguage(
  preference: LanguageMode,
  systemLocale: string | undefined
): Language {
  return preference === 'system' ? resolveLanguage(systemLocale) : preference
}

/**
 * One i18next instance per process — main builds the menu and dialogs with it,
 * the renderer feeds the same instance to react-i18next.
 */
export function createI18n(locale: string | undefined): i18n {
  const instance = i18next.createInstance()
  void instance.init({
    lng: resolveLanguage(locale),
    fallbackLng: FALLBACK_LANGUAGE,
    resources,
    interpolation: { escapeValue: false }
  })
  return instance
}
