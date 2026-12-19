import { fileURLToPath, pathToFileURL } from 'url'

export const MARKDOWN_EXTENSIONS = ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx']

/** Plain text and source files, shown as one highlighted code block. The value is the
 * highlighter language when the extension itself is not a Shiki name or alias. */
export const CODE_EXTENSIONS: Record<string, string> = {
  txt: 'text',
  log: 'log',
  text: 'text',
  csv: 'csv',
  tsv: 'tsv',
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

/** Opened by Chromium's own image, audio and video viewers. */
export const MEDIA_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'bmp',
  'ico',
  'apng',
  'svg',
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
  'pdf',
  'html',
  'htm'
]

const extension = (path: string): string => /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase() ?? ''

export const OPEN_EXT = {
  test: (path: string): boolean => OPEN_EXTENSIONS.includes(extension(path))
}
export const MEDIA_EXT = {
  test: (path: string): boolean => MEDIA_EXTENSIONS.includes(extension(path))
}

/** Wraps a non-Markdown text file as a fenced code block; Markdown passes through. */
export function asMarkdown(path: string, content: string): string {
  const ext = extension(path)
  if (!Object.hasOwn(CODE_EXTENSIONS, ext)) return content
  const fence = '`'.repeat(
    Math.max(3, ...(content.match(/`+/g) ?? []).map((run) => run.length + 1))
  )
  return `${fence}${CODE_EXTENSIONS[ext] || ext}\n${content.replace(/\n$/, '')}\n${fence}\n`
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
