// The part of Node's `crypto` that takes passwords off Office and OpenDocument files. The
// browser's own needs an answer to wait for, and these libraries do not wait.
import { cbc, ecb, gcm } from '@noble/ciphers/aes.js'
import { hmac } from '@noble/hashes/hmac.js'
import { md5, sha1 } from '@noble/hashes/legacy.js'
import { pbkdf2 } from '@noble/hashes/pbkdf2.js'
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js'
import Blowfish from 'crypto-js/blowfish'
import CryptoJS from 'crypto-js/core'
import 'crypto-js/lib-typedarrays'
import 'crypto-js/mode-cfb'
import 'crypto-js/pad-nopadding'

const HASHES = { md5, sha1, sha256, sha384, sha512 }

function hashOf(name: string): (typeof HASHES)[keyof typeof HASHES] {
  const found = HASHES[name.toLowerCase().replace('-', '') as keyof typeof HASHES]
  if (!found) throw new Error(`Unknown digest ${name}`)
  return found
}
/** In a browser the `cfb` library gives lists of numbers for bytes. */
type Data = string | Uint8Array | number[]
const bytes = (data: Data): Uint8Array =>
  data instanceof Uint8Array ? data : Buffer.from(data as string)

interface Hash {
  update(data: Data): Hash
  digest(): Buffer
}
function wrap(state: { update(data: Uint8Array): unknown; digest(): Uint8Array }): Hash {
  const hash: Hash = {
    update(data) {
      state.update(bytes(data))
      return hash
    },
    digest: () => Buffer.from(state.digest())
  }
  return hash
}
export const getHashes = (): string[] => Object.keys(HASHES)
export const createHash = (name: string): Hash => wrap(hashOf(name).create())
export const createHmac = (name: string, key: Data): Hash =>
  wrap(hmac.create(hashOf(name), bytes(key)))
export const pbkdf2Sync = (
  password: Data,
  salt: Data,
  rounds: number,
  length: number,
  digest: string
): Buffer =>
  Buffer.from(pbkdf2(hashOf(digest), bytes(password), bytes(salt), { c: rounds, dkLen: length }))
export const randomBytes = (length: number): Buffer =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(length)))

/** CFB in blocks of 64 bits, as OpenSSL's `bf-cfb`. */
function blowfish(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const words = (part: Uint8Array): CryptoJS.lib.WordArray =>
    CryptoJS.lib.WordArray.create(Uint8Array.from(part))
  const plain = Blowfish.decrypt(
    CryptoJS.lib.CipherParams.create({ ciphertext: words(data) }),
    words(key),
    {
      iv: words(iv),
      mode: CryptoJS.mode.CFB,
      padding: CryptoJS.pad.NoPadding
    }
  )
  const out = new Uint8Array(data.length)
  for (let i = 0; i < out.length; i++) out[i] = plain.words[i >>> 2] >>> (24 - (i % 4) * 8)
  return out
}

/**
 * Decrypts whole blocks. Each `update` is taken by itself, but for the vector of CBC, which is
 * the last block of the one before.
 */
export function createDecipheriv(name: string, key: Uint8Array, start: Data): unknown {
  let iv = bytes(start)
  let tag = new Uint8Array()
  let wrong = false
  const plain = { disablePadding: true }
  const cipher = {
    setAutoPadding: () => cipher,
    setAuthTag(value: Uint8Array) {
      tag = Uint8Array.from(value)
      return cipher
    },
    update(part: Uint8Array): Buffer {
      // The ciphers look at whole arrays, not at parts of one.
      const data = Uint8Array.from(part)
      if (!data.length) return Buffer.alloc(0)
      if (/-gcm$/.test(name))
        try {
          return Buffer.from(gcm(key, iv).decrypt(Buffer.concat([data, tag])))
        } catch {
          wrong = true // Node tells at the end.
          return Buffer.alloc(0)
        }
      if (/-ecb$/.test(name)) return Buffer.from(ecb(key, plain).decrypt(data))
      if (name === 'bf-cfb') return Buffer.from(blowfish(key, iv, data))
      if (!/^aes-\d+-cbc$/.test(name)) throw new Error(`Unknown cipher ${name}`)
      const text = cbc(key, iv, plain).decrypt(data)
      iv = data.slice(-16)
      return Buffer.from(text)
    },
    final(): Buffer {
      if (wrong) throw new Error('Unsupported state or unable to authenticate data')
      return Buffer.alloc(0)
    }
  }
  return cipher
}
export default { getHashes, createHash, createHmac, pbkdf2Sync, randomBytes, createDecipheriv }
