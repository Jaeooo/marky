import { clipboard, Menu, shell } from 'electron'
import type { BrowserWindow, MenuItemConstructorOptions, WebContents } from 'electron'
import type {
  CopiedTable,
  DocumentViewState,
  FoldMenuState,
  HighlightMenuState
} from '../shared/context-menu'
import { DOCUMENT_ZOOM_STEPS, type ZoomAction } from '../shared/zoom'
import type { DocumentOutputAction } from '../shared/document-output'
import { pageNameAndPlace } from '../shared/page-labels'
import { SHORTCUTS } from '../shared/shortcuts'
import { HIGHLIGHT_COLORS } from '../shared/highlight'
import { AGENT_QUOTE_LIMIT } from '../shared/agent'

type Translate = (key: string, values?: Record<string, unknown>) => string

interface FileMenuOptions {
  window: BrowserWindow
  path: string
  t: Translate
}

interface DocumentMenuOptions extends FileMenuOptions {
  /** The document renderer, which on Windows is a tab inside `window`. */
  contents: WebContents
  view: DocumentViewState
  /** The zoom from settings, which Ctrl+0 returns to. */
  defaultZoom: number
  selectionText: string
  /** A PDF's selection in whole paragraphs; `first`: what Copy gives. */
  cleanCopy?: { text: string; first: boolean }
  selectAll?: () => void
  /**
   * Set for a PDF: how it is laid out, whether a part of a page fills the window, and its own
   * names for its pages if it has any.
   */
  pdf?: { spread: boolean; continuous: boolean; zoomed: boolean; labels?: string[] }
  link?: { url: string; open?: () => void }
  highlight?: HighlightMenuState
  folds?: FoldMenuState
  table?: CopiedTable
  /**
   * Set when the document can be bookmarked. `page`: the PDF page right-clicked, which
   * the item marks; `here`: that spot (or the reader's) already has a bookmark.
   */
  bookmark?: { here: boolean; page?: number }
  /** Only the document shows, without the bars and panels. */
  focusMode: { on: boolean; toggle: () => void }
  close: () => void
  output?: (action: DocumentOutputAction) => void
  outputEnabled?: boolean
}

function fileItems({ path, t }: FileMenuOptions): MenuItemConstructorOptions[] {
  return [
    {
      label: t(process.platform === 'darwin' ? 'context.showInFinder' : 'context.showInFolder'),
      click: () => shell.showItemInFolder(path)
    },
    { label: t('context.copyPath'), click: () => clipboard.writeText(path) }
  ]
}

