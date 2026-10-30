// Explicit trial build only. Normal packaging continues to use the HTML provider.
const { execFileSync } = require('node:child_process')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')

const project = path.resolve(__dirname, '..')
const output = process.argv[2]
const arch = process.argv[3] || process.arch
if (!output || !path.isAbsolute(output) || !['arm64', 'x64'].includes(arch)) {
  throw new Error('Usage: node scripts/build-quick-look-native-trial.cjs /absolute/MarkyPreview.appex [arm64|x64]')
}
const contents = path.join(output, 'Contents')
mkdirSync(path.join(contents, 'MacOS'), { recursive: true })
const template = readFileSync(path.join(project, 'native/quick-look/Info.plist'), 'utf8')
writeFileSync(path.join(contents, 'Info.plist'), template
  .replaceAll('__VERSION__', require('../package.json').version)
  .replace('<string>PreviewProvider</string>', '<string>NativePreviewController</string>')
  .replace('<key>QLIsDataBasedPreview</key><true/>', '<key>QLIsDataBasedPreview</key><false/>'))
const sdk = execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-path'], { encoding: 'utf8' }).trim()
execFileSync('xcrun', [
  'swiftc', '-O', '-parse-as-library', '-application-extension',
  '-target', `${arch === 'x64' ? 'x86_64' : arch}-apple-macos12.0`, '-sdk', sdk,
  '-module-name', 'MarkyPreview', '-framework', 'AppKit', '-framework', 'QuickLookUI',
  '-Xlinker', '-e', '-Xlinker', '_NSExtensionMain',
  path.join(project, 'native/quick-look/experimental/NativeMarkdown.swift'),
  path.join(project, 'native/quick-look/experimental/NativePreviewController.swift'),
  '-o', path.join(contents, 'MacOS/MarkyPreview')
], { stdio: 'inherit' })
console.log(`Native trial built: ${output}`)
