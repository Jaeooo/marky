/**
 * Writes out/THIRD_PARTY_NOTICES.txt: the licence texts of every package that ships in the app,
 * both the ones packed as node_modules and the ones built into out/. `npm run build` runs it and
 * electron-builder puts the file beside the app. With `--tauri` it is for the Tauri app: the Rust
 * packages too.
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const tauri = process.argv.includes('--tauri')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

/** Kept out of the app by electron-builder.yml. */
const NOT_SHIPPED = /^@napi-rs\//
/** The typography styles are built into the app's CSS and named only in the Tailwind config. */
const BUILT_IN = ['tailwindcss', '@tailwindcss/typography']

const EXTRA = {
  'libheif-js': `This app uses libheif and libde265 to show HEIC photos. Both are under the GNU Lesser General
Public License, version 3. libheif-js holds them compiled to WebAssembly, unchanged:
  libheif 1.23.7    https://github.com/strukturag/libheif/tree/v1.23.7
  libde265 1.0.15   https://github.com/strukturag/libde265/tree/v1.0.15
  build             https://github.com/catdad-experiments/libheif-emscripten/tree/v1.23.7
The library is a separate file, so it can be replaced with a changed build:
${tauri ? '  resources/libheif.mjs' : '  resources/app.asar.unpacked/node_modules/libheif-js (on a Mac under Muni.app/Contents)'}`
}

function sources(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(tsx?|css|html)$/.test(entry.name))
    .map((entry) => fs.readFileSync(path.join(entry.parentPath ?? entry.path, entry.name), 'utf8'))
    .join('\n')
}

/** The folder that Node would load the package from. */
function find(name, from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const folder = path.join(dir, 'node_modules', name)
    if (fs.existsSync(path.join(folder, 'package.json'))) return folder
    if (dir === root) return undefined
  }
}

const code = sources(path.join(root, 'src'))
const used = Object.keys(manifest.devDependencies).filter(
  (name) => name !== 'electron' && (code.includes(`'${name}`) || code.includes(`"${name}`))
)

const found = new Map()
const waiting = [...Object.keys(manifest.dependencies), ...used, ...BUILT_IN].map((name) => [
  name,
  root
])
while (waiting.length > 0) {
  const [name, from] = waiting.pop()
  if (NOT_SHIPPED.test(name) || name.startsWith('@types/')) continue
  const folder = find(name, from)
  if (!folder) continue // an optional package for another system
  const info = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'))
  const key = `${info.name} ${info.version}`
  if (found.has(key)) continue
  found.set(key, { info, folder })
  for (const next of Object.keys({ ...info.dependencies, ...info.optionalDependencies }))
    waiting.push([next, folder])
}

const parts = [...found]
  .sort(([a], [b]) => a.localeCompare(b, 'en'))
  .map(([key, { info, folder }]) => {
    const licence =
      typeof info.license === 'string'
        ? info.license
        : (info.license?.type ?? info.licenses?.map((one) => one.type).join(' or ') ?? 'not stated')
    const link = typeof info.repository === 'string' ? info.repository : info.repository?.url
    const texts = fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((file) => file.isFile() && /^(licen[cs]e|copying|notice|ofl)/i.test(file.name))
      .map((file) => fs.readFileSync(path.join(folder, file.name), 'utf8').trim())
    return [`${key}\nLicence: ${licence}${link ? `\n${link}` : ''}`, EXTRA[info.name], ...texts]
      .filter(Boolean)
      .join('\n\n')
  })

for (const file of fs.readdirSync(path.join(root, 'src/renderer/src/styles/brand')))
  if (/^LICENSE-.*\.txt$/.test(file))
    parts.push(
      `Font: ${file.slice(8, -4)}\n\n` +
        fs.readFileSync(path.join(root, 'src/renderer/src/styles/brand', file), 'utf8').trim()
    )

if (tauri) {
  const { execFileSync } = require('node:child_process')
  const args = ['metadata', '--format-version', '1', '--filter-platform', 'x86_64-pc-windows-msvc']
  const options = { cwd: path.join(root, 'src-tauri'), maxBuffer: 1 << 28 }
  for (const crate of JSON.parse(execFileSync('cargo', args, options)).packages) {
    if (!crate.source) continue // Muni itself
    const texts = fs
      .readdirSync(path.dirname(crate.manifest_path), { withFileTypes: true })
      .filter((file) => file.isFile() && /^(licen[cs]e|copying|notice|unlicense)/i.test(file.name))
      .map((file) =>
        fs.readFileSync(path.join(path.dirname(crate.manifest_path), file.name), 'utf8').trim()
      )
    const head = `${crate.name} ${crate.version}\nLicence: ${crate.license ?? 'see below'}`
    parts.push([head + (crate.repository ? `\n${crate.repository}` : ''), ...texts].join('\n\n'))
  }
}

const line = '='.repeat(80)
fs.writeFileSync(
  path.join(root, 'out/THIRD_PARTY_NOTICES.txt'),
  `Muni is made with the software below.\n\n${line}\n` + parts.join(`\n\n${line}\n`) + '\n'
)
console.log(`THIRD_PARTY_NOTICES.txt: ${parts.length} packages`)
