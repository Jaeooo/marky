import { build } from 'esbuild'
import { dirname, resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

/** One TypeScript file and all it imports, as a script. */
export async function scriptOf(entry: string, define?: Record<string, string>): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    target: 'chrome130',
    define
  })
  return outputFiles[0].text
}

/** `import text from './file?script'`: that file and all it imports, as one script to run elsewhere. */
const scriptText = {
  name: 'muni-script-text',
  enforce: 'pre' as const,
  resolveId: (source: string, importer?: string) =>
    source.endsWith('?script') && importer ? resolve(dirname(importer), source) : null,
  async load(id: string) {
    if (!id.endsWith('?script')) return null
    return `export default ${JSON.stringify(await scriptOf(id.replace(/\?script$/, '.ts')))}`
  }
}

/**
 * A Word 97 table row can leave out the colours and borders of its last cells. The library that
 * reads .doc then takes the bytes that follow for them: black cells, borders 30 points wide.
 */
export const docTables = {
  name: 'muni-doc-tables',
  transform(code: string, id: string) {
    if (!/reamkit[\\/].*doc-text\.js$/.test(id)) return null
    let fixed = code
    for (const end of ['s.op + i * 10 + 10', 'tcBase + i * 20 + 20']) {
      if (fixed.split(`${end} <= d.length`).length !== 2)
        throw new Error(`reamkit: "${end}" not found, see muni-doc-tables`)
      fixed = fixed.replace(`${end} <= d.length`, `${end} <= s.op + s.len`)
    }
    return { code: fixed, map: null }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin(), scriptText, docTables],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'convert-worker': resolve(__dirname, 'src/main/convert-worker.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/preload/index.ts') }
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    resolve: {
      alias: { '@renderer': resolve('src/renderer/src') }
    },
    plugins: [
      react(),
      {
        // The built app has no inline script, so its policy forbids them: HTML that
        // slips into a document cannot run code. (Dev needs them for hot reload.)
        name: 'muni-strict-csp',
        apply: 'build',
        transformIndexHtml: (html) => {
          const strict = html.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")
          if (strict === html) throw new Error('index.html: script-src policy not found')
          return strict
        }
      }
    ],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/renderer/index.html') }
      }
    }
  }
})
