export const setImmediate = (run: () => void): unknown => setTimeout(run)
export default { setImmediate }
