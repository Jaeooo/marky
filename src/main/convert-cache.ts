import { utilityProcess } from 'electron'
import { existsSync } from 'fs'
import { open, readFile, stat } from 'fs/promises'
import { join } from 'path'
import { LOCKED } from './convert'
import { drawSlides } from './slides'

/** Converted pages by file and version, so Back/Forward and reopening do not convert again. */
const pages = new Map<string, string>()

/** Convert in a utility process (see convert-worker.ts) and reuse the page while the file is unchanged. */
export async function convertedPage(path: string, tempDir: string): Promise<string> {
  const { mtimeMs, size } = await stat(path)
  const key = `${path}\0${mtimeMs}\0${size}`
  const cached = pages.get(key)
  if (cached && existsSync(cached)) return cached
  if (await isLocked(path)) throw new Error(LOCKED)
  const target = await (/\.pptx$/i.test(path) ? drawSlides : convertInWorker)(path, tempDir)
  pages.set(key, target)
  return target
}

/** With a password, a file of the newer Office kinds is no longer a zip but the older container. */
async function isLocked(path: string): Promise<boolean> {
  if (!/\.(docx|pptx|xlsx|xlsm)$/i.test(path)) return false
  const file = await open(path)
  try {
    const { buffer } = await file.read(Buffer.alloc(4), 0, 4, 0)
    // The container alone may be an older file with a newer name, which still opens.
    return (
      buffer.toString('hex') === 'd0cf11e0' &&
      (await readFile(path)).includes(Buffer.from('EncryptedPackage', 'utf16le'))
    )
  } finally {
    await file.close()
  }
}

function convertInWorker(path: string, tempDir: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const child = utilityProcess.fork(join(__dirname, 'convert-worker.js'), [], {
      serviceName: 'Muni document conversion'
    })
    let settled = false
    child.once('message', (reply: { target?: string; error?: string }) => {
      settled = true
      if (reply.target) resolve(reply.target)
      else reject(new Error(reply.error ?? 'Conversion failed'))
      child.kill()
    })
    child.once('exit', (code) => {
      if (!settled) reject(new Error(`Conversion stopped (${code})`))
    })
    child.postMessage({ path, tempDir })
  })
}
