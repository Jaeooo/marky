import { clipboard, nativeImage } from 'electron'
import { MAX_PICTURE_PIXELS } from '../shared/picture'

const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** Whether this is a PNG of a size to copy, read from its header before anything decodes it. */
export function isCopyablePng(value: unknown): value is Uint8Array {
  if (!(value instanceof Uint8Array) || value.length < 24) return false
  if (PNG_START.some((byte, i) => value[i] !== byte)) return false
  const header = new DataView(value.buffer, value.byteOffset)
  const pixels = header.getUint32(16) * header.getUint32(20)
  // A PNG of noise is a little larger than its pixels.
  return pixels > 0 && pixels <= MAX_PICTURE_PIXELS && value.length <= MAX_PICTURE_PIXELS * 5
}

/** Puts a PNG on the clipboard as a picture. */
export function copyPicture(png: unknown): boolean {
  if (!isCopyablePng(png)) return false
  const image = nativeImage.createFromBuffer(Buffer.from(png))
  if (image.isEmpty()) return false
  clipboard.writeImage(image)
  return true
}
