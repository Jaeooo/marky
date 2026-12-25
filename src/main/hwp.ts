import type { HwpDocument } from '@rhwp/core'
import { readFile } from 'fs/promises'
import { LOCKED, sheetsPage, type OutlineEntry } from './convert'
import { joinLetters, ownIds, plainFormulas, shareFonts, type TextRun } from './hwp-page'

let ready: Promise<typeof import('@rhwp/core')> | undefined

function engine(): Promise<typeof import('@rhwp/core')> {
  return (ready ??= (async () => {
    const rhwp = await import('@rhwp/core')
    // The engine asks for the width of text it has no numbers for. There is no screen here to
    // measure on, so wide letters count as one and the others as half.
    Object.assign(globalThis, {
      measureTextWidth: (font: string, text: string) =>
        Number(/([\d.]+)px/.exec(font)?.[1] ?? 10) *
        [...text].reduce((width, letter) => width + (letter > '⺀' ? 1 : 0.5), 0)
    })
    rhwp.initSync({ module: await readFile(require.resolve('@rhwp/core/rhwp_bg.wasm')) })
    return rhwp
  })())
}

async function open(path: string, password?: string): Promise<HwpDocument> {
  const { HwpDocument } = await engine()
  try {
    const data = new Uint8Array(await readFile(path))
    return password === undefined
      ? new HwpDocument(data)
      : HwpDocument.openWithPassword(data, password)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(/비밀번호가 (필요|일치)/.test(reason) ? LOCKED : reason)
  }
}

/** The document as one page, with a sheet for each of its pages. */
export async function hwpPage(path: string, password?: string): Promise<string> {
  const document = await open(path, password)
  try {
    // A formula at the top of a page can reach over its margin, and would lose its first line.
    document.setClipEnabled(false)
    const size = { width: 0, height: 0 }
    const pages: string[] = []
    for (let page = 0; page < document.pageCount(); page++) {
      const { width, height } = JSON.parse(document.getPageInfo(page)) as typeof size
      size.width = Math.max(size.width, width)
      size.height = Math.max(size.height, height)
      const { runs } = JSON.parse(document.getPageTextLayout(page)) as { runs: TextRun[] }
      // shortcut: a turned page prints on paper as wide as the widest page and as high as the
      // highest; give each size an @page of its own when Electron can print those together.
      const svg = ownIds(joinLetters(plainFormulas(document.renderPageSvg(page)), runs), page)
      const style = `width:${Math.ceil(width)}px;height:${Math.ceil(height)}px`
      pages.push(
        `<section class="sheet" id="muni-chapter-${page}" style="${style}">${svg}</section>`
      )
    }
    const { svg, css } = shareFonts(pages.join('\n'))
    const { outline } = JSON.parse(document.getOutlineNavigation()) as {
      outline: { level: number; number: string; title: string; page: number }[]
    }
    return sheetsPage(
      path,
      `<style>${css}</style>${svg}`,
      size,
      outline
        .filter(({ title }) => title.trim())
        .map(({ level, number, title, page }): OutlineEntry => [
          `${number} ${title}`.replace(/\s+/g, ' ').trim(),
          level,
          page - 1,
          ''
        ])
    )
  } finally {
    document.free()
  }
}

/** All the words of the document, those in its tables and boxes too. */
export async function hwpText(path: string, password?: string): Promise<string> {
  const document = await open(path, password)
  try {
    return JSON.parse(document.getTextFileUnicode()) as string
  } finally {
    document.free()
  }
}
