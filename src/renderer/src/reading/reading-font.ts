import { useEffect, useState } from 'react'
import type { ReadingFont } from '../../../shared/settings'

const SERIF = "1em 'Noto Serif KR Variable'"
let declared = false

/** Every character once, with a letter for the numbers and marks the page adds itself. */
const characters = (text: string): string => [...new Set(`a${text}`)].join('')

/**
 * The serif is bundled in about 120 pieces by Unicode range. Nothing of it is read until it
 * is chosen, and then only the pieces that this text needs, all of them before it is shown.
 */
export async function loadReadingFont(font: ReadingFont, text: string): Promise<void> {
  if (font === 'sans') return
  try {
    await import('@fontsource-variable/noto-serif-kr/index.css')
    declared = true
    await document.fonts.load(SERIF, characters(text))
  } catch {
    // The text shows in the UI font, the next one in the list.
  }
}

const isLoaded = (font: ReadingFont, text: string): boolean =>
  font === 'sans' || (declared && document.fonts.check(SERIF, characters(text)))

/**
 * The font to draw a text in now: the one on screen until the chosen one has loaded,
 * and null while there is nothing on screen yet.
 */
export function useReadingFont(font: ReadingFont, text: string): ReadingFont | null {
  const [shown, setShown] = useState(() => (isLoaded(font, text) ? font : null))
  useEffect(() => {
    let current = true
    void loadReadingFont(font, text).then(() => current && setShown(font))
    return () => {
      current = false
    }
  }, [font, text])
  return font === 'sans' ? font : shown
}
