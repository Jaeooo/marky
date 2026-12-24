const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

/** tabs.ts over stand-ins for Electron's windows and views. */
function harness() {
  let nextId = 0
  const windows = new Map()
  class WebContentsView {
    constructor() {
      const id = ++nextId
      this.webContents = {
        id,
        focused: 0,
        closed: false,
        focus() {
          this.focused++
        },
        close() {
          this.closed = true
        }
      }
    }
    setBackgroundColor() {}
    setBounds(bounds) {
      this.bounds = bounds
    }
  }
  const BrowserWindow = {
    fromId: (id) => windows.get(id) ?? null,
    fromWebContents: (contents) =>
      [...windows.values()].find((win) => win.webContents === contents) ?? null
  }
  const tabs = loadTs(resolve('src/main/tabs.ts'), { electron: { BrowserWindow, WebContentsView } })
  const owners = new Map()
  let focused
  let activations = 0
  const loaded = []
  tabs.initTabs({
    webPreferences: () => ({}),
    startDoc: (doc, win) => owners.set(doc, win),
    load: (doc) => loaded.push(doc.id),
    changed: () => {},
    windowOf: (doc) => owners.get(doc),
    focusedDoc: () => focused,
    tabInfo: (doc) => ({ path: `/doc-${doc.id}.md`, settings: false }),
    activeInfo: () => ({
      navigation: { canGoBack: false, canGoForward: false },
      edges: { left: 0, right: 0 }
    }),
    activated: () => activations++
  })
  const win = {
    id: 1,
    closed: false,
    attached: [],
    sent: [],
    isDestroyed: () => false,
    isMaximized: () => false,
    getContentSize: () => [800, 600],
    close() {
      this.closed = true
    }
  }
  win.webContents = { send: (channel, payload) => win.sent.push({ channel, payload }) }
  win.contentView = {
    addChildView: (view) => {
      if (!win.attached.includes(view)) win.attached.push(view)
    },
    removeChildView: (view) => {
      win.attached = win.attached.filter((other) => other !== view)
    }
  }
  windows.set(win.id, win)
  const active = () => tabs.activeTab(win)
  const focus = (doc) => {
    focused = doc
    tabs.activateTab(doc)
  }
  return { tabs, win, active, focus, loaded, activations: () => activations }
}

test('a new tab becomes the active one, alone on screen, below the tab bar', () => {
  const { tabs, win, active, activations } = harness()
  const a = tabs.addTab(win)
  const b = tabs.addTab(win)
  assert.equal(active(), b)
  assert.deepEqual([...tabs.tabsOf(win)], [a, b])
  assert.deepEqual(
    win.attached.map((view) => view.webContents),
    [b]
  )
  // Values made inside the loaded module belong to another realm: compare copies.
  assert.deepEqual(
    { ...win.attached[0].bounds },
    { x: 0, y: tabs.TAB_BAR_HEIGHT, width: 800, height: 560 }
  )
  assert.equal(b.focused, 1)
  assert.equal(activations(), 2)
  const { payload } = win.sent.at(-1)
  assert.equal(payload.activeId, b.id)
  assert.deepEqual(JSON.parse(JSON.stringify(payload.tabs)), [
    { id: a.id, path: `/doc-${a.id}.md`, settings: false },
    { id: b.id, path: `/doc-${b.id}.md`, settings: false }
  ])
})

test('a sleeping tab keeps its place and loads the app only when it is opened', () => {
  const { tabs, win, active, focus, loaded } = harness()
  const front = tabs.addTab(win, '/front.md')
  tabs.addSleepingTab(win, '/before.md', 0)
  tabs.addSleepingTab(win, '/after.md')
  const [before, middle, after] = tabs.tabsOf(win)
  assert.equal(middle, front)
  assert.equal(active(), front)
  assert.deepEqual(loaded, [front.id])
  focus(after)
  focus(front)
  focus(after)
  assert.deepEqual(loaded, [front.id, after.id])
  tabs.closeTab(before)
  assert.equal(before.closed, true)
  assert.equal(active(), after)
})

test('Ctrl+Tab wraps both ways; Ctrl+1-8 pick a tab and Ctrl+9 the last', () => {
  const { tabs, win, active, focus } = harness()
  const [a, b, c] = [tabs.addTab(win), tabs.addTab(win), tabs.addTab(win)]
  focus(c)
  tabs.switchTab(1)
  assert.equal(active(), a)
  focus(a)
  tabs.switchTab(-1)
  assert.equal(active(), c)
  focus(c)
  tabs.goToTab(2)
  assert.equal(active(), b)
  focus(b)
  tabs.goToTab(7)
  assert.equal(active(), b, 'no seventh tab: nothing changes')
  tabs.goToTab(9)
  assert.equal(active(), c)
})

test('closing the active tab shows its neighbour; closing the last tab closes the window', () => {
  const { tabs, win, active } = harness()
  const [a, b, c] = [tabs.addTab(win), tabs.addTab(win), tabs.addTab(win)]
  tabs.closeTab(c)
  assert.equal(c.closed, true)
  assert.equal(active(), b)
  tabs.closeTab(a)
  assert.equal(active(), b, 'closing a background tab keeps the active one')
  assert.deepEqual([...tabs.tabsOf(win)], [b])
  tabs.closeTab(b)
  assert.equal(win.closed, true)
  assert.equal(b.closed, false, 'the window closes its own last tab')
  tabs.closeTabs(win)
  assert.equal(b.closed, true)
  assert.equal(tabs.hasTabs(win), false)
})

test("only a window's own tab bar is taken as the sender, and tab ids are looked up in that window", () => {
  const { tabs, win } = harness()
  const a = tabs.addTab(win)
  assert.equal(tabs.senderTabBar({ sender: win.webContents }), win)
  assert.equal(tabs.senderTabBar({ sender: a }), undefined)
  assert.equal(tabs.tabById(win, a.id), a)
  assert.equal(tabs.tabById(win, 'x'), undefined)
  assert.equal(tabs.tabById(undefined, a.id), undefined)
})
