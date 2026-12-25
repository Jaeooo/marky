import { utilityProcess } from 'electron'
import { existsSync } from 'fs'
import { readFile, stat } from 'fs/promises'
import { join } from 'path'
import { isOldContainer, isOldSlides, SLIDES_EXT } from './convert'
import type { Job } from './convert-worker'
import { filePasswords } from './pdf-file'
import { drawSlides } from './slides'

/** Converted pages by file and version, so Back/Forward and reopening do not convert again. */
const pages = new Map<string, string>()

/** Convert in a utility process (see convert-worker.ts) and reuse the page while the file is unchanged. */
export async function convertedPage(path: string, tempDir: string): Promise<string> {
  const { mtimeMs, size } = await stat(path)
  const key = `${path}\0${mtimeMs}\0${size}`
  const cached = pages.get(key)
  if (cached && existsSync(cached)) return cached
  const password = filePasswords.get(path)
  let target: string
  if (SLIDES_EXT.test(path)) {
    let data = await readFile(path)
    if (isOldContainer(data) && !isOldSlides(data))
      data = Buffer.from((await inWorker({ unlock: path, password })).data)
    target = await drawSlides(path, data, tempDir, password)
  } else ({ target } = await inWorker({ path, tempDir, password }))
  pages.set(key, target)
  return target
}

function inWorker(job: Job): Promise<{ target: string; data: Uint8Array }> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(join(__dirname, 'convert-worker.js'), [], {
      serviceName: 'Muni document conversion'
    })
    let settled = false
    child.once('message', (reply: { target: string; data: Uint8Array; error?: string }) => {
      settled = true
      if (reply.target || reply.data) resolve(reply)
      else reject(new Error(reply.error ?? 'Conversion failed'))
      child.kill()
    })
    child.once('exit', (code) => {
      if (!settled) reject(new Error(`Conversion stopped (${code})`))
    })
    child.postMessage(job)
  })
}
