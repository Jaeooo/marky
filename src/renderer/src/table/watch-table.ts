/** Below this part of the window's height a table needs no header that follows. */
const TALL = 0.5

function measure(scroll: HTMLElement): void {
  scroll.toggleAttribute('data-wide', scroll.scrollWidth > scroll.clientWidth + 1)
  const head = scroll.querySelector<HTMLElement>('thead')
  const tall = head !== null && scroll.clientHeight > window.innerHeight * TALL
  scroll.toggleAttribute('data-tall', tall)
  if (tall)
    scroll.style.setProperty('--head-travel', `${scroll.clientHeight - head.offsetHeight}px`)
}

let observer: ResizeObserver | null = null

/** Measures when the size changes, with the layout at hand; scrolling is left to CSS (table.css). */
export function watchTable(scroll: HTMLElement): () => void {
  observer ??= new ResizeObserver((entries) => {
    for (const { target } of entries) measure(target as HTMLElement)
  })
  observer.observe(scroll)
  return () => observer?.unobserve(scroll)
}
