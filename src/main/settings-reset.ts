import { BrowserWindow, dialog, ipcMain } from 'electron'
import { DEFAULT_SETTINGS, type AppSettings } from '../shared/settings'

interface Dependencies {
  updateSettings: (settings: AppSettings) => AppSettings
  broadcast: (channel: string, payload: unknown) => void
  t: (key: string) => string
}

/** Use the normal save/apply path, then reset renderer-owned sidebar preferences. */
export function registerSettingsResetHandler({ updateSettings, broadcast, t }: Dependencies): void {
  const pending = new Set<number>()
  ipcMain.handle('settings:reset', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (
      !win ||
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame
    ) {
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
