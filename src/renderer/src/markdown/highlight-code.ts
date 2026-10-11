import { bundledLanguages, type BundledLanguage } from 'shiki/langs'
import type { HighlighterCore, ThemedToken } from 'shiki/core'

const LEGACY_ALIASES: Record<string, string> = {
  arduino: 'cpp',
  objectivec: 'objective-c',
  'php-template': 'php',
  'python-repl': 'python',
  vbnet: 'vb'
}

export const MAX_HIGHLIGHT_LENGTH = 200_000

export function codeLanguage(language?: string): BundledLanguage | null {
  const name = language?.toLowerCase()
  if (!name || name === 'mermaid') return null
  const resolved = LEGACY_ALIASES[name] ?? name
  return Object.hasOwn(bundledLanguages, resolved) ? (resolved as BundledLanguage) : null
}

let highlighter: Promise<HighlighterCore> | undefined
const languages = new Map<string, Promise<void>>()
let pendingHighlight: Promise<unknown> = Promise.resolve()

/** Posted messages yield to input/paint without background timer clamping. */
function yieldHighlightTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => {
      channel.port1.close()
      channel.port2.close()
      resolve()
    }
    channel.port2.postMessage(null)
  })
}

function getHighlighter(): Promise<HighlighterCore> {
  return (highlighter ??= Promise.all([
    import('shiki/core'),
    import('shiki/engine/javascript')
  ]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) =>
    createHighlighterCore({
      engine: createJavaScriptRegexEngine(),
      langs: [],
      themes: [import('@shikijs/themes/light-plus'), import('@shikijs/themes/dark-plus')]
    })
  ))
}

/** Grammars are bundled locally and loaded once, only when a declared language is used. */
export async function highlightCode(
  text: string,
  language?: string,
  signal?: AbortSignal
): Promise<ThemedToken[][] | null> {
  const name = codeLanguage(language)
  // Large/minified snippets remain readable without spending time tokenizing them.
  if (!name || text.length > MAX_HIGHLIGHT_LENGTH || signal?.aborted) return null
  const instance = await getHighlighter()
  let loading = languages.get(name)
  if (!loading) {
    loading = instance.loadLanguage(bundledLanguages[name])
    languages.set(name, loading)
  }
  await loading
  // A resolved grammar used to tokenize every block in one uninterrupted microtask burst.
  // Give painting and input a turn between blocks, and skip documents already left behind.
  const job = pendingHighlight.then(async () => {
    if (signal?.aborted) return null
    await yieldHighlightTask()
    if (signal?.aborted) return null
    return instance.codeToTokens(text, {
      lang: name,
      themes: { light: 'light-plus', dark: 'dark-plus' },
      defaultColor: false,
      tokenizeMaxLineLength: 10_000
    }).tokens
  })
  pendingHighlight = job.catch(() => undefined)
  return job
}
