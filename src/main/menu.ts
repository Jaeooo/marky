import { app, BrowserWindow, Menu } from 'electron'
import type { MenuItemConstructorOptions, WebContents } from 'electron'
import { SHORTCUTS } from '../shared/shortcuts'
import { check as checkForUpdates } from './updater'
import type { DocumentOutputAction } from '../shared/document-output'
import type { NavigationDirection } from '../shared/navigation'
import {
  CLEAR_APPEARANCES,
  OPACITY_STEP,
  type AppSettings,
  type ClearAppearance,
  type ThemeMode
} from '../shared/settings'

/** What a menu item can do; the main process owns the state behind each. */
export interface MenuActions {
  /** Windows: tabs, and no clear theme. */
  tabbed: boolean
  themes: readonly ThemeMode[]
  settings: () => AppSettings
  isReady: (doc: WebContents) => boolean
  newTab: () => void
  switchTab: (step: 1 | -1) => void
  goToTab: (number: number) => void
  reopenClosed: () => void
  t: (key: string, values?: Record<string, unknown>) => string
  focusedDoc: () => WebContents | undefined
  focusedOrNewDoc: () => WebContents
  canFindDocument: (doc: WebContents | undefined) => boolean
  canRotatePdf: (doc: WebContents | undefined) => boolean
  canOutputDocument: (doc: WebContents | undefined, action: DocumentOutputAction) => boolean
  canCopyRegion: (doc: WebContents | undefined) => boolean
  canGoToLine: (doc: WebContents | undefined) => boolean
  requestDocumentOutput: (doc: WebContents, action: DocumentOutputAction) => void
  navigateDocument: (doc: WebContents, direction: NavigationDirection) => void
  openFileDialog: (doc: WebContents) => Promise<void>
  openSettings: () => void
  closeOrHome: (doc: WebContents) => void
  createWindow: () => WebContents
  /** Windows: the open document twice side by side, or one alone again. */
  toggleSplit: () => void
  toggleFocusMode: () => void
  toggleTheme: () => void
  setTheme: (mode: ThemeMode) => void
  setClearAppearance: (appearance: ClearAppearance) => void
  adjustOpacity: (delta: number) => void
}

