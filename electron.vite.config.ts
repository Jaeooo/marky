import { build } from 'esbuild'
import { dirname, resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

/** `import text from './file?script'`: that file and all it imports, as one script to run elsewhere. */
const scriptText = {
  name: 'muni-script-text',
  enforce: 'pre' as const,
  resolveId: (source: string, importer?: string) =>
    source.endsWith('?script') && importer ? resolve(dirname(importer), source) : null,
  async load(id: string) {
    if (!id.endsWith('?script')) return null
    const { outputFiles } = await build({
      entryPoints: [id.replace(/\?script$/, '.ts')],
      bundle: true,
      write: false,
      minify: true,
      format: 'iife',
      target: 'chrome130'
    })
    return `export default ${JSON.stringify(outputFiles[0].text)}`
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin(), scriptText],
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
