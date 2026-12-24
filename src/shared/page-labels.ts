// A PDF can name its pages itself: i, ii, iii, then 1, 2… or A-1. Everything inside the app
// counts pages from 1; these names are only for the reader.

/** Longer names are cut: a damaged file can hold any text. */
const MAX_LENGTH = 60

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH)

/** One name per page, '' for a page without one. Null when they only count 1, 2, 3… */
export function usefulPageLabels(labels: string[] | null): string[] | null {
  const names = labels?.map(clean)
  return names?.some((name, i) => name && name !== String(i + 1)) ? names : null
}

/** What the reader calls this page. */
export const pageName = (labels: string[] | null | undefined, page: number): string =>
  labels?.[page - 1] || String(page)

/** The name with the place in the file, as in "iv (4)"; only the number when they are the same. */
export function pageNameAndPlace(labels: string[] | null | undefined, page: number): string {
  const name = pageName(labels, page)
  return name === String(page) ? name : `${name} (${page})`
}

/** What follows the names in the PDF bar: "/ 210", or "(4 / 210)" when they are not the place. */
export function pagePlace(labels: string[] | null, pages: number[], total?: number): string {
  const count = `/ ${total ?? '–'}`
  return pages.some((page) => pageName(labels, page) !== String(page))
    ? `(${pages.join('–')} ${count})`
    : count
}

/**
 * The page meant by what the reader typed: its name, in this case or else in any, or its place
 * in the file. Of several pages with one name it is the next one after `current`.
 */
export function findPage(labels: string[], typed: string, current: number): number | undefined {
  const text = clean(typed)
  if (!text) return undefined
  const next = (matches: (name: string) => boolean): number | undefined => {
    const after = labels.findIndex((name, i) => i >= current && matches(name))
    const index = after < 0 ? labels.findIndex(matches) : after
    return index < 0 ? undefined : index + 1
  }
  const lower = text.toLowerCase()
  return (
    next((name) => name === text) ??
    next((name) => name.toLowerCase() === lower) ??
    (/^\d+$/.test(text) && Number(text) >= 1 ? Number(text) : undefined)
  )
}

/** About how wide a name is, in digits. Beyond `most` the bar cuts it. */
function roughWidth(name: string, most = 18): number {
  let width = 0
  for (const char of name)
    width += /[\u1100-\uffff]/.test(char)
      ? 1.7
      : /[A-Zmw]/.test(char)
        ? 1.3
        : /[ijltfr.,:'() -]/.test(char)
          ? 0.55
          : 1
  return Math.min(width, most)
}

/** The pages shown together whose names take the most room in the bar. */
export function widestPages(labels: string[], spread: boolean): number[] {
  let widest: number[] = []
  let most = 0
  for (let page = 1; page <= labels.length; page += spread ? 2 : 1) {
    const pages = spread && page < labels.length ? [page, page + 1] : [page]
    const width = pages.reduce((sum, p) => sum + roughWidth(pageName(labels, p)), pages.length)
    if (width > most) [widest, most] = [pages, width]
  }
  return widest
}
