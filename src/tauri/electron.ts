/**
 * What the preload script uses of Electron, on top of Tauri: the same names, order and
 * values, so `window.marky` stays as it is. The other side is src-tauri/src/ipc.rs.
 */
import { Channel, invoke } from '@tauri-apps/api/core'

type Listener = (event: unknown, ...args: never[]) => void

/** One message: an event for the page, or the answer to a call. */
interface Message {
  channel?: string
  args?: unknown[]
  reply?: number
  value?: unknown
  error?: string
  /** Lengths of the file contents that follow the message. */
  sizes?: number[]
}

/** The message, with the file contents after it back in their places. */
export function readFrame(frame: ArrayBuffer): Message {
  const head = 4 + new DataView(frame).getUint32(0, true)
  const text = new TextDecoder().decode(new Uint8Array(frame, 4, head - 4))
  let at = head
  const parts = (JSON.parse(text) as Message).sizes!.map((size) => {
    at += size
    return new Uint8Array(frame, at - size, size)
  })
  return JSON.parse(text, (_key, value) =>
    value !== null && typeof value === 'object' && typeof value.$bytes === 'number'
      ? parts[value.$bytes]
      : value
  )
}

const listeners = new Map<string, Listener[]>()
const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (e: Error) => void }>()

function receive(body: Message | ArrayBuffer): void {
  const message = body instanceof ArrayBuffer ? readFrame(body) : body
  if (message.reply !== undefined) {
    const call = waiting.get(message.reply)
    waiting.delete(message.reply)
    if (message.error === undefined) call?.resolve(message.value)
    else call?.reject(new Error(message.error))
    return
  }
  // A copy: a listener may take itself off.
  for (const listener of [...(listeners.get(message.channel!) ?? [])])
    try {
      listener({}, ...((message.args ?? []) as never[]))
    } catch (error) {
      // One listener's failure must not keep the message from the others.
      reportError(error)
    }
}

const connected = invoke('connect', { channel: new Channel<Message | ArrayBuffer>(receive) })
/** Requests may overtake each other; the other side puts them back in this order. */
let seq = 0
let calls = 0

/** File contents a page sends; there are few and they are small. */
const withBytes = (_key: string, value: unknown): unknown =>
  value instanceof Uint8Array
    ? { $base64: btoa(Array.from(value, (byte) => String.fromCharCode(byte)).join('')) }
    : value

function post(channel: string, args: unknown[], reply?: number): Promise<unknown> {
  // Values are taken now, as Electron did, not when the connection is there.
  const message = JSON.parse(JSON.stringify({ seq: seq++, channel, args, reply }, withBytes))
  return connected.then(() => invoke('ipc', message))
}

export const ipcRenderer = {
  on(channel: string, listener: Listener): void {
    listeners.set(channel, [...(listeners.get(channel) ?? []), listener])
  },
  removeListener(channel: string, listener: Listener): void {
    const left = (listeners.get(channel) ?? []).filter((one) => one !== listener)
    listeners.set(channel, left)
  },
  send(channel: string, ...args: unknown[]): void {
    post(channel, args).catch((error) => console.error(channel, error))
  },
  invoke(channel: string, ...args: unknown[]): Promise<unknown> {
    const id = calls++
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject })
      post(channel, args, id).catch((error) => {
        waiting.delete(id)
        reject(new Error(String(error)))
      })
    })
  }
}

export const contextBridge = {
  exposeInMainWorld(name: string, api: unknown): void {
    Object.defineProperty(window, name, { value: Object.freeze(api) })
  }
}

export const webUtils = {
  // shortcut: dropped files have no path yet; the tabs' stage brings it.
  getPathForFile: (_file: File): string => ''
}
