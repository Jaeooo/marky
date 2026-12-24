/** Native menu accelerators and the settings guide share one source. */
export const SHORTCUTS = {
  settings: 'CmdOrCtrl+,',
  newWindow: 'CmdOrCtrl+N',
  newTab: 'CmdOrCtrl+T',
  reopenClosed: 'CmdOrCtrl+Shift+T',
  nextTab: 'Ctrl+Tab',
  previousTab: 'Ctrl+Shift+Tab',
  open: 'CmdOrCtrl+O',
  quickOpen: 'CmdOrCtrl+K',
  bookmark: 'CmdOrCtrl+D',
  highlight: 'CmdOrCtrl+Shift+H',
  print: 'CmdOrCtrl+P',
  documentInfo: 'CmdOrCtrl+I',
  close: 'CmdOrCtrl+W',
  find: 'CmdOrCtrl+F',
  findNext: 'F3',
  findPrevious: 'Shift+F3',
  // In the page, while the search bar is open.
  matchCase: 'Alt+C',
  wholeWord: 'Alt+W',
  goToLine: 'CmdOrCtrl+G',
  nextChange: 'F7',
  previousChange: 'Shift+F7',
  back: 'CmdOrCtrl+[',
  forward: 'CmdOrCtrl+]',
  sidebar: 'CmdOrCtrl+B',
  agent: 'CmdOrCtrl+E',
  split: 'CmdOrCtrl+\\',
  focusMode: 'CmdOrCtrl+Shift+F',
  theme: 'CmdOrCtrl+Shift+L',
  moreTransparent: 'CmdOrCtrl+Alt+-',
  lessTransparent: 'CmdOrCtrl+Alt+=',
  zoomReset: 'CmdOrCtrl+0',
  zoomIn: 'CmdOrCtrl+Plus',
  zoomOut: 'CmdOrCtrl+-',
  rotatePdf: 'CmdOrCtrl+Shift+R'
} as const

export function formatShortcut(accelerator: string, isMac: boolean): string {
  const keys = accelerator.split('+').map((key) => {
    if (key === 'CmdOrCtrl') return isMac ? '⌘' : 'Ctrl'
    if (key === 'Shift') return isMac ? '⇧' : 'Shift'
    if (key === 'Alt') return isMac ? '⌥' : 'Alt'
    if (key === 'Plus') return '+'
    return key
  })
  return keys.join(isMac ? '' : '+')
}
