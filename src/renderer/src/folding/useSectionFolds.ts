import { useLayoutEffect, useRef, type RefObject } from 'react'
import { FoldView } from './fold-view'
import './folding.css'

/** Folding for a rendered Markdown document; `path` names its folds, none means no folding. */
export function useSectionFolds(
  articleRef: RefObject<HTMLElement>,
  path: string | undefined,
  tree: unknown
): void {
  const viewRef = useRef<FoldView | null>(null)
  useLayoutEffect(() => {
    const article = articleRef.current
    const scroller = article?.parentElement
    if (!path || !scroller) return
    const view = new FoldView(article, scroller, path)
    viewRef.current = view
    const off = window.marky.onFoldAll((fold) => view.setAll(fold))
    return () => {
      off()
      view.dispose()
      viewRef.current = null
    }
  }, [articleRef, path])
  useLayoutEffect(() => viewRef.current?.apply(), [path, tree])
}
