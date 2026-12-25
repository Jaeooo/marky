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

/** Calls that this page answers itself, as the opened page is in it. */
export const local = new Map<string, (...args: unknown[]) => unknown>()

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

/** A message with the file contents in it after it: the same form as those that come in. */
export function writeFrame(message: object): Uint8Array | null {
  const parts: Uint8Array[] = []
  const head = new TextEncoder().encode(
    JSON.stringify(message, (_key, value) =>
      value instanceof Uint8Array ? { $bytes: parts.push(value) - 1 } : value
    )
  )
  if (!parts.length) return null
  const sizes = new TextEncoder().encode(JSON.stringify(parts.map((part) => part.length)))
  const all = [head, sizes, ...parts]
  const frame = new Uint8Array(8 + all.reduce((size, part) => size + part.length, 0))
  const view = new DataView(frame.buffer)
  view.setUint32(0, head.length, true)
  view.setUint32(4, sizes.length, true)
  let at = 8
  for (const part of all) {
    frame.set(part, at)
    at += part.length
  }
  return frame
}

function post(channel: string, args: unknown[], reply?: number): Promise<unknown> {
  // Values are taken now, as Electron did, not when the connection is there.
  const message = { seq: seq++, channel, args, reply }
  const body = writeFrame(message) ?? JSON.parse(JSON.stringify(message))
  return connected.then(() => invoke('ipc', body))
}

/** Tells the page's listeners something, as if the app had sent it. */
export const emit = (channel: string, ...args: unknown[]): void => receive({ channel, args })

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
  async invoke(channel: string, ...args: unknown[]): Promise<unknown> {
    const own = local.get(channel)
    if (own) return own(...args)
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
  // A page never learns a path here: the app takes the files themselves (keys.ts).
  getPathForFile: (_file: File): string => ''
}
