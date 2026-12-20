import { app, dialog } from 'electron'
import electronUpdater, { type UpdateInfo } from 'electron-updater'
import { updateErrorText } from './error-text'
/** Same shape as the main process's t() helper. */
type Translate = (key: string, values?: Record<string, unknown>) => string

const { autoUpdater } = electronUpdater

/**
 * Auto-update against the GitHub release feed configured in
 * electron-builder.yml. The download runs in the background; the new version
 * is swapped in on quit, and the user is asked whether to restart right away.
 *
 * Only works in a packaged, signed build — `npm run dev` skips it entirely.
 */

/** True while a check the user started from the menu is in flight, so the
 *  silent launch check never pops "already up to date" dialogs. */
let userInitiated = false
let checking = false
let t: Translate

function version(info: UpdateInfo): { name: string; version: string } {
  return { name: app.name, version: info.version }
}

async function promptRestart(info: UpdateInfo): Promise<void> {
  const { response } = await dialog.showMessageBox({
    type: 'info',
    message: t('updater.readyTitle', version(info)),
    detail: t('updater.readyDetail'),
    buttons: [t('updater.restartNow'), t('updater.later')],
    defaultId: 0,
    cancelId: 1
  })
  if (response === 0) autoUpdater.quitAndInstall()
}

export function initUpdater(translate: Translate): void {
  t = translate
  if (!app.isPackaged) return

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('update-not-available', (info) => {
    if (!userInitiated) return
    userInitiated = false
    void dialog.showMessageBox({
      type: 'info',
      message: t('updater.upToDateTitle'),
      detail: `${app.name} ${info.version}`
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    userInitiated = false
    void promptRestart(info)
  })

  autoUpdater.on('error', (err) => {
    console.error('[updater]', err)
    if (!userInitiated) return
    userInitiated = false
    void dialog.showMessageBox({
      type: 'error',
      message: t('updater.errorTitle'),
      detail: updateErrorText(err, t)
    })
  })

  autoUpdater.on('update-available', (info) => {
    if (!userInitiated) return
    void dialog.showMessageBox({
      type: 'info',
      message: t('updater.downloadingTitle', version(info)),
      detail: t('updater.downloadingDetail')
    })
  })

  // Quiet check a few seconds after launch, so it never delays the first window.
  setTimeout(() => void check(false), 4000)
}

/** Run a check. `fromMenu` decides whether the result is shown as a dialog. */
export async function check(fromMenu: boolean): Promise<void> {
  if (!app.isPackaged) {
    if (fromMenu) {
      await dialog.showMessageBox({
        type: 'info',
        message: t('updater.devTitle'),
        detail: t('updater.devDetail')
      })
    }
    return
  }

  if (checking) return
  checking = true
  if (fromMenu) userInitiated = true

  try {
    await autoUpdater.checkForUpdates()
  } catch {
    // The 'error' event above already reported it; this only keeps the
    // promise from rejecting into an unhandled rejection.
  } finally {
    checking = false
  }
}
