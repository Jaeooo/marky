import { useCallback, useEffect, useState } from 'react'
import type { FolderSort } from '../../../shared/folder'

const KEY = 'folderSort'
const saved = (): FolderSort => (localStorage.getItem(KEY) === 'date' ? 'date' : 'name')

/** How the sidebar's folder is sorted, the same in every tab. */
export function useFolderSort(): [FolderSort, (sort: FolderSort) => void] {
  const [sort, setSort] = useState(saved)
  useEffect(() => {
    const change = (event: StorageEvent): void => {
      if (event.key === KEY) setSort(saved())
    }
    window.addEventListener('storage', change)
    return () => window.removeEventListener('storage', change)
  }, [])
  const choose = useCallback((next: FolderSort) => {
    localStorage.setItem(KEY, next)
    setSort(next)
  }, [])
  return [sort, choose]
}
