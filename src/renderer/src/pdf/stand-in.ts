/**
 * The CSS transform that stands in for a redraw while the reading area resizes. The
 * pages scale by `ratio`. A page box `width` px wide that the area has narrowed past is
 * pinned to the area's left edge instead of centered, so it moves back to the middle:
 * otherwise it drifts right during a slide and snaps to the center once the size
 * settles. Zoomed pages that stay wider than the area keep their place, as they will
 * after the redraw. `inset` is the padding on each side of the box.
 */
export function standInTransform(
  ratio: number,
  width: number,
  live: number,
  inset: number
): string {
  const fits = width * ratio + 2 * inset <= live + 1
  const shift = fits ? Math.min(0, (live - width) / 2 - inset) : 0
  return ratio === 1 && shift === 0 ? '' : `translateX(${shift}px) scale(${ratio})`
}

/**
 * Puts a stand-in transform on the page box, or takes it off with ''. Meanwhile the
 * scroller hides the sideways scrollbar the box's stale width would otherwise flash.
 */
export function setStandIn(
  box: HTMLElement | null,
  scroller: HTMLElement | null,
  transform: string
): void {
  if (box) box.style.transform = transform
  if (scroller) scroller.style.overflowX = transform ? 'hidden' : ''
}

/** Lays the drawn pages out larger or smaller, with the same line at the top of the view. */
export function scalePages(
  box: HTMLElement | null,
  scroller: HTMLElement | null,
  ratio: number
): void {
  const { scrollTop = 0 } = scroller ?? {}
  for (const canvas of box?.querySelectorAll('canvas') ?? []) {
    canvas.style.width = `${parseFloat(canvas.style.width) * ratio}px`
    canvas.style.height = `${parseFloat(canvas.style.height) * ratio}px`
  }
  if (scroller) scroller.scrollTop = scrollTop * ratio
}

/**
 * Tells whether the area itself has a new size since the last call. Its inner size also
 * changes with its scrollbars, which the stand-in hides: following that too, enlarged pages
 * would shake for good.
 */
export function resizeWatch(area: HTMLElement): () => boolean {
  let { offsetWidth: width, offsetHeight: height } = area
  return () => {
    const same = area.offsetWidth === width && area.offsetHeight === height
    width = area.offsetWidth
    height = area.offsetHeight
    return !same
  }
}
