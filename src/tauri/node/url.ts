// The converters share a file with the code that follows links, which needs these; they do not.
const missing = (): never => {
  throw new Error('Not in the converter')
}
export const pathToFileURL = missing
export const fileURLToPath = missing
