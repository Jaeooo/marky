// What libraries written for Node expect to find. Imported before any of them.
import { Buffer } from 'buffer'

Object.assign(globalThis, {
  global: globalThis,
  Buffer,
  process: { env: {}, version: '', versions: {}, nextTick: queueMicrotask }
})
