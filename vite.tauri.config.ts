import { resolve } from 'path'
import { defineConfig, mergeConfig, type UserConfig } from 'vite'
import electron from './electron.vite.config'

const preload = resolve(__dirname, 'src/preload/index.ts')

/** The same pages as Electron's, with src/tauri/electron.ts in Electron's place. */
export default defineConfig(
  mergeConfig((electron as { renderer: UserConfig }).renderer, {
    root: resolve(__dirname, 'src/renderer'),
    define: { 'process.argv': 'window.__MUNI_ARGV__' },
    resolve: { alias: { electron: resolve(__dirname, 'src/tauri/electron.ts') } },
    plugins: [
      {
        // Electron ran the preload script before the page; here the page's first import does.
        name: 'muni-preload',
        enforce: 'pre',
        transform: (code: string, id: string) =>
          id.replace(/\\/g, '/').endsWith('/src/renderer/src/main.tsx')
            ? { code: `import ${JSON.stringify(preload)}\n${code}`, map: null }
            : null
      }
    ],
    build: {
      outDir: resolve(__dirname, 'out/tauri'),
      emptyOutDir: true,
      target: 'chrome130',
      reportCompressedSize: false
    }
  } satisfies UserConfig)
)
