import { fileURLToPath, pathToFileURL } from 'url'

export const OPEN_EXT = /\.(md|markdown|mdown|mkd|mkdn|mdx|txt|pdf|html?)$/i

export type DocumentLink =
  | { kind: 'external'; url: string }
  | { kind: 'document'; url: string; path: string; hash?: string }
  | { kind: 'unsupported'; url: string }

/** Resolve against the source file, never the renderer's index.html. */
export function resolveDocumentLink(path: string, href: string): DocumentLink | null {
  if (!href.trim()) return null
  try {
    const url = new URL(href, pathToFileURL(path))
    if (['http:', 'https:', 'mailto:'].includes(url.protocol))
      return { kind: 'external', url: url.href }
    if (url.protocol === 'file:') {
      const target = fileURLToPath(url)
      if (OPEN_EXT.test(target))
        return {
          kind: 'document',
          url: url.href,
          path: target,
          hash: url.hash || (url.href.endsWith('#') ? '#' : undefined)
        }
    }
    return { kind: 'unsupported', url: url.href }
  } catch {
    return null
  }
}
