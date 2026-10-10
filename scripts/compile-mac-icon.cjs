const { execFileSync } = require('node:child_process')
const path = require('node:path')

// Compile before signing so macOS uses the native icon instead of wrapping the
// legacy bitmap in an additional gray tile. actool also creates the ICNS fallback.
exports.default = function (context) {
  if (context.electronPlatformName !== 'darwin') return

  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  execFileSync(
    'xcrun',
    [
      'actool',
      path.join(context.packager.projectDir, 'build/icon.icon'),
      '--compile', path.join(app, 'Contents/Resources'),
      '--app-icon', 'icon',
      '--platform', 'macosx',
      '--target-device', 'mac',
      '--minimum-deployment-target', '11.0',
      '--output-partial-info-plist', path.join(context.appOutDir, 'icon-info.plist'),
      '--output-format', 'human-readable-text'
    ],
    { stdio: 'inherit' }
  )
}
