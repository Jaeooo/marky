import type { Element, Nodes } from 'hast'

const elements = (node: Element, ...tags: string[]): Element[] =>
  node.children.filter(
    (child): child is Element => child.type === 'element' && tags.includes(child.tagName)
  )

const text = (node: Nodes): string => {
  if (node.type === 'text') return node.value
  if (!('children' in node)) return ''
  // KaTeX writes a formula twice.
  if (node.type === 'element' && String(node.properties.className).includes('katex-mathml'))
    return ''
  return node.children.map(text).join('')
}

export interface TableModel {
  header: string[]
  /** The text of the body's cells, in the order of the document. */
  rows: string[][]
}

/** A plain table with one header row; null for one with merged cells or another shape. */
export function readTable(table: Element): TableModel | null {
  const heads = elements(table, 'thead')
  const bodies = elements(table, 'tbody')
  if (heads.length !== 1 || bodies.length !== 1) return null
  const cellsOf = (row: Element): Element[] => elements(row, 'th', 'td')
  const [header, ...more] = elements(heads[0], 'tr').map(cellsOf)
  const rows = elements(bodies[0], 'tr').map(cellsOf)
  if (!header?.length || more.length) return null
  const merged = (cell: Element): boolean =>
    Number(cell.properties.colSpan ?? 1) !== 1 || Number(cell.properties.rowSpan ?? 1) !== 1
  if ([header, ...rows].some((row) => row.length !== header.length || row.some(merged))) return null
  return { header: header.map(text), rows: rows.map((row) => row.map(text)) }
}

/** The widest a column asks for before its text may wrap. */
const MAX_COLUMN_EM = 9

/** About how wide each column's text is, in em, as far as it should not be squeezed. */
export function columnWidths({ header, rows }: TableModel): number[] {
  return header.map((title, column) => {
    let widest = 0
    for (const value of [title, ...rows.map((row) => row[column])]) {
      let width = 0
      for (const char of value.trim()) {
        width += char > '\u1100' ? 0.95 : 0.62
        if (width >= MAX_COLUMN_EM) return MAX_COLUMN_EM
      }
      widest = Math.max(widest, width)
    }
    // With the space between the columns.
    return Math.round((widest + 1.2) * 10) / 10
  })
}
