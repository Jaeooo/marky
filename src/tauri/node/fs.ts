// The converters' files. The worker they run in cannot reach the disk: the app gives it the one
// file to convert, and takes what it writes.
import wasmUrl from '../../../node_modules/@rhwp/core/rhwp_bg.wasm?url'

let input = new Uint8Array()
/** What was written, by its path. */
export const written = new Map<string, Uint8Array>()
export const FOLDER = '/out/'

export function setInput(data: Uint8Array): void {
  input = data as Uint8Array<ArrayBuffer>
}

const missing = (path: string): never => {
  throw new Error(`Not in the converter: ${path}`)
}

export async function readFile(path: string, encoding?: string): Promise<Buffer | string> {
  const data = path.endsWith('.wasm') ? await (await fetch(wasmUrl)).arrayBuffer() : input
  const buffer = data instanceof ArrayBuffer ? Buffer.from(data) : Buffer.from(data)
  return encoding ? buffer.toString(encoding as BufferEncoding) : buffer
}
export async function writeFile(path: string, data: Uint8Array | string): Promise<void> {
  written.set(path, typeof data === 'string' ? new TextEncoder().encode(data) : data)
}
export async function mkdir(): Promise<void> {}
export const mkdtemp = async (): Promise<string> => FOLDER.slice(0, -1)
export const stat = async (path: string): Promise<never> => missing(path)
export const readdir = stat
export const rm = stat
/** For libraries that import it and never call it here. */
export const readFileSync = missing
export const existsSync = (): boolean => false
export default { readFile, readFileSync, existsSync }
