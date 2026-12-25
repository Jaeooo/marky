import './slides-screen'
import {
  buildPresentation,
  parseZip,
  PptxViewer,
  RECOMMENDED_ZIP_LIMITS
} from '@aiden0z/pptx-renderer/browser'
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
  return text.length > 80 ? `${text.slice(0, 80)}…` : text
}
interface TextBody {
  paragraphs: { runs: { text: string }[] }[]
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

async function muniSlides(file: string): Promise<SlidesPage> {
  const container = document.body.appendChild(document.createElement('div'))
  const data = await (await fetch(file)).arrayBuffer()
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
