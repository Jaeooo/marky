import { useMemo, useSyncExternalStore } from 'react'
import type { MatchOptions } from './find-matches'

const KEY = 'searchOptions'

const read = (): string => localStorage.getItem(KEY) ?? ''
const parse = (saved: string): MatchOptions => ({
  matchCase: saved.includes('case'),
  wholeWord: saved.includes('word')
})
const subscribe = (listener: () => void): (() => void) => {
  window.addEventListener('storage', listener)
  return () => window.removeEventListener('storage', listener)
}

/** How to search, shared by every document and every tab. The object changes only with a choice. */
export function useSearchOptions(): MatchOptions {
  const saved = useSyncExternalStore(subscribe, read)
  return useMemo(() => parse(saved), [saved])
}

export function toggleSearchOption(option: keyof MatchOptions): void {
  const next = parse(read())
  next[option] = !next[option]
  localStorage.setItem(
    KEY,
    [next.matchCase && 'case', next.wholeWord && 'word'].filter(Boolean).join(' ')
  )
  // The browser tells only the other tabs.
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }))
}
