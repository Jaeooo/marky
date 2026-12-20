import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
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
