const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { existsSync } = require('node:fs')
const { signAsync } = require('@electron/osx-sign')

// Keep Electron's normal signing options; the native extension has its own sandbox.
exports.default = async function (options) {
  const extension = path.join(options.app, 'Contents/PlugIns/MarkyPreview.appex')
  if (existsSync(extension)) {
    // osx-sign 1.x walks .app/.framework bundles, but not .appex bundles.
    const args = [
      '--force',
      '--sign',
      options.identity,
      '--entitlements',
      path.resolve(__dirname, '../native/quick-look/Preview.entitlements'),
      '--options',
      'runtime',
      '--timestamp'
    ]
    if (options.keychain) args.push('--keychain', options.keychain)
    execFileSync('codesign', [...args, extension], { stdio: 'inherit' })
  }
  // electron-builder already excludes Contents/PlugIns from its Electron pass.
  await signAsync(options)
}
