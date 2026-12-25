/**
 * Makes the Windows installer of the Tauri app in dist/tauri, after `npm run tauri:build`. It is
 * the Electron app's installer around another executable: same id, folder, shortcuts and update
 * feed (latest.yml), so an installed Electron version updates itself to this one.
 * More options go to electron-builder, such as -c.appId=... for a trial beside an installed Muni.
 */
const { copyFileSync, mkdirSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { spawnSync } = require('node:child_process')
const tauriFiles = require('./tauri-files.cjs')

const root = join(__dirname, '..')
const more = process.argv.slice(2)
const name = more.find((arg) => arg.startsWith('-c.productName='))?.split('=')[1] ?? 'Muni'
const out = join(root, 'dist/tauri')
const app = join(out, 'app')
rmSync(app, { recursive: true, force: true })
mkdirSync(app, { recursive: true })
copyFileSync(join(root, 'src-tauri/target/release/muni.exe'), join(app, `${name}.exe`))
copyFileSync(join(root, 'LICENSE'), join(app, 'LICENSE.txt'))
tauriFiles(app)
const { status } = spawnSync(
  process.execPath,
  [
    join(root, 'node_modules/electron-builder/cli.js'),
    ...['--win', 'nsis', '--prepackaged', app, '--publish', 'never'],
    `-c.directories.output=${out}`,
    // Only electron-updater used it.
    '-c.nsis.packElevateHelper=false',
    ...more
  ],
  { cwd: root, stdio: 'inherit' }
)
process.exitCode = status ?? 1
