const PARTS = new RegExp(
  [
    /```[\s\S]*?(?:```|$(?![\s\S]))|`[^`\n]+`/, // Code.
    /\\\$/, // A dollar sign already escaped.
    /(?<indent>[ \t]*)(?:\\\[(?<bracket>[\s\S]+?)\\\]|\$\$(?<display>[\s\S]+?)\$\$)(?<after>[ \t]*)/,
    /\$\$[\s\S]*/, // A formula still being written.
    /\\\((?<paren>.+?)\\\)/,
    // Pandoc's rule tells math from money: no space inside the signs, no digit after them.
    /\$(?![\s$])(?:\\.|[^\\$\n])*(?<!\s)\$(?!\d)/,
    /(?<money>\$)/
  ]
    .map((part) => part.source)
    .join('|'),
  'gm'
)

/**
 * A model's formulas as remark-math reads them. Models also write \(x\) and \[x\], put $$x$$
 * on one line for a formula of its own, and mean money by a dollar sign: "$300 and $50"
 * would turn the words between into a formula.
 */
export function answerMath(text: string): string {
  return text.replace(PARTS, (part, ...rest) => {
    const { indent, bracket, display, after, paren, money } = rest.at(-1) as Record<string, string>
    if (money) return '\\$'
    if (paren) return `$${paren.trim()}$`
    const formula = bracket ?? display
    if (formula === undefined) return part
    const at = rest.at(-3) as number
    const ownLine =
      /(^|\n)$/.test(text.slice(0, at)) && /^(\n|$)/.test(text.slice(at + part.length))
    if (!ownLine && !formula.includes('\n')) return `${indent}$$${formula.trim()}$$${after}`
    const lines = formula.includes('\n')
      ? formula.replace(/^[ \t]*\n|\n[ \t]*$/g, '')
      : indent + formula.trim()
    return `${indent}$$\n${lines}\n${indent}$$`
  })
}
