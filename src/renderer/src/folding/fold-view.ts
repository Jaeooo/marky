import {
  readSections,
  sectionsAround,
  sectionsToFold,
  toFolded,
  toUnfolded,
  type FoldEdge,
  type FoldedRun,
  type Section
} from './sections'
import type { FoldMenuState } from '../../../shared/context-menu'

const HIDDEN = 'data-fold-hidden'

interface Memory {
  folded: Set<string>
  /** The last saved place, both ways: content that loads late cannot move it on return. */
  place?: { unfolded: number; top: number }
}

/** Folds by file, for as long as this tab lives: links and Back find them as they were. */
const memory = new Map<string, Memory>()
const views = new WeakMap<Element, FoldView>()

/** Folds sections by attributes on the rendered elements; React never renders for it. */
export class FoldView {
  private memory: Memory
  private sections: Section[] = []
  private runs: FoldedRun[] = []
  private hidden = new Set<Element>()
  /** How much each fold takes out of the page, by heading, in the layout named here. */
  private gains = new Map<Element, number>()
  private layout = ''
  /** The document's own height while room is held below it. */
  private roomOver: number | null = null
  private menuHeading: Element | null = null
  private observer: MutationObserver

  constructor(
    private article: HTMLElement,
    private scroller: HTMLElement,
    path: string
  ) {
    this.memory = memory.get(path) ?? { folded: new Set() }
    memory.set(path, this.memory)
    views.set(article, this)
    article.addEventListener('click', this.onClick)
    scroller.addEventListener('scroll', this.releaseRoom, { passive: true })
    this.observer = new MutationObserver((records) => {
      if (!this.runs.length) return
      if (records.some(({ target }) => target instanceof Element && target.closest(`[${HIDDEN}]`)))
        this.gains.clear()
      // A diagram that failed to draw is a new element, not hidden yet.
      if (records.some((record) => record.target === article)) this.draw()
    })
    this.observer.observe(article, { childList: true, subtree: true })
  }

  dispose(): void {
    this.article.removeEventListener('click', this.onClick)
    this.scroller.removeEventListener('scroll', this.releaseRoom)
    this.observer.disconnect()
    views.delete(this.article)
  }

  /** The document was rendered (again): fold what was folded. */
  apply(): void {
    this.gains.clear()
    this.draw()
  }

