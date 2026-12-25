import { dirname, resolve } from 'path'
import { defineConfig, mergeConfig, type Plugin, type UserConfig } from 'vite'
import electron, { docTables, scriptOf } from './electron.vite.config'

const here = (path: string): string => resolve(__dirname, path)

/**
 * The frame that draws slides (src/tauri/slides-frame.ts). Its script is the only one that runs
 * there, and it reaches nothing but what it is given.
 */
const slidesFrame: Plugin = {
  name: 'muni-slides-frame',
  async generateBundle() {
    const policy =
      "default-src 'none'; script-src 'self'; connect-src blob: data:; img-src blob: data:; font-src blob: data:; style-src 'unsafe-inline'"
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"></head><body><script src="/slides.js"></script></body></html>`
    this.emitFile({ type: 'asset', fileName: 'slides.html', source: html })
    const source = await scriptOf(here('src/tauri/slides-frame.ts'))
    this.emitFile({ type: 'asset', fileName: 'slides.js', source })
  }
}

/**
 * `import run from './file?for-window'`: the file and all it imports as a function. In them each
 * of these names means the one of the window that the function is given.
 */
const OF_WINDOW = [
  ...['document', 'getSelection', 'getComputedStyle', 'scrollBy', 'innerHeight', 'innerWidth'],
  ...['CSS', 'CSSStyleSheet', 'Highlight', 'Node', 'NodeFilter', 'Element', 'HTMLDetailsElement'],
  'globalThis'
]
const forWindow = {
  name: 'muni-for-window',
  enforce: 'pre' as const,
  resolveId: (source: string, importer?: string) =>
    source.endsWith('?for-window') && importer ? resolve(dirname(importer), source) : null,
  async load(id: string) {
    if (!id.endsWith('?for-window')) return null
    const define = Object.fromEntries(OF_WINDOW.map((name) => [name, `muniWindow.${name}`]))
    const script = await scriptOf(id.replace(/\?for-window$/, '.ts'), define)
    return `export default (muniWindow) => {${script}}`
  }
}

/**
 * The library for HEIC photos is a file beside the app (scripts/tauri-files.cjs), which
 * src-tauri/src/files.rs answers with.
 */
const heifFile: Plugin = {
  name: 'muni-heif-file',
  enforce: 'pre',
  resolveId: (source) => (source === 'libheif-js/wasm-bundle.js' ? '\0libheif' : null),
  load: (id) =>
    id === '\0libheif'
      ? "const file = '/libheif.mjs'\nexport default (await import(/* @vite-ignore */ file)).default()"
      : null
}

/** The same pages as Electron's, with src/tauri/electron.ts in Electron's place. */
export default defineConfig(
  mergeConfig((electron as { renderer: UserConfig }).renderer, {
    root: here('src/renderer'),
    define: { 'process.argv': 'window.__MUNI_ARGV__', 'require.resolve': 'String' },
    resolve: {
      alias: [
        { find: /^electron$/, replacement: here('src/tauri/electron.ts') },
        { find: /^\.\/components\/HtmlView$/, replacement: here('src/tauri/HtmlView.tsx') },
        { find: /^\.\/html-search-engine$/, replacement: here('src/tauri/frame-search.ts') },
        // What the document converters use of Node.
        { find: /^events$/, replacement: here('node_modules/events/events.js') },
        { find: /^(node:)?fs(\/promises)?$/, replacement: here('src/tauri/node/fs.ts') },
        {
          find: /^(node:)?(path|url|zlib|crypto|timers)$/,
          replacement: here('src/tauri/node/$2.ts')
        }
      ]
    },
    plugins: [
      slidesFrame,
      forWindow,
      {
        // Electron ran the preload script before the page; here the page's first import does.
        name: 'muni-preload',
        enforce: 'pre',
        transform: (code: string, id: string) =>
          id.replace(/\\/g, '/').endsWith('/src/renderer/src/main.tsx')
            ? {
                code: `import ${JSON.stringify(here('src/preload/index.ts'))}\nimport ${JSON.stringify(here('src/tauri/start.ts'))}\n${code}`,
                map: null
              }
            : null
      }
    ],
    worker: { format: 'es', plugins: () => [docTables, heifFile] },
    build: {
      outDir: here('out/tauri'),
      emptyOutDir: true,
      target: 'chrome130',
      reportCompressedSize: false
    }
  } satisfies UserConfig)
)
