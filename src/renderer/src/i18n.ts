import { createI18n } from '../../shared/i18n'

/**
 * The window's language comes from main through the preload bridge, so it is
 * known synchronously — no loading state, no wrong-language first paint.
 */
export const i18n = createI18n(window.marky.locale)

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language
})
window.marky.onLocaleUpdated((locale) => {
  if (locale !== i18n.language) void i18n.changeLanguage(locale)
})
