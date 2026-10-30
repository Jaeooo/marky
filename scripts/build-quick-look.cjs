const { execFileSync } = require('node:child_process')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const postcss = require('postcss')
const tailwind = require('tailwindcss')

async function buildResources(projectDir, resourcesDir) {
  mkdirSync(resourcesDir, { recursive: true })
  await esbuild.build({
    entryPoints: [path.join(projectDir, 'src/quick-look/render.ts')],
    outfile: path.join(resourcesDir, 'render.js'),
    bundle: true,
    format: 'iife',
    globalName: 'MarkyPreview',
    platform: 'browser',
    // Worker exports use pure entity tables rather than document.createElement.
    conditions: ['worker', 'browser'],
    mainFields: ['module', 'main'],
    target: 'safari15',
    minify: true
  })
  const tokens = postcss.parse(
    readFileSync(path.join(projectDir, 'src/renderer/src/styles/tokens.css'), 'utf8')
  )
  tokens.walkRules('.dark', (rule) => {
    const media = postcss.atRule({ name: 'media', params: '(prefers-color-scheme: dark)' })
    rule.replaceWith(media)
    rule.selector = ':root'
    media.append(rule)
  })
  const config = require(path.join(projectDir, 'tailwind.config.js'))
  const input = readFileSync(path.join(projectDir, 'native/quick-look/preview.css'), 'utf8')
  const css = await postcss([
    tailwind({
      ...config,
      darkMode: 'media',
      content: [{ raw: '<article class="prose dark:prose-invert"></article>', extension: 'html' }]
    })
  ]).process(input, { from: undefined })
  writeFileSync(path.join(resourcesDir, 'preview.css'), tokens.toString() + '\n' + css.css)
}

async function buildQuickLook({ projectDir, outputDir, arch, version }) {
  if (process.platform !== 'darwin') throw new Error('Quick Look builds require macOS and Xcode.')
  const targetArch = { arm64: 'arm64', x64: 'x86_64' }[arch]
  if (!targetArch) throw new Error(`Unsupported Quick Look architecture: ${arch}`)
  const contents = path.join(outputDir, 'Contents')
  const executable = path.join(contents, 'MacOS/MarkyPreview')
  mkdirSync(path.dirname(executable), { recursive: true })
  await buildResources(projectDir, path.join(contents, 'Resources'))
  const template = readFileSync(path.join(projectDir, 'native/quick-look/Info.plist'), 'utf8')
  if (!/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(version))
    throw new Error('Quick Look needs a numeric bundle version.')
  writeFileSync(path.join(contents, 'Info.plist'), template.replaceAll('__VERSION__', version))
  const sdk = execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-path'], {
    encoding: 'utf8'
  }).trim()
  execFileSync(
    'xcrun',
    [
      'swiftc',
      '-O',
      '-parse-as-library',
      '-application-extension',
      '-target',
      `${targetArch}-apple-macos12.0`,
      '-sdk',
      sdk,
      '-module-name',
      'MarkyPreview',
      '-framework',
      'Foundation',
      '-framework',
      'JavaScriptCore',
      '-framework',
      'QuickLookUI',
      '-Xlinker',
      '-e',
      '-Xlinker',
      '_NSExtensionMain',
      path.join(projectDir, 'native/quick-look/MarkdownRenderer.swift'),
      path.join(projectDir, 'native/quick-look/PreviewProvider.swift'),
      '-o',
      executable
    ],
    { stdio: 'inherit' }
  )
  console.log(`Quick Look extension built: ${outputDir} (${arch})`)
}

module.exports = { buildResources, buildQuickLook }

if (require.main === module) {
  const projectDir = path.resolve(__dirname, '..')
  const arch = process.argv[2] || process.arch
  buildQuickLook({
    projectDir,
    outputDir: path.join(projectDir, 'release/quick-look', arch, 'MarkyPreview.appex'),
    arch,
    version: require('../package.json').version
  }).catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
