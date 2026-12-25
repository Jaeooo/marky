import './slides-screen'
import {
  buildPresentation,
  parseZip,
  PptxViewer,
  RECOMMENDED_ZIP_LIMITS
} from '@aiden0z/pptx-renderer/browser'
import { parsePpt, renderSlideSvg } from '@file-viewer/ppt'
import type { SlidesPage } from '../../../shared/page'

// Runs in a page of its own that nobody sees (main/slides.ts). The browser lays out the slides
// there; what comes back is still HTML, so the viewer needs no script.

/** The title of a slide, or else its first words. */
function titleOf(nodes: { placeholder?: { type?: string }; textBody?: TextBody }[]): string {
  const texts = nodes.map((node) => ({
    title: /^(ctrT|t)itle$/.test(node.placeholder?.type ?? ''),
    text: (node.textBody?.paragraphs ?? [])
      .map(({ runs }) => runs.map((run) => run.text).join(''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  }))
  const { text = '' } =
    texts.find((entry) => entry.title && entry.text) ?? texts.find((entry) => entry.text) ?? {}
  return short(text)
}
function short(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > 80 ? `${line.slice(0, 80)}…` : line
}
interface TextBody {
  paragraphs: { runs: { text: string }[] }[]
}

/** A file of PowerPoint 97 to 2003. */
function oldSlides(data: ArrayBuffer, password?: string): SlidesPage {
  // Some files give a size for a part that is far too large, and are fine.
  const limits = { maxStreamBytes: Number.MAX_SAFE_INTEGER }
  const deck = parsePpt(data, { password, limits })
  const holder = document.createElement('template')
  const sections = deck.slides.map((_, at) => {
    holder.innerHTML = renderSlideSvg(deck, at, { mediaControls: false })
    for (const link of holder.content.querySelectorAll('a')) {
      link.removeAttribute('target')
      const [, slide] = /^#pptjs-(?:slide=)?(\w+)$/.exec(link.getAttribute('href') ?? '') ?? []
      if (!slide) continue
      const last = deck.slides.length - 1
      const places: Record<string, number> = { first: 0, previous: at - 1, next: at + 1, last }
      const to = Math.min(last, Math.max(0, places[slide] ?? Number(slide)))
      // The script in the reader's page follows these: page-script.ts.
      if (to >= 0) link.setAttribute('href', `#muni-chapter-${to}:`)
      else link.removeAttribute('href')
    }
    return `<section class="sheet" id="muni-chapter-${at}">${holder.innerHTML}</section>`
  })
  return {
    html: sections.join('\n'),
    pictures: [],
    ...deck.size,
    titles: deck.slides.map(({ name, shapes }) =>
      short(name || shapes.find(({ text }) => text?.sourceText?.trim())?.text?.sourceText || '')
    )
  }
}

/** Names on more than one level leave a chart empty: the innermost level alone is drawn. */
const withPlainNames = (chart: string): string =>
  chart.replace(/<c:multiLvlStrRef>([\s\S]*?)<\/c:multiLvlStrRef>/g, (_, names: string) => {
    const [, count = ''] = /(<c:ptCount\b[^>]*>)/.exec(names) ?? []
    const [, points = ''] = /<c:lvl>([\s\S]*?)<\/c:lvl>/.exec(names) ?? []
    const [formula = ''] = /<c:f>[\s\S]*?<\/c:f>/.exec(names) ?? []
    return `<c:strRef>${formula}<c:strCache>${count}${points}</c:strCache></c:strRef>`
  })

const wait = (time: number): Promise<void> => new Promise((done) => setTimeout(done, time))

async function muniSlides(file: string, password?: string): Promise<SlidesPage | string> {
  const container = document.body.appendChild(document.createElement('div'))
  const data = await (await fetch(file)).arrayBuffer()
  if (new DataView(data).getUint32(0) === 0xd0cf11e0)
    try {
      return oldSlides(data, password)
    } catch (error) {
      // Only the message of an error reaches main, and it is its code that says what is wrong.
      return `${(error as { code?: string }).code}: ${(error as Error).message}`
    }
  const files = await parseZip(data, RECOMMENDED_ZIP_LIMITS)
  for (const [name, xml] of files.charts) files.charts.set(name, withPlainNames(xml))
  const viewer = new PptxViewer(container, {
    externalMedia: 'block',
    fitMode: 'none',
    pdfjs: false
  })
  viewer.load(buildPresentation(files))
  await viewer.renderList({ windowed: false })
  // The charts start a moment later, and take a second to grow to their size.
  await wait(300)
  if (container.querySelector('canvas')) await wait(1200)

  // A row that needs more room than the file says makes its table taller, as in PowerPoint.
  for (const table of container.querySelectorAll('table'))
    table.parentElement?.style.setProperty('overflow', 'visible')
  for (const canvas of container.querySelectorAll('canvas')) {
    const picture = new Image()
    picture.src = canvas.toDataURL()
    picture.style.cssText = canvas.style.cssText
    canvas.replaceWith(picture)
  }
  // The script in the reader's page follows these, as it does between chapters: page-script.ts.
  for (const jump of container.querySelectorAll('[role="link"][title^="Go to slide "]')) {
    const link = document.createElement('a')
    link.href = `#muni-chapter-${Number(jump.getAttribute('title')!.slice(12)) - 1}:`
    link.style.cssText = (jump as HTMLElement).style.cssText
    link.append(...jump.childNodes)
    jump.replaceWith(link)
  }
  for (const link of container.querySelectorAll('a')) link.removeAttribute('target')

  const slides = [...container.querySelectorAll<HTMLElement>('[data-slide-index]')]
  let html = slides
    .map((slide, at) => {
      const sheet = slide.firstElementChild as HTMLElement
      sheet.style.boxShadow = ''
      return `<section class="sheet" id="muni-chapter-${at}">${sheet.outerHTML}</section>`
    })
    .join('\n')
  const pictures: SlidesPage['pictures'] = []
  for (const url of new Set(html.match(/blob:[^"'&)\s]+/g))) {
    const picture = await (await fetch(url)).blob()
    const name = `picture-${pictures.length}.${/^image\/(\w+)/.exec(picture.type)?.[1] ?? 'bin'}`
    pictures.push({ name, data: new Uint8Array(await picture.arrayBuffer()) })
    html = html.split(url).join(name)
  }
  return {
    html,
    pictures,
    width: viewer.slideWidth,
    height: viewer.slideHeight,
    titles: (viewer.presentationData?.slides ?? []).map(({ nodes }) => titleOf(nodes))
  }
}

Object.assign(globalThis, { muniSlides })
