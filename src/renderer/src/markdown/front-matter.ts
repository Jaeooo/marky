/**
 * YAML front matter (Jekyll, Hugo, Obsidian) is metadata, not prose: left alone, the
 * parser reads its closing `---` as a heading underline. Shown as a YAML code block.
 * Every line keeps its number: change marks look lines up in the file itself.
 */
export function fenceFrontMatter(source: string): string {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(source)
  // The first line must be a key, so a document that opens with a rule is left alone.
  if (!match || !/^[^\s:#-][^:\r\n]*:(?:\s|$)/.test(match[1])) return source
  const fence = '`'.repeat(
    Math.max(3, ...(match[1].match(/`+/g) ?? []).map((run) => run.length + 1))
  )
  return `${fence}yaml\n${match[1]}\n${fence}\n${source.slice(match[0].length)}`
}
