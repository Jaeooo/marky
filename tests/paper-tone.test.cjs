const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')

const css = readFileSync('src/renderer/src/styles/paper.css', 'utf8')
const tokens = readFileSync('src/renderer/src/styles/tokens.css', 'utf8')

/** The colors of a block, as [r, g, b]. */
const colors = (block) =>
  Object.fromEntries(
    [...block.matchAll(/--color-([\w-]+): (\d+) (\d+) (\d+);/g)].map(([, name, ...rgb]) => [
      name,
      rgb.map(Number)
    ])
  )
const light = colors(tokens.slice(tokens.indexOf(':root'), tokens.indexOf('.dark')))
const tone = (name) => ({
  ...light,
  ...colors(css.slice(css.indexOf(`[data-paper='${name}']`)).split('}')[0])
})

const mix = (a, b, part) => a.map((value, i) => value * (1 - part) + b[i] * part)
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((value) =>
    value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4
  )
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

for (const name of ['warm', 'gray']) {
  test(`text on ${name} paper keeps the contrast of WCAG AA`, () => {
    const c = tone(name)
    for (const ground of ['canvas', 'panel', 'chrome', 'hover'])
      for (const text of ['ink', 'muted'])
        assert.ok(contrast(c[text], c[ground]) >= 4.5, `${text} on ${ground}`)
    assert.ok(contrast(c.danger, c.canvas) >= 4.5, 'danger')
    assert.ok(contrast(c['accent-ink'], c.accent) >= 4.5, 'accent')
    for (const mark of ['search-match', 'search-active'])
      assert.ok(contrast(c['search-ink'], c[mark]) >= 4.5, mark)
  })

  test(`code on ${name} paper keeps WCAG AA, or reads better than on white where that has less`, async () => {
    const { default: theme } = await import('@shikijs/themes/light-plus')
    const darker = Number(/--shiki-light, currentcolor\), black (\d+)%/.exec(css)[1]) / 100
    const c = tone(name)
    const ground = (paper) => mix(paper.canvas, paper.panel, 0.6) // .code-block
    const used = theme.tokenColors.flatMap(({ settings }) => settings.foreground ?? [])
    assert.ok(used.length > 10)
    for (const hex of new Set(used)) {
      const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
      const least = Math.min(4.5, contrast(rgb, ground(light)))
      assert.ok(contrast(mix(rgb, [0, 0, 0], darker), ground(c)) >= least, hex)
    }
  })
}
