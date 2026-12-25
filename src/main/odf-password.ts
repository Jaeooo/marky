import { createDecipheriv, createHash, pbkdf2Sync } from 'crypto'
import type JSZip from 'jszip'
import { inflateRawSync } from 'zlib'
import { LOCKED } from './convert'

const UNKNOWN = 'Unknown kind of password'

/** An attribute of the first element that has it. */
const attribute = (xml: string, name: string): string =>
  new RegExp(`\\b(?:manifest|loext):${name}="([^"]*)"`).exec(xml)?.[1] ?? ''
const bytes = (xml: string, name: string): Buffer => Buffer.from(attribute(xml, name), 'base64')

/** A number that says how much work the key takes: a file must not ask for hours of it. */
function amount(xml: string, name: string, most: number): number {
  const value = Number(attribute(xml, name))
  if (!(value > 0 && value <= most)) throw new Error(UNKNOWN)
  return value
}

/** Takes the password off an OpenDocument file (ODS, ODT). */
export async function unlockOdf(data: Buffer, password?: string): Promise<Buffer> {
  const { default: Zip } = await import('jszip')
  const zip: JSZip = await Zip.loadAsync(data)
  const manifest = (await zip.file('META-INF/manifest.xml')?.async('string')) ?? ''
  if (!manifest.includes('<manifest:encryption-data')) return data
  if (password === undefined) throw new Error(LOCKED)

  // LibreOffice 24.2 and later lock the whole file, older versions each file in it by itself.
  const whole = zip.file('encrypted-package')
  if (whole) return unlock(manifest, await whole.async('nodebuffer'), password)

  const entries = manifest.match(
    /<manifest:file-entry\b[^>]*?(?:\/>|>[\s\S]*?<\/manifest:file-entry>)/g
  )
  for (const entry of entries ?? []) {
    const name = attribute(entry, 'full-path')
    const file = zip.file(name)
    if (file && entry.includes('<manifest:encryption-data'))
      zip.file(name, await unlock(entry, await file.async('nodebuffer'), password))
  }
  const bare = /<manifest:encryption-data[\s\S]*?<\/manifest:encryption-data>/g
  zip.file('META-INF/manifest.xml', manifest.replace(bare, ''))
  return zip.generateAsync({ type: 'nodebuffer' })
}

async function unlock(entry: string, content: Buffer, password: string): Promise<Buffer> {
  const start = createHash(
    /sha256/i.test(attribute(entry, 'start-key-generation-name')) ? 'sha256' : 'sha1'
  )
    .update(password)
    .digest()
  const salt = bytes(entry, 'salt')
  const iv = bytes(entry, 'initialisation-vector')
  const algorithm = attribute(entry, 'algorithm-name')

  if (/aes256-gcm/.test(algorithm)) {
    if (!/argon2id/.test(attribute(entry, 'key-derivation-name'))) throw new Error(UNKNOWN)
    const { argon2id } = await import('hash-wasm')
    const key = await argon2id({
      password: start,
      salt,
      iterations: amount(entry, 'argon2-iterations', 100),
      memorySize: amount(entry, 'argon2-memory', 1024 * 1024),
      parallelism: amount(entry, 'argon2-lanes', 64),
      hashLength: 32,
      outputType: 'binary'
    })
    // The file repeats the vector before the text, and ends with the tag that proves the key.
    const cipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
    cipher.setAuthTag(content.subarray(-16))
    const packed = cipher.update(content.subarray(iv.length, -16))
    try {
      cipher.final()
    } catch {
      throw new Error(LOCKED)
    }
    return inflateRawSync(packed)
  }

  const aes = /aes(128|192|256)-cbc/.exec(algorithm)?.[1]
  if (!aes && !/blowfish/i.test(algorithm)) throw new Error(UNKNOWN)
  const rounds = amount(entry, 'iteration-count', 10_000_000)
  const key = pbkdf2Sync(start, salt, rounds, aes ? Number(aes) / 8 : 16, 'sha1')
  const cipher = createDecipheriv(aes ? `aes-${aes}-cbc` : 'bf-cfb', key, iv)
  // With a wrong key the padding is wrong too; the checksum is what tells.
  cipher.setAutoPadding(false)
  let packed = Buffer.concat([cipher.update(content), cipher.final()])
  if (aes) packed = packed.subarray(0, Math.max(0, packed.length - (packed.at(-1) ?? 0)))
  const sum = createHash(/sha256/i.test(attribute(entry, 'checksum-type')) ? 'sha256' : 'sha1')
    .update(packed.subarray(0, 1024))
    .digest()
  if (!sum.equals(bytes(entry, 'checksum'))) throw new Error(LOCKED)
  return inflateRawSync(packed)
}
