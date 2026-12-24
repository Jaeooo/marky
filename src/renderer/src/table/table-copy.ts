export interface CopiedCell {
  text: string
  header: boolean
  align: string
  colSpan: number
  rowSpan: number
}

const escape = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** HTML keeps merged cells and alignment; plain text is what spreadsheets read as cells. */
export function tableToClipboard(rows: CopiedCell[][]): { html: string; text: string } {
  const html = rows.map((row) => {
    const cells = row.map((cell) => {
      const tag = cell.header ? 'th' : 'td'
      const spans =
        (cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : '') +
        (cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : '')
      const align = /^(left|center|right)$/.test(cell.align)
        ? ` style="text-align:${cell.align}"`
        : ''
      // Excel would start a new row at a plain <br>.
      const text = escape(cell.text).replaceAll('\n', '<br style="mso-data-placement:same-cell">')
      return `<${tag}${spans}${align}>${text}</${tag}>`
    })
    return `<tr>${cells.join('')}</tr>`
  })
  // Merged cells leave empty ones, so that the columns below stay in line.
  const grid: string[][] = rows.map(() => [])
  rows.forEach((row, y) => {
    let x = 0
    for (const cell of row) {
      while (grid[y][x] !== undefined) x++
      for (let down = 0; down < cell.rowSpan && y + down < rows.length; down++)
        for (let right = 0; right < cell.colSpan; right++)
          grid[y + down][x + right] = down || right ? '' : cell.text.replace(/\s+/g, ' ')
    }
  })
  return {
    html: `<table border="1" style="border-collapse:collapse">${html.join('')}</table>`,
    text: grid.map((row) => Array.from(row, (cell) => cell ?? '').join('\t')).join('\r\n')
  }
}

function cellText(cell: Element): string {
  const copy = cell.cloneNode(true) as Element
  copy
    .querySelectorAll('[data-document-ui], .katex-mathml, script, style')
    .forEach((element) => element.remove())
  copy.querySelectorAll('br').forEach((element) => element.replaceWith('\n'))
  copy.querySelectorAll('img').forEach((image) => image.replaceWith(image.alt))
  return (copy.textContent ?? '').trim()
}

/** The table that was right-clicked, as it is shown now. */
export function clickedTable(target: EventTarget): { html: string; text: string } | undefined {
  const table = target instanceof Element ? target.closest('table') : null
  if (!table) return undefined
  return tableToClipboard(
    [...table.rows].map((row) =>
      [...row.cells].map((cell) => ({
        text: cellText(cell),
        header: cell.tagName === 'TH',
        align: cell.style.textAlign || cell.align,
        colSpan: cell.colSpan,
        // 0 means to the end of the table.
        rowSpan: cell.rowSpan || table.rows.length
      }))
    )
  )
}
