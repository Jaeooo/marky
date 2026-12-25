/** A TypeScript file as a function that runs it for a window: see vite.tauri.config.ts. */
declare module '*?for-window' {
  const run: (page: Window) => void
  export default run
}