export function buildMenu(actions: MenuActions): Menu {
  const {
    tabbed: TABBED,
    themes: THEMES,
    settings: currentSettings,
    isReady,
    newTab,
    switchTab,
    goToTab,
    reopenClosed,
    t,
    focusedDoc,
    focusedOrNewDoc,
    canFindDocument,
    canRotatePdf,
    canGoToLine,
    canOutputDocument,
    canCopyRegion,
    requestDocumentOutput,
    navigateDocument,
    openFileDialog,
    openSettings,
    closeOrHome,
    createWindow,
    toggleSplit,
    toggleFocusMode,
    toggleTheme,
    setTheme,
    setClearAppearance,
    adjustOpacity
  } = actions
  const isMac = process.platform === 'darwin'

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              {
                label: t('settings.menu'),
                accelerator: SHORTCUTS.settings,
                click: openSettings
              },
              { type: 'separator' as const },
              {
                label: t('menu.checkForUpdates'),
                click: () => void checkForUpdates(true)
              },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: t('menu.file'),
      submenu: [
        ...(!isMac
          ? [
              // Chromium spells the comma key out ("Ctrl+콤마", "Ctrl+Comma"), so the
              // visible item shows no shortcut and a hidden twin keeps Ctrl+, working.
              { label: t('settings.menu'), click: openSettings },
              {
                label: t('settings.menu'),
                accelerator: SHORTCUTS.settings,
                visible: false,
                click: openSettings
              },
              { type: 'separator' as const }
            ]
          : []),
        ...(TABBED
          ? [
              { label: t('menu.newTab'), accelerator: SHORTCUTS.newTab, click: newTab },
              {
                label: t('menu.reopenClosed'),
                accelerator: SHORTCUTS.reopenClosed,
                click: reopenClosed
              },
              {
                label: t('menu.nextTab'),
                accelerator: SHORTCUTS.nextTab,
                click: () => switchTab(1)
              },
              {
                label: t('menu.previousTab'),
                accelerator: SHORTCUTS.previousTab,
                click: () => switchTab(-1)
              },
              // Ctrl+1–9 work without nine menu rows.
              ...Array.from({ length: 9 }, (_, i) => ({
                label: t('menu.goToTab', { number: i + 1 }),
                accelerator: `CmdOrCtrl+${i + 1}`,
                visible: false,
                click: () => goToTab(i + 1)
              }))
            ]
          : []),
        {
          label: t('menu.newWindow'),
          accelerator: SHORTCUTS.newWindow,
          click: () => createWindow()
        },
        {
          label: t('menu.open'),
          accelerator: SHORTCUTS.open,
          click: () => openFileDialog(focusedOrNewDoc())
        },
        {
          label: t('menu.addBookmark'),
          accelerator: SHORTCUTS.bookmark,
          click: () => {
            const doc = focusedDoc()
            if (doc && isReady(doc)) doc.send('bookmark:add-request')
          }
        },
        {
          label: t('menu.highlight'),
          accelerator: SHORTCUTS.highlight,
          click: () => {
            const doc = focusedDoc()
            if (doc && isReady(doc)) doc.send('highlight:request', 'add')
          }
        },
        {
          label: t('menu.openFolder'),
          click: () => {
            const doc = focusedDoc()
            if (doc && isReady(doc)) doc.send('folder:pick-request')
          }
        },
        {
          label: t('quickOpen.title'),
          accelerator: SHORTCUTS.quickOpen,
          click: () => {
            const doc = focusedDoc()
            if (doc && isReady(doc)) doc.send('recent:quick-open')
          }
        },
        { type: 'separator' },
        {
          id: 'print-document',
          label: t('output.print'),
          accelerator: SHORTCUTS.print,
          enabled: canOutputDocument(focusedDoc(), 'print'),
          click: () => {
            const doc = focusedDoc()
            if (doc) requestDocumentOutput(doc, 'print')
          }
        },
        {
          id: 'export-document-pdf',
          label: t('output.exportPdf'),
          enabled: canOutputDocument(focusedDoc(), 'pdf'),
          click: () => {
            const doc = focusedDoc()
            if (doc) requestDocumentOutput(doc, 'pdf')
          }
        },
        {
          id: 'document-info',
          label: t('menu.documentInfo'),
          accelerator: SHORTCUTS.documentInfo,
          enabled: false,
          click: () => focusedDoc()?.send('document:info-request')
        },
        { type: 'separator' },
        {
          label: t('menu.close'),
          accelerator: SHORTCUTS.close,
          click: () => {
            const doc = focusedDoc()
            if (doc) closeOrHome(doc)
            else BrowserWindow.getFocusedWindow()?.close()
          }
        },
        ...(isMac
          ? []
          : [{ type: 'separator' as const }, { role: 'quit' as const, label: t('menu.exit') }])
      ]
    },
    {
      label: t('menu.edit'),
      submenu: [
        // Explicit labels and keys: Windows shows role items in English with no shortcut.
        { role: 'cut', label: t('menu.cut'), accelerator: 'CmdOrCtrl+X' },
        { role: 'copy', label: t('menu.copy'), accelerator: 'CmdOrCtrl+C' },
        { role: 'paste', label: t('menu.paste'), accelerator: 'CmdOrCtrl+V' },
        { role: 'selectAll', label: t('menu.selectAll'), accelerator: 'CmdOrCtrl+A' },
        {
          id: 'copy-region',
          label: t('context.copyRegion'),
          enabled: canCopyRegion(focusedDoc()),
          click: () => {
            const doc = focusedDoc()
            if (!doc || !canCopyRegion(doc)) return
            // From the tab bar's menu: Esc has to reach the document.
            doc.focus()
            doc.send('pdf:copy-region')
          }
        },
        { type: 'separator' },
        {
          id: 'find-document',
          label: t('search.title'),
          accelerator: SHORTCUTS.find,
          enabled: canFindDocument(focusedDoc()),
          click: () => {
            const doc = focusedDoc()
            if (doc && canFindDocument(doc)) doc.send('document:find')
          }
        }
      ]
    },
    {
      label: t('menu.view'),
      submenu: [
        {
          id: 'navigate-back',
          label: t('navigation.back'),
          accelerator: SHORTCUTS.back,
          enabled: false,
          click: () => {
            const doc = focusedDoc()
            if (doc) navigateDocument(doc, 'back')
          }
        },
        {
          id: 'navigate-forward',
          label: t('navigation.forward'),
          accelerator: SHORTCUTS.forward,
          enabled: false,
          click: () => {
            const doc = focusedDoc()
            if (doc) navigateDocument(doc, 'forward')
          }
        },
        {
          id: 'go-to-line',
          label: t('goToLine.menu'),
          accelerator: SHORTCUTS.goToLine,
          enabled: canGoToLine(focusedDoc()),
          click: () => {
            const doc = focusedDoc()
            if (doc && canGoToLine(doc)) doc.send('document:go-to-line')
          }
        },
        { type: 'separator' },
        {
          label: t('menu.toggleSidebar'),
          accelerator: SHORTCUTS.sidebar,
          click: () => focusedDoc()?.send('sidebar:toggle')
        },
        {
          label: t('menu.toggleAgent'),
          accelerator: SHORTCUTS.agent,
          click: () => focusedDoc()?.send('agent:toggle')
        },
        ...(TABBED
          ? [{ label: t('menu.split'), accelerator: SHORTCUTS.split, click: () => toggleSplit() }]
          : []),
        {
          label: t('menu.toggleTheme'),
          accelerator: SHORTCUTS.theme,
          click: () => toggleTheme()
        },
        {
          label: t('menu.theme'),
          submenu: THEMES.map((mode) => ({
            label: t(`menu.themeMode.${mode}`),
            type: 'radio' as const,
            checked: currentSettings().theme === mode,
            click: () => setTheme(mode)
          }))
        },
        {
          label: t('settings.clearAppearance'),
          enabled: currentSettings().theme === 'clear',
          visible: !TABBED,
          submenu: CLEAR_APPEARANCES.map((appearance) => ({
            label: t(`settings.themes.${appearance}`),
            type: 'radio' as const,
            checked: currentSettings().clearAppearance === appearance,
            click: () => setClearAppearance(appearance)
          }))
        },
        {
          label: t('menu.moreTransparent'),
          accelerator: SHORTCUTS.moreTransparent,
          enabled: currentSettings().theme === 'clear',
          visible: !TABBED,
          click: () => adjustOpacity(-OPACITY_STEP)
        },
        {
          label: t('menu.lessTransparent'),
          accelerator: SHORTCUTS.lessTransparent,
          enabled: currentSettings().theme === 'clear',
          visible: !TABBED,
          click: () => adjustOpacity(OPACITY_STEP)
        },
        { type: 'separator' },
        {
          label: t('viewer.zoomReset'),
          accelerator: SHORTCUTS.zoomReset,
          click: () => focusedDoc()?.send('document:zoom', 'reset')
        },
        {
          label: t('viewer.zoomIn'),
          accelerator: SHORTCUTS.zoomIn,
          click: () => focusedDoc()?.send('document:zoom', 'in')
        },
        // 'Plus' needs Shift on most keyboards, so Ctrl+= and the numpad + zoom in too.
        ...['CmdOrCtrl+=', 'CmdOrCtrl+numadd'].map((accelerator) => ({
          label: t('viewer.zoomIn'),
          accelerator,
          visible: false,
          click: () => focusedDoc()?.send('document:zoom', 'in')
        })),
        {
          label: t('viewer.zoomOut'),
          accelerator: SHORTCUTS.zoomOut,
          click: () => focusedDoc()?.send('document:zoom', 'out')
        },
        {
          id: 'rotate-pdf',
          label: t('menu.rotatePdf'),
          accelerator: SHORTCUTS.rotatePdf,
          enabled: canRotatePdf(focusedDoc()),
          click: () => focusedDoc()?.send('pdf:rotate', 90)
        },
        { type: 'separator' },
        {
          id: 'focus-mode',
          type: 'checkbox',
          label: t('menu.focusMode'),
          accelerator: SHORTCUTS.focusMode,
          enabled: canFindDocument(focusedDoc()),
          click: toggleFocusMode
        },
        {
          role: 'togglefullscreen',
          label: t('menu.fullscreen'),
          accelerator: isMac ? 'Ctrl+Cmd+F' : 'F11'
        },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }])
      ]
    },
    {
      label: t('menu.window'),
      submenu: isMac
        ? [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
        : [
            { role: 'minimize', label: t('menu.minimize') },
            // Ctrl+W closes the tab; Alt+F4 is the OS's own, shown here for reference.
            {
              role: 'close',
              label: t('menu.closeWindow'),
              accelerator: 'Alt+F4',
              registerAccelerator: false
            }
          ]
    },
    ...(isMac
      ? []
      : [
          {
            label: t('menu.help'),
            submenu: [
              {
                label: t('menu.checkForUpdates'),
                click: (): void => void checkForUpdates(true)
              }
            ]
          }
        ])
  ]

  return Menu.buildFromTemplate(template)
}
