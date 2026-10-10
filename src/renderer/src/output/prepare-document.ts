/** Diagrams, syntax highlighting, fonts and images must settle before pagination. */
export async function prepareOutputDocument(
  article: HTMLElement,
  signal: AbortSignal
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const observer = new MutationObserver(check)
    function cleanup(): void {
      observer.disconnect()
      signal.removeEventListener('abort', abort)
    }
    function abort(): void {
      cleanup()
      reject(new Error('Output preparation aborted'))
    }
    function check(): void {
      if (!article.querySelector('[data-render-pending="true"]')) {
        cleanup()
        resolve()
      }
    }
    observer.observe(article, { subtree: true, attributes: true, childList: true })
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else check()
  })
  await Promise.all([
    document.fonts.ready,
    ...Array.from(article.querySelectorAll('img')).map(async (image) => {
      image.loading = 'eager'
      await image.decode()
    })
  ])
  if (signal.aborted) return
  const width = article.clientWidth
  for (const element of article.querySelectorAll<HTMLElement>('.katex-display > .katex, table')) {
    if (element.scrollWidth > width) element.style.zoom = String(width / element.scrollWidth)
  }
  // Force the final layout before main asks Chromium to paginate it.
  article.getBoundingClientRect()
}
