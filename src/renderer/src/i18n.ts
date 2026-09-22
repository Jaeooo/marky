import { createI18n } from '../../shared/i18n'

/**
 * The window's language comes from main through the preload bridge, so it is
 * known synchronously — no loading state, no wrong-language first paint.
 */
export const i18n = createI18n(window.marky.locale)
