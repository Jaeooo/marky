import { dialog, ipcMain } from 'electron'
import type { BrowserWindow, WebContents } from 'electron'
import { DEFAULT_SETTINGS, type AppSettings } from '../shared/settings'

interface Dependencies {
  updateSettings: (settings: AppSettings) => AppSettings
  broadcast: (channel: string, payload: unknown) => void
  t: (key: string) => string
  /** The window a document renderer sits in; undefined for any other sender. */
  windowOf: (sender: WebContents) => BrowserWindow | undefined
}

/** Use the normal save/apply path, then reset renderer-owned sidebar preferences. */
export function registerSettingsResetHandler({
  updateSettings,
  broadcast,
  t,
  windowOf
}: Dependencies): void {
  const pending = new Set<number>()
  ipcMain.handle('settings:reset', async (event) => {
    const win = windowOf(event.sender)
    if (!win || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Invalid settings reset sender')
    }
    if (pending.has(win.id)) return null
    pending.add(win.id)
    try {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        message: t('settings.reset.confirm'),
        detail: t('settings.reset.detail'),
        buttons: [t('settings.reset.cancel'), t('settings.reset.action')],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      })
      if (response !== 1 || win.isDestroyed()) return null
      const settings = updateSettings({ ...DEFAULT_SETTINGS })
      // Saving must succeed before any local preferences are changed.
      broadcast('settings:reset', null)
      return settings
    } finally {
      pending.delete(win.id)
    }
  })
}
