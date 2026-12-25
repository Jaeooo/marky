// The window and its tabs do what docs/features/02-window.md says, step by step.
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { after, test } = require('node:test')
const { EXE, sleep, start } = require('./driver.cjs')

const root = mkdtempSync(join(tmpdir(), 'muni-window-'))
after(async () => {
  for (let i = 0; i < 40; i++)
    try {
      return rmSync(root, { recursive: true, force: true })
    } catch {
      await sleep(100)
    }
})
const put = (name) => {
  writeFileSync(join(root, name), `# ${name}`)
  return join(root, name)
}
const data = (name) => {
  mkdirSync(join(root, name))
  writeFileSync(join(root, name, 'settings.json'), '{"language":"en","theme":"light"}')
  return join(root, name)
}

/** The tabs from left to right, the active one in brackets. */
const TABS = `[...document.querySelectorAll('[role=tab]')].map((t) =>
  t.getAttribute('aria-selected') === 'true' ? '[' + t.innerText.trim() + ']' : t.innerText.trim()).join(' ')`

/** Tells whether the bar comes to show these tabs, and what it shows if not. */
async function tabs(bar, expected) {
  await bar.until(`${TABS} === ${JSON.stringify(expected)}`, 6000).catch(() => {})
  assert.equal(await bar.run(TABS), expected)
}
const choose = async (app, bar, item) => {
  writeFileSync(join(app.folder, 'answer.txt'), item)
  await bar.run('marky.showTabMenu(5, 5)')
  await sleep(300)
}
const press = async (bar, name, action) => {
  const find = () =>
    bar.until(`(() => {
    const tab = [...document.querySelectorAll('[role=tab]')].find((t) => t.innerText.includes('${name}'))
    const r = (${action.close} ? tab?.querySelector('button') : tab)?.getBoundingClientRect()
    return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  // The bar's buttons change with the active tab, and the tabs move along.
  let at = await find()
  for (let still = 0; still < 5; await sleep(50)) {
    const now = await find()
    still = now.x === at.x ? still + 1 : 0
    at = now
  }
  const button = action.button ?? 'left'
  await bar.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at })
  for (const type of ['mousePressed', 'mouseReleased'])
    await bar.call('Input.dispatchMouseEvent', { type, ...at, button, clickCount: 1 })
}

test('tabs open, close and come back in their order', async () => {
  const app = await start({ data: data('a'), files: ['a.md', 'b.md', 'c.md', 'd.md'].map(put) })
  try {
    const bar = await app.bar()
    await tabs(bar, 'a.md b.md c.md [d.md]')
    await choose(app, bar, 'New Tab')
    await tabs(bar, 'a.md b.md c.md d.md [Home]')
    await press(bar, 'Home', { button: 'middle' })
    await tabs(bar, 'a.md b.md c.md [d.md]')
    await press(bar, 'b.md', {})
    await tabs(bar, 'a.md [b.md] c.md d.md')
    // The tab that comes to the closed one's place shows.
    await press(bar, 'b.md', { close: true })
    await tabs(bar, 'a.md [c.md] d.md')
    await press(bar, 'a.md', { button: 'middle' })
    await tabs(bar, '[c.md] d.md')
    await choose(app, bar, 'Reopen Closed Document')
    await tabs(bar, 'c.md d.md [a.md]')
    await choose(app, bar, 'Reopen Closed Document')
    await tabs(bar, 'c.md d.md a.md [b.md]')
    // Side by side with another, then with itself.
    writeFileSync(join(app.folder, 'answer.txt'), 'Side by Side')
    await bar.run(`marky.tabCommand('split')`)
    await tabs(bar, 'c.md d.md a.md b.md [b.md]')
    await bar.run(`marky.tabCommand('split')`)
    await tabs(bar, 'c.md d.md a.md [b.md]')
    // The settings have one tab, which is there already the second time.
    await bar.run(`marky.tabCommand('settings')`)
    await tabs(bar, 'c.md d.md a.md b.md [Settings]')
    await press(bar, 'a.md', {})
    await bar.run(`marky.tabCommand('settings')`)
    await tabs(bar, 'c.md d.md a.md b.md [Settings]')
  } finally {
    await app.stop({ keep: true })
  }
})

test('a tab counts as taken while its file is still read', async () => {
  const files = ['quick 1.md', 'quick 2.md'].map(put)
  const app = await start({ data: data('d') })
  try {
    const bar = await app.bar()
    await tabs(bar, '[Home]')
    await app.doc(`document.body.innerText.length > 0`)
    const again = [`--user-data-dir=${app.folder}`, ...files]
    if (process.env.MUNI_ARGS) again.splice(1, 0, ...process.env.MUNI_ARGS.split('|'))
    spawnSync(EXE, again, { timeout: 15000 })
    await tabs(bar, 'quick 1.md [quick 2.md]')
    // Side by side and back, faster than the second view can be read.
    for (let i = 0; i < 10; i++) {
      await bar.run(`marky.tabCommand('split')`)
      await bar.until(`document.querySelectorAll('[role=tab]').length === 3`)
      await bar.run(`marky.tabCommand('split')`)
      await tabs(bar, 'quick 1.md [quick 2.md]')
    }
  } finally {
    await app.stop({ keep: true })
  }
})

test('the last document gives way to the home screen, and closing that closes Muni', async () => {
  const app = await start({ data: data('b'), files: [put('last.md')] })
  try {
    const bar = await app.bar()
    await tabs(bar, '[last.md]')
    await app.doc(`document.querySelector('h1')?.innerText === 'last.md'`)
    await choose(app, bar, 'Close')
    await tabs(bar, '[Home]')
    await choose(app, bar, 'Close').catch(() => {})
    await app.ended()
  } finally {
    await app.stop({ keep: true })
  }
})

test('windows open, change their size and close one by one', async () => {
  const app = await start({ data: data('c'), files: [put('one.md')] })
  const bars = async () => {
    const all = []
    for (const one of await app.pages())
      if (await one.run('!!window.marky?.isTabBar').catch(() => false)) all.push(one)
    return all
  }
  const count = async (n) => {
    for (let i = 0; i < 100; i++, await sleep(60)) if ((await bars()).length === n) return
    assert.fail(`${(await bars()).length} windows, not ${n}`)
  }
  try {
    const bar = await app.bar()
    await tabs(bar, '[one.md]')
    await app.doc(`document.querySelector('h1')?.innerText === 'one.md'`)
    const before = await bar.run('innerWidth')
    // A test's Electron window does not grow over the screen.
    const grows = !process.env.MUNI_ARGS
    await bar.run(`marky.tabCommand('maximize')`)
    if (grows) await bar.until(`innerWidth > ${before}`)
    await bar.run(`marky.tabCommand('maximize')`)
    await bar.until(`innerWidth === ${before}`)
    await choose(app, bar, 'New Window')
    await count(2)
    // The last tab's x goes home first, then closes its window, not Muni.
    await press(bar, 'one.md', { close: true })
    await tabs(bar, '[Home]')
    await press(bar, 'Home', { close: true })
    await count(1)
    const [other] = await bars()
    await other.run(`marky.tabCommand('close')`).catch(() => {})
    await app.ended()
  } finally {
    await app.stop({ keep: true })
  }
})
