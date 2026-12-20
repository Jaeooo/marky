import { utilityProcess } from 'electron'
import { existsSync } from 'fs'
import { stat } from 'fs/promises'
import { join } from 'path'

/** Converted pages by file and version, so Back/Forward and reopening do not convert again. */
const pages = new Map<string, string>()

/** Convert in a utility process (see convert-worker.ts) and reuse the page while the file is unchanged. */
export async function convertedPage(path: string, tempDir: string): Promise<string> {
  const { mtimeMs, size } = await stat(path)
  const key = `${path}\0${mtimeMs}\0${size}`
  const cached = pages.get(key)
  if (cached && existsSync(cached)) return cached
  const target = await new Promise<string>((resolve, reject) => {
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
  pages.set(key, target)
  return target
}

