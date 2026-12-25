import { fileURLToPath, pathToFileURL } from 'url'
import { CONVERT_EXTENSIONS } from './convert'

export const MARKDOWN_EXTENSIONS = ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx']

/** Plain text and source files, shown as one highlighted code block. The value is the
 * highlighter language when the extension itself is not a Shiki name or alias. */
export const CODE_EXTENSIONS: Record<string, string> = {
  txt: 'text',
  log: 'log',
  text: 'text',
  env: 'dotenv',
  ini: 'ini',
  cfg: 'ini',
  conf: 'ini',
  properties: 'properties',
  json: '',
  jsonc: '',
  json5: '',
  yaml: '',
  yml: '',
  toml: '',
  xml: '',
  plist: 'xml',

  js: '',
  mjs: 'js',
  cjs: 'js',
  jsx: '',
  ts: '',
  mts: 'ts',
  cts: 'ts',
  tsx: '',
  vue: '',
  svelte: '',
  css: '',
  scss: '',
  sass: '',
  less: '',
  py: '',
  rb: '',
  php: '',
  java: '',
  kt: '',
  kts: 'kotlin',
  swift: '',
  go: '',
  rs: '',
  c: '',
  h: 'c',
  cpp: '',
  cc: 'cpp',
  hpp: 'cpp',
  cs: '',
  m: 'objective-c',
  scala: '',
  dart: '',
  lua: '',
  r: '',
  pl: 'perl',
  sh: '',
  bash: '',
  zsh: '',
  fish: '',
  ps1: 'powershell',
  bat: '',
  cmd: 'bat',
  sql: '',
  graphql: '',
  gql: 'graphql',
  proto: '',
  tex: 'latex',
  diff: '',
  patch: 'diff',
  dockerfile: '',
  gradle: 'groovy',
  tf: 'hcl',
  nix: '',
  zig: '',
  ex: 'elixir',
  exs: 'elixir',
  erl: 'erlang',
  hs: 'haskell',
  clj: 'clojure',
  ml: 'ocaml',
  fs: 'fsharp',
  vb: '',
  asm: '',
  srt: 'text',
  vtt: 'text',
  rst: '',
  adoc: 'asciidoc',
  org: ''
}

/** Shown in Marky's image viewer. */
export const IMAGE_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'heic',
  'heif',
  'bmp',
  'ico',
  'apng',
  'svg'
]

/** Images, plus audio and video for Chromium's own players. */
export const MEDIA_EXTENSIONS = [
  ...IMAGE_EXTENSIONS,
  'mp4',
  'webm',
  'mov',
  'm4v',
  'ogv',
  'mp3',
  'wav',
  'ogg',
  'oga',
  'm4a',
  'aac',
  'flac',
  'opus'
]

export const OPEN_EXTENSIONS = [
  ...MARKDOWN_EXTENSIONS,
  ...Object.keys(CODE_EXTENSIONS),
  ...MEDIA_EXTENSIONS,
  ...CONVERT_EXTENSIONS,
  'ipynb',
  'pdf',
  'html',
  'htm'
]

const extension = (path: string): string => /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase() ?? ''

export const OPEN_EXT = {
  test: (path: string): boolean => OPEN_EXTENSIONS.includes(extension(path))
}
export const IMAGE_EXT = {
  test: (path: string): boolean => IMAGE_EXTENSIONS.includes(extension(path))
}
export const CONVERT_EXT = {
  test: (path: string): boolean => CONVERT_EXTENSIONS.includes(extension(path))
}
export const MEDIA_EXT = {
  test: (path: string): boolean => MEDIA_EXTENSIONS.includes(extension(path))
}

/** Files without any text to search or to ask about. */
export const TEXTLESS_EXT = {
  test: (path: string): boolean => MEDIA_EXT.test(path) || /\.tiff?$/i.test(path)
}

const fenced = (lang: string, content: string): string => {
  const fence = '`'.repeat(
    Math.max(3, ...(content.match(/`+/g) ?? []).map((run) => run.length + 1))
  )
  return `${fence}${lang}\n${content.replace(/\n$/, '')}\n${fence}\n`
}

const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g')

interface NotebookCell {
  cell_type?: string
  source?: string | string[]
  outputs?: {
    output_type?: string
    text?: string | string[]
    data?: Record<string, string | string[]>
    traceback?: string[]
  }[]
}

/** Jupyter notebook: Markdown cells as-is, code cells and text outputs as code blocks, images inline. */
function notebook(content: string): string {
  const join = (value?: string | string[]): string =>
    Array.isArray(value) ? value.join('') : (value ?? '')
  let book: { cells?: NotebookCell[]; metadata?: { kernelspec?: { language?: string } } }
  try {
    book = JSON.parse(content)
  } catch {
    return fenced('json', content)
  }
  const lang = book.metadata?.kernelspec?.language ?? 'python'
  return (book.cells ?? [])
    .map((cell) => {
      const source = join(cell.source)
      if (cell.cell_type === 'markdown') return source
      if (cell.cell_type !== 'code') return fenced('text', source)
      const outputs = (cell.outputs ?? []).map((out) => {
        if (out.output_type === 'stream') return fenced('text', join(out.text))
        if (out.output_type === 'error')
          return fenced('text', (out.traceback ?? []).join('\n').replace(ANSI, ''))
        const data = out.data ?? {}
        for (const type of ['image/png', 'image/jpeg', 'image/gif'])
          if (data[type]) return `![](data:${type};base64,${join(data[type]).replace(/\s/g, '')})`
        return data['text/plain'] ? fenced('text', join(data['text/plain'])) : ''
      })
      return [fenced(lang, source), ...outputs].join('\n')
    })
    .join('\n\n')
}

/** Source code, data and logs, shown with line numbers. Plain text is prose: it has none. */
export function isCodeFile(path: string): boolean {
  const ext = extension(path)
  return Object.hasOwn(CODE_EXTENSIONS, ext) && CODE_EXTENSIONS[ext] !== 'text'
}

/** Wraps a non-Markdown text file as a fenced code block; Markdown passes through. */
export function asMarkdown(path: string, content: string): string {
  const ext = extension(path)
  if (ext === 'ipynb') return notebook(content)
  if (!Object.hasOwn(CODE_EXTENSIONS, ext)) return content
  return fenced(CODE_EXTENSIONS[ext] || ext, content)
}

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
