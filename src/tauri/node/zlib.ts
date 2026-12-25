import { inflateSync, zlibSync } from 'fflate'

export const inflateRawSync = (data: Uint8Array): Buffer => {
  const text = inflateSync(data)
  return Buffer.from(text.buffer, text.byteOffset, text.length)
}
export const deflateSync = (data: Uint8Array, options?: { level?: number }): Buffer =>
  Buffer.from(zlibSync(data, { level: (options?.level ?? 6) as 6 }))

const TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value
})
export function crc32(data: Uint8Array): number {
  let sum = 0xffffffff
  for (const byte of data) sum = TABLE[(sum ^ byte) & 255] ^ (sum >>> 8)
  return (sum ^ 0xffffffff) >>> 0
}
