type Translate = (key: string, values?: Record<string, unknown>) => string

const READ: Record<string, string> = {
  ENOENT: 'dialog.fileNotFound',
  EACCES: 'dialog.noPermission',
  EPERM: 'dialog.noPermission',
  EISDIR: 'dialog.notAFile',
  EBUSY: 'dialog.fileBusy'
}
const WRITE: Record<string, string> = {
  ENOENT: 'dialog.folderMissing',
  EACCES: 'dialog.noWritePermission',
  EPERM: 'dialog.noWritePermission',
  EROFS: 'dialog.noWritePermission',
  ENOSPC: 'dialog.diskFull',
  EBUSY: 'dialog.fileBusy'
}
export const ERROR_TEXT_KEYS = [
  ...Object.values(READ),
  ...Object.values(WRITE),
  'dialog.unexpected'
]

/**
 * Why reading or writing a file failed, in the app's language. Known system errors get
 * their own sentence; anything else is shown with its original detail.
 */
export function errorText(err: unknown, t: Translate, action: 'read' | 'write' = 'read'): string {
  const { code, message } = (err ?? {}) as { code?: unknown; message?: unknown }
  const keys = action === 'read' ? READ : WRITE
  if (typeof code === 'string' && Object.hasOwn(keys, code)) return t(keys[code])
  return t('dialog.unexpected', { detail: typeof message === 'string' ? message : String(err) })
}