export function showDocumentMenu(options: DocumentMenuOptions): void {
  const {
    window,
    contents,
    t,
    view,
    defaultZoom,
    selectionText,
    cleanCopy,
    selectAll,
    pdf,
    link,
    highlight,
    folds,
    table,
    bookmark,
    focusMode,
    close,
    output,
    outputEnabled
  } = options
  const items: MenuItemConstructorOptions[] = []
  /** How the document is shown: one submenu. */
  const shown: MenuItemConstructorOptions[] = []
  if (selectionText) {
    items.push({
      label: t('context.copy'),
      accelerator: 'CmdOrCtrl+C',
      registerAccelerator: false,
      click: () => clipboard.writeText(cleanCopy?.first ? cleanCopy.text : selectionText)
    })
    if (cleanCopy && cleanCopy.text !== selectionText.trim())
      items.push(
        cleanCopy.first
          ? {
              label: t('context.copyLines'),
              click: () => clipboard.writeText(selectionText)
            }
          : {
              label: t('context.copyParagraphs'),
              click: () => clipboard.writeText(cleanCopy.text)
            }
      )
    items.push({
      label: t('context.ask'),
      click: () =>
        contents.send('agent:subject', { text: selectionText.trim().slice(0, AGENT_QUOTE_LIMIT) })
    })
  } else if (pdf && bookmark?.page) {
    const { page } = bookmark
    // In a menu, a single & would mark the next letter instead of showing.
    const name = pageNameAndPlace(pdf.labels, page).replace(/&/g, '&&')
    items.push({
      label: t('context.askPage', { page: name }),
      click: () => contents.send('agent:subject', { page })
    })
  }
  if (pdf) {
    items.push({
      label: t('context.copyRegion'),
      click: () => contents.send('pdf:copy-region')
    })
  }
  if (highlight?.canAdd) {
    items.push({
      label: t('context.highlight'),
      click: () => contents.send('highlight:request', 'add')
    })
  }
  if (highlight?.canAdd || highlight?.canRemove) {
    items.push({
      label: t('context.highlightColor'),
      submenu: HIGHLIGHT_COLORS.map((color) => ({
        type: 'radio',
        label: t(`viewer.highlightColors.${color}`),
        checked: color === highlight.color,
        click: () => contents.send('highlight:request', 'color', color)
      }))
    })
  }
  if (highlight?.canRemove) {
    items.push({
      label: t('context.removeHighlight'),
      click: () => contents.send('highlight:request', 'remove')
    })
  }
  if (table) items.push({ label: t('context.copyTable'), click: () => clipboard.write(table) })
  if (selectAll) {
    items.push({
      label: t('context.selectAll'),
      accelerator: 'CmdOrCtrl+A',
      registerAccelerator: false,
      click: selectAll
    })
  }
  if (items.length) items.push({ type: 'separator' })
  if (bookmark) {
    // Same as Ctrl+D: the renderer adds the bookmark with the section's name, or removes it.
    items.push(
      {
        label: t(bookmark.here ? 'viewer.removeBookmark' : 'viewer.addBookmarkHere'),
        accelerator: 'CmdOrCtrl+D',
        registerAccelerator: false,
        click: () => contents.send('bookmark:add-request', bookmark.page)
      },
      { type: 'separator' }
    )
  }
  if (pdf) {
    items.push({
      label: t('context.zoomArea'),
      click: () => contents.send('pdf:zoom-area', 'here')
    })
    if (pdf.zoomed)
      items.push({
        label: t('context.zoomAreaBack'),
        accelerator: 'Esc',
        registerAccelerator: false,
        click: () => contents.send('pdf:zoom-area', 'back')
      })
    items.push({ type: 'separator' })
    shown.push(
      {
        type: 'checkbox',
        label: t('context.continuous'),
        checked: pdf.continuous,
        click: () => contents.send('pdf:continuous', !pdf.continuous)
      },
      {
        type: 'checkbox',
        label: t('context.twoPages'),
        checked: pdf.spread,
        click: () => contents.send('pdf:spread', !pdf.spread)
      },
      { type: 'separator' },
      {
        label: t('context.rotateRight'),
        accelerator: SHORTCUTS.rotatePdf,
        registerAccelerator: false,
        click: () => contents.send('pdf:rotate', 90)
      },
      { label: t('context.rotateLeft'), click: () => contents.send('pdf:rotate', 270) },
      { type: 'separator' }
    )
  }
  if (folds) {
    shown.push(
      {
        label: t('context.foldAll'),
        enabled: folds.canFold,
        click: () => contents.send('sections:fold-all', true)
      },
      {
        label: t('context.unfoldAll'),
        enabled: folds.canUnfold,
        click: () => contents.send('sections:fold-all', false)
      },
      { type: 'separator' }
    )
  }
  if (link) {
    items.push(
      { label: t('context.openLink'), enabled: Boolean(link.open), click: link.open },
      { label: t('context.copyLink'), click: () => clipboard.writeText(link.url) },
      { type: 'separator' }
    )
  }
  const zoomItem = (
    key: string,
    action: ZoomAction,
    accelerator: string,
    enabled: boolean
  ): MenuItemConstructorOptions => ({
    label: t(key),
    accelerator,
    registerAccelerator: false,
    enabled,
    click: () => contents.send('document:zoom', action)
  })
  items.push(
    ...fileItems(options),
    {
      label: t('menu.documentInfo'),
      accelerator: 'CmdOrCtrl+I',
      registerAccelerator: false,
      click: () => contents.send('document:info-request')
    },
    { type: 'separator' }
  )
  shown.push(
    zoomItem('viewer.zoomIn', 'in', 'CmdOrCtrl+Plus', view.zoom < DOCUMENT_ZOOM_STEPS.at(-1)!),
    zoomItem('viewer.zoomOut', 'out', 'CmdOrCtrl+-', view.zoom > DOCUMENT_ZOOM_STEPS[0]),
    zoomItem('viewer.zoomReset', 'reset', 'CmdOrCtrl+0', view.zoom !== defaultZoom),
    { type: 'separator' }
  )
  shown.push({
    label: t('menu.focusMode'),
    type: 'checkbox',
    checked: focusMode.on,
    accelerator: SHORTCUTS.focusMode,
    registerAccelerator: false,
    click: focusMode.toggle
  })
  if (view.hasHeadings) {
    shown.push({
      label: t('context.tableOfContents'),
      type: 'checkbox',
      checked: view.sidebarOpen,
      accelerator: 'CmdOrCtrl+B',
      registerAccelerator: false,
      click: () => contents.send('sidebar:toggle')
    })
  }
  items.push({ label: t('menu.view'), submenu: shown })
  if (output) {
    items.push(
      { type: 'separator' },
      {
        label: t('output.print'),
        accelerator: 'CmdOrCtrl+P',
        registerAccelerator: false,
        enabled: outputEnabled,
        click: () => output('print')
      }
    )
    // A PDF needs no export.
    if (!pdf)
      items.push({
        label: t('output.exportPdf'),
        enabled: outputEnabled,
        click: () => output('pdf')
      })
  }
  items.push(
    { type: 'separator' },
    {
      label: t('context.closeDocument'),
      accelerator: 'CmdOrCtrl+W',
      registerAccelerator: false,
      click: close
    }
  )
  Menu.buildFromTemplate(items).popup({ window })
}

export function showRecentMenu(
  options: FileMenuOptions & {
    pinned: boolean
    setPinned: (pinned: boolean) => void
    open: () => void
    remove: () => void
  }
): void {
  Menu.buildFromTemplate([
    { label: options.t('context.open'), click: options.open },
    {
      label: options.t(options.pinned ? 'context.unpinRecent' : 'context.pinRecent'),
      click: () => options.setPinned(!options.pinned)
    },
    { type: 'separator' },
    ...fileItems(options),
    { type: 'separator' },
    { label: options.t('context.removeRecent'), click: options.remove }
  ]).popup({ window: options.window })
}
