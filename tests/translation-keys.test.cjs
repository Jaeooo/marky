const assert = require('node:assert/strict')
const { readdirSync, readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')

const locales = ['en', 'ko'].map((name) => ({
  name,
  strings: JSON.parse(readFileSync(join(__dirname, `../src/shared/locales/${name}.json`), 'utf8'))
}))
const lookup = (strings, key) =>
  key
    .split('.')
    .reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), strings)
// i18next plurals live under key_other (and key_one in English).
const has = (strings, key) =>
  lookup(strings, key) !== undefined || lookup(strings, `${key}_other`) !== undefined

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

test('every literal t() key exists in every locale', () => {
  const missing = []
  for (const file of sources(join(__dirname, '../src'))) {
    const text = readFileSync(file, 'utf8')
    // Plain 'a.b' keys, and template keys checked up to their first placeholder.
    for (const match of text.matchAll(/\bt\(\s*(['`])([a-zA-Z][^'`$\s]*?)(\$\{|\1)/g)) {
      const key = match[3] === '${' ? match[2].replace(/\.$/, '') : match[2]
      if (!key.includes('.')) continue
      for (const { name, strings } of locales)
        if (!has(strings, key)) missing.push(`${name}: ${key} (${file.split(/[\\/]src[\\/]/)[1]})`)
    }
  }
  assert.deepEqual(missing, [])
})
