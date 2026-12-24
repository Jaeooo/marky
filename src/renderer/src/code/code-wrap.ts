import { useSyncExternalStore } from 'react'

const KEY = 'codeWrap'
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  // Other tabs and windows write the same localStorage.
  const onStorage = (event: StorageEvent): void => {
    if (event.key === KEY) listener()
  }
  listeners.add(listener)
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** Whether long lines wrap, one choice for all code. Until it is made, only logs do. */
export function useCodeWrap(language?: string): boolean {
  const saved = useSyncExternalStore(subscribe, () => localStorage.getItem(KEY))
  return saved === null ? language === 'log' : saved === '1'
}

export function setCodeWrap(wrap: boolean): void {
  localStorage.setItem(KEY, wrap ? '1' : '0')
  listeners.forEach((listener) => listener())
}
