// Node's `path`. Paths in the converters are web-like, but for the document's own.
import path from 'path-browserify'

export const posix = path
export const { join, dirname, basename, extname, resolve, relative } = path
export const sep = '/'
export const isAbsolute = path.isAbsolute
export default path