  /** Open whatever hides a place. A folded heading that is itself the place opens too. */
  open(node: Node): void {
    if (!this.runs.length) return
    const own = node instanceof Element ? node.closest('[data-fold]') : null
    let last = this.sections.length - 1
    while (
      last >= 0 &&
      this.sections[last].heading !== own &&
      !(
        this.sections[last].heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    )
      last--
    const inHidden = [...this.hidden].some((element) => element.contains(node))
    const around = inHidden ? sectionsAround(this.sections, last) : []
    const ids = around.map((section) => section.heading.id)
    if (own) ids.push(own.id)
    if (ids.map((id) => this.memory.folded.delete(id)).some(Boolean)) this.change()
  }

  menuState(target: EventTarget | null): FoldMenuState | undefined {
    this.menuHeading = target instanceof Element ? target.closest('[data-fold]') : null
    if (!this.menuHeading) return undefined
    const { folded } = this.memory
    return {
      canFold: sectionsToFold(this.sections).some(({ heading }) => !folded.has(heading.id)),
      canUnfold: this.runs.length > 0
    }
  }

  setAll(fold: boolean): void {
    const heading = this.menuHeading
    if (!heading?.isConnected) return
    this.keepPlace(heading, () => {
      const { folded } = this.memory
      if (fold) for (const section of sectionsToFold(this.sections)) folded.add(section.heading.id)
      else folded.clear()
    })
  }

  /** Saved positions count the hidden parts too, so they are right whatever is folded later. */
  unfoldedTop(top: number): number {
    if (!this.runs.length) return top
    const unfolded = toUnfolded(this.edges(), top)
    this.memory.place = { unfolded, top }
    return unfolded
  }

  /** How far down the document can scroll, as if nothing were folded. */
  unfoldedEnd(end: number): number {
    return this.runs.length ? toUnfolded(this.edges(), end) : end
  }

  /** The scroll position for a saved one; opens the section that hides it. */
  topFor(unfolded: number): number {
    const { place } = this.memory
    if (this.runs.length && place?.unfolded === unfolded) return place.top
    for (;;) {
      const top = this.runs.length ? toFolded(this.edges(), unfolded) : unfolded
      if (typeof top === 'number') return top
      this.memory.folded.delete(top.id)
      this.change()
    }
  }

  private onClick = (event: MouseEvent): void => {
    if (!(event.target instanceof Element)) return
    const heading = event.target.closest('[data-fold]')
    if (!heading) return
    const button = event.target.closest('.fold-toggle')
    // The link around a folded heading's text opens it in place instead of going there.
    const ownLink =
      heading.getAttribute('data-fold') === 'closed' &&
      event.target.closest('a')?.parentElement === heading
    if (!button && !ownLink) return
    event.preventDefault()
    event.stopPropagation()
    this.keepPlace(heading, () => {
      const { folded } = this.memory
      if (!folded.delete(heading.id)) folded.add(heading.id)
    })
  }

  /** Bring the elements in line with the folds. */
  private draw(): void {
    const { folded } = this.memory
    const { sections, runs } = readSections(this.article, folded)
    // A section on screen is measured as it goes, so that no layout is needed for it later.
    if (runs.length) this.checkLayout()
    const spans = new Map<FoldedRun, number>()
    for (const run of runs)
      if (run.heading.getAttribute('data-fold') !== 'closed') spans.set(run, this.span(run))

    const hidden = new Map(runs.flatMap((run) => run.hidden.map((element) => [element, run])))
    for (const element of this.hidden) if (!hidden.has(element)) element.removeAttribute(HIDDEN)
    for (const element of hidden.keys())
      if (!this.hidden.has(element)) element.setAttribute(HIDDEN, '')
    const foldable = new Set<Element>()
    for (const section of sections) {
      const { heading } = section
      if (!section.foldable) continue
      foldable.add(heading)
      const state = folded.has(heading.id) ? 'closed' : 'open'
      if (heading.getAttribute('data-fold') === state) continue
      heading.setAttribute('data-fold', state)
      heading.querySelector('.fold-toggle')?.setAttribute('aria-expanded', String(state === 'open'))
    }
    for (const { heading } of this.sections)
      if (!foldable.has(heading)) heading.removeAttribute('data-fold')

    // Folds that are now inside another one were not on screen when that one was measured.
    const inner = new Map<FoldedRun, number>()
    for (const { heading } of this.runs) {
      const run = hidden.get(heading.closest(`[${HIDDEN}]`) ?? heading)
      if (run) inner.set(run, (inner.get(run) ?? 0) + (this.gains.get(heading) ?? NaN))
      else if (!folded.has(heading.id)) this.gains.delete(heading)
    }
    for (const [run, span] of spans) {
      const gain = span + (inner.get(run) ?? 0) - this.span(run)
      if (!Number.isNaN(gain)) this.gains.set(run.heading, gain)
    }
    if (runs.length) this.checkLayout()
    this.sections = sections
    this.runs = runs
    this.hidden = new Set(hidden.keys())
  }

  private change(): void {
    this.memory.place = undefined
    this.draw()
  }

  /** The heading stays where it is on screen, also when what is left ends above the window's. */
  private keepPlace(heading: Element, update: () => void): void {
    const { article, scroller } = this
    const before = heading.getBoundingClientRect().top
    article.style.minHeight = ''
    this.roomOver = null
    update()
    this.change()
    const shown = this.runs.find((run) => run.hidden.some((element) => element.contains(heading)))
    const now = (shown?.heading ?? heading).getBoundingClientRect().top
    const top = scroller.scrollTop + now - before
    // A little more than needed: at the very end the outline marks the last heading.
    const needed = top + scroller.clientHeight + 4
    if (top > 0 && needed > scroller.scrollHeight) {
      this.roomOver = scroller.scrollHeight
      article.style.minHeight = `${needed / (Number(article.style.zoom) || 1)}px`
    }
    scroller.scrollTop = top
  }

  private releaseRoom = (): void => {
    const { article, scroller, roomOver } = this
    if (roomOver === null || scroller.scrollTop + scroller.clientHeight > roomOver) return
    article.style.minHeight = ''
    this.roomOver = null
  }

  /** Heights are right for one width and zoom. */
  private checkLayout(): void {
    const { clientWidth, style } = this.article
    const layout = `${clientWidth} ${style.zoom}`
    if (layout !== this.layout) this.gains.clear()
    this.layout = layout
  }

  /** From a heading to what comes after its section. */
  private span({ heading, hidden }: FoldedRun): number {
    const next = this.after(hidden[hidden.length - 1])
    const end = next
      ? next.getBoundingClientRect().top
      : this.article.getBoundingClientRect().bottom
    return end - heading.getBoundingClientRect().bottom
  }

  private edges(): FoldEdge[] {
    const { article, scroller, gains } = this
    this.checkLayout()
    const unknown = this.runs.filter((run) => !gains.has(run.heading))
    if (unknown.length) {
      // Lay these sections out for a moment; nothing is painted in between.
      const { scrollTop } = scroller
      const { minHeight } = article.style
      article.style.minHeight = ''
      const spans = unknown.map((run) => this.span(run))
      for (const run of unknown) for (const element of run.hidden) element.removeAttribute(HIDDEN)
      unknown.forEach((run, i) => gains.set(run.heading, this.span(run) - spans[i]))
      for (const run of unknown) for (const element of run.hidden) element.setAttribute(HIDDEN, '')
      article.style.minHeight = minHeight
      // Only when it moved: writing it would stop a smooth scroll on its way.
      if (scroller.scrollTop !== scrollTop) scroller.scrollTop = scrollTop
    }
    const origin = scroller.getBoundingClientRect().top - scroller.scrollTop
    let hidden = 0
    return this.runs.map(({ heading }) => {
      hidden += gains.get(heading) ?? 0
      return { heading, bottom: heading.getBoundingClientRect().bottom - origin, hidden }
    })
  }

  /** The first element with a box after this one. */
  private after(element: Element): Element | null {
    let from: Element = element
    while (from !== this.article) {
      const next: Element | null = from.nextElementSibling
      if (next?.getClientRects().length) return next
      from = next ?? from.parentElement ?? this.article
    }
    return null
  }
}

/** What still shows just above a place that is folded away; null when the place shows. */
export function foldedAt(node: Node): Element | null {
  const own = node instanceof Element ? node : node.parentElement
  let at = own?.closest(`[${HIDDEN}]`) ?? null
  while (at?.hasAttribute(HIDDEN)) at = at.previousElementSibling ?? at.parentElement
  return at
}

/** Before going to a place in the document: open the sections that hide it. */
export function openFolds(node: Node | null | undefined): void {
  const article = node?.parentElement?.closest('article')
  if (node && article) views.get(article)?.open(node)
}

export const unfoldedTop = (article: Element | null, top: number): number =>
  (article && views.get(article)?.unfoldedTop(top)) ?? top

export const unfoldedEnd = (article: Element | null, end: number): number =>
  (article && views.get(article)?.unfoldedEnd(end)) ?? end

export const topFor = (article: Element, unfolded: number): number =>
  views.get(article)?.topFor(unfolded) ?? unfolded

export const foldMenuState = (
  article: Element | null,
  target: EventTarget
): FoldMenuState | undefined => (article ? views.get(article)?.menuState(target) : undefined)
