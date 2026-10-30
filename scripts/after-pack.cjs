const path = require('node:path')
const { buildQuickLook } = require('./build-quick-look.cjs')
const compileIcon = require('./compile-mac-icon.cjs').default

exports.default = async function (context) {
  if (context.electronPlatformName !== 'darwin') return
  compileIcon(context)
  const arch = { 1: 'x64', 3: 'arm64' }[context.arch]
  await buildQuickLook({
    projectDir: context.packager.projectDir,
    outputDir: path.join(
      context.appOutDir,
      `${context.packager.appInfo.productFilename}.app`,
      'Contents/PlugIns/MarkyPreview.appex'
    ),
    arch,
    version: context.packager.appInfo.version
  })
}
