/**
 * Compiles the Tauri app. The compiler writes the places of source files into the executable;
 * this keeps the home folder of whoever builds it out of them.
 */
const { spawnSync } = require('node:child_process')
const { homedir } = require('node:os')
const { join } = require('node:path')

const root = join(__dirname, '..')
const flags = [
  [homedir(), '~'],
  [root, 'muni']
].map(([from, to]) => `--remap-path-prefix=${from}=${to}`)
const { status } = spawnSync(
  'cargo',
  ['build', '--release', '--manifest-path', join(root, 'src-tauri/Cargo.toml')],
  { stdio: 'inherit', env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') } }
)
process.exitCode = status ?? 1
