/** What the Windows tab bar's buttons do, apart from the window they act on. */
export interface TabCommandActions {
  newTab: () => void
  navigate: (direction: 'back' | 'forward') => void
  toggleSidebar: () => void
  toggleAgent: () => void
  toggleSplit: () => void
  pickFolder: () => void
  quickOpen: () => void
  toggleTheme: () => void
  openSettings: () => void
  minimize: () => void
  toggleMaximize: () => void
  close: () => void
  /** Give the keys back to the document (arrows turn pages there). */
  focusDocument: () => void
}

/**
 * Each command's action, and whether the document gets the keys back afterwards: a
 * click on the bar focuses the bar's page. new-tab and settings focus their own tab,
 * and a minimized or closing window has nothing to focus.
 */
const COMMANDS: Record<string, [run: (actions: TabCommandActions) => void, refocus: boolean]> = {
  'new-tab': [(a) => a.newTab(), false],
  back: [(a) => a.navigate('back'), true],
  forward: [(a) => a.navigate('forward'), true],
  sidebar: [(a) => a.toggleSidebar(), true],
  agent: [(a) => a.toggleAgent(), true],
  // The pane that opens takes the keys itself.
  split: [(a) => a.toggleSplit(), false],
  'open-folder': [(a) => a.pickFolder(), true],
  'quick-open': [(a) => a.quickOpen(), true],
  theme: [(a) => a.toggleTheme(), true],
  settings: [(a) => a.openSettings(), false],
  minimize: [(a) => a.minimize(), false],
  maximize: [(a) => a.toggleMaximize(), true],
  close: [(a) => a.close(), false]
}

/** Run one tab bar command; anything unknown is ignored. */
export function runTabCommand(command: unknown, actions: TabCommandActions): void {
  const entry = typeof command === 'string' && Object.hasOwn(COMMANDS, command) && COMMANDS[command]
  if (!entry) return
  entry[0](actions)
  if (entry[1]) actions.focusDocument()
}
