/**
 * Puts what the Tauri app needs beside its executable into `<folder>/resources`: the library for
 * HEIC photos, which its LGPL licence wants as a file that can be replaced, and the licences.
 * `npm run tauri:build` runs it for the build folder, scripts/package-tauri.cjs for the installer.
 */
const { execFileSync } = require('node:child_process')
const { cpSync, copyFileSync, mkdirSync, rmSync } = require('node:fs')
const { join, resolve } = require('node:path')

const root = join(__dirname, '..')

module.exports = function tauriFiles(folder, { licences = true } = {}) {
  const resources = join(folder, 'resources')
  rmSync(resources, { recursive: true, force: true })
  mkdirSync(resources, { recursive: true })
  const heif = join(root, 'node_modules/libheif-js/libheif-wasm/libheif-bundle.mjs')
  copyFileSync(heif, join(resources, 'libheif.mjs'))
  if (!licences) return
  const notices = join(root, 'scripts/third-party-notices.cjs')
  execFileSync(process.execPath, [notices, '--tauri'], { stdio: 'inherit' })
  copyFileSync(
    join(root, 'out/THIRD_PARTY_NOTICES.txt'),
    join(resources, 'THIRD_PARTY_NOTICES.txt')
  )
  const slides = join(root, 'node_modules/@aiden0z/pptx-renderer')
  for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'licenses'])
    cpSync(join(slides, name), join(resources, 'licenses/pptx-renderer', name), { recursive: true })
}

if (require.main === module) module.exports(resolve(process.argv[2]), { licences: false })
