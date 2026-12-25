import { ipcRenderer } from './electron'

/** The names that the menu has for keys, by their place: the same with a Korean keyboard on. */
const NAMES: Record<number, string> = {
  9: 'Tab',
  107: 'Num+',
  122: 'F11',
  187: '=',
  188: ',',
  189: '-',
  219: '[',
  220: '\\',
  221: ']'
}

/** What a key press is called in the menu, or nothing when no item could have it. */
export function keyName(event: KeyboardEvent): string | undefined {
  const { keyCode: code, ctrlKey, shiftKey, altKey, metaKey } = event
  // A page keeps it from the window.
  if (code === 115 && altKey && !ctrlKey && !shiftKey) return 'Alt+F4'
  if (altKey || metaKey || (!ctrlKey && code !== 122)) return undefined
  const letter = (code >= 48 && code <= 57) || (code >= 65 && code <= 90)
  const name = letter ? String.fromCharCode(code) : NAMES[code]
  if (!name) return undefined
  if (code === 187 && shiftKey) return 'Ctrl++'
  return (ctrlKey ? 'Ctrl+' : '') + (shiftKey ? 'Shift+' : '') + name
}

/**
 * WebView2's own way to the app, the only one that takes files. Tauri listens to it too: a text
 * of its form without its key is one that it leaves alone.
 */
interface Chrome {
  webview: { postMessageWithAdditionalObjects(message: string, files: FileList): void }
}
const DROPPED = '{"cmd":"dropped","callback":0,"error":0,"payload":null,"__TAURI_INVOKE_KEY__":""}'

/**
 * The menu gets the keys that a page did not use itself, as in Electron: this listens after all
 * of the page's own listeners but those on the window.
 */
export function reportInput(window: Window): void {
  // Only the browser may tell the paths of dropped files, and it tells them to the app.
  window.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
  })
  window.addEventListener('drop', (event) => {
    const files = event.dataTransfer?.files
    if (!files?.length) return
    event.preventDefault()
    const { chrome } = globalThis as unknown as { chrome: Chrome }
    chrome.webview.postMessageWithAdditionalObjects(DROPPED, files)
  })
  // With two documents side by side, the one with the keys is the active tab.
  window.addEventListener('focus', () => ipcRenderer.send('page:focused'))
  window.addEventListener('keydown', (event) => {
    const name = keyName(event)
    // Later, so after the window's other listeners too.
    if (name)
      setTimeout(() => {
        if (!event.defaultPrevented) ipcRenderer.send('menu:key', name)
      })
  })
}
