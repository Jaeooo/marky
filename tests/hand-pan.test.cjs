const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

class Element {
  style = {}
  dataset = {}
  children = []
  append(child) {
    this.children.push(child)
    child.parent = this
  }
  remove() {
    this.parent.children = this.parent.children.filter((child) => child !== this)
  }
  setPointerCapture() {}
  getBoundingClientRect = () => ({ left: 0, top: 0 })
}

/** The app's window with one view of 800 × 600 px, and the text and a button in it. */
function setup({ width = 2000, height = 3000, image = false } = {}) {
  const listeners = {}
  const body = new Element()
  const view = Object.assign(new Element(), {
    clientWidth: 800,
    clientHeight: 600,
    scrollWidth: width,
    scrollHeight: height,
    scrollLeft: 100,
    scrollTop: 500,
    scrolled: [],
    scrollBy: ({ top }) => view.scrolled.push(top)
  })
  if (image) view.dataset.pan = ''
  const presses = []
  const text = Object.assign(new Element(), {
    closest: (selector) =>
      /pan\]/.test(selector) && (image || /scroller/.test(selector)) ? view : null,
    dispatchEvent: (event) => {
      presses.push(event)
      return !text.taken
    }
  })
  const button = Object.assign(new Element(), {
    closest: (s) => (/button/.test(s) ? button : null)
  })
  view.closest = () => null
  const window = {
    addEventListener: (name, listener) => (listeners[name] = listener),
    removeEventListener: (name) => delete listeners[name]
  }
  const { installHandPan } = loadTs(
    resolve('src/renderer/src/reading/hand-pan.ts'),
    {},
    {
      Element,
      KeyboardEvent: function (type, options) {
        return { type, ...options }
      },
      getComputedStyle: () => ({ visibility: 'visible' }),
      document: { body, createElement: () => new Element(), querySelectorAll: () => [view] },
      window
    }
  )
  const end = installHandPan()
  /** Sends an event; true when it was kept from everyone else. */
  const send = (name, options) => {
    let taken = false
    listeners[name]({
      isTrusted: true,
      target: text,
      button: 0,
      buttons: 1,
      detail: 1,
      timeStamp: 0,
      pointerId: 1,
      preventDefault: () => (taken = true),
      stopImmediatePropagation: () => (taken = true),
      ...options
    })
    return taken
  }
  return { window, view, text, button, body, presses, listeners, end, send }
}

test('the middle button moves the view both ways, and its drag is no click', () => {
  const { view, body, send } = setup()
  assert.equal(send('pointerdown', { button: 1, clientX: 400, clientY: 300 }), true)
  assert.equal(send('mousedown', { button: 1 }), true)
  send('pointermove', { clientX: 401, clientY: 300 })
  assert.deepEqual([view.scrollLeft, view.scrollTop, body.children.length], [100, 500, 0])
  send('pointermove', { clientX: 350, clientY: 340 })
  assert.deepEqual([view.scrollLeft, view.scrollTop], [150, 460])
  assert.equal(body.children[0].dataset.hand, 'grabbing')
  send('pointerup')
  assert.equal(body.children.length, 0)
  assert.equal(send('auxclick', { button: 1 }), true)
  send('pointermove', { clientX: 0, clientY: 0 })
  assert.equal(view.scrollLeft, 150)
})

test('a middle click without a drag stays a click', () => {
  const { send } = setup()
  send('pointerdown', { button: 1, clientX: 400, clientY: 300 })
  send('pointerup')
  assert.equal(send('auxclick', { button: 1 }), false)
})

test('Space scrolls when it is let go, unless it was held or used', () => {
  const { view, text, presses, send } = setup()
  assert.equal(send('keydown', { key: ' ', shiftKey: false }), true)
  assert.deepEqual(view.scrolled, [])
  assert.equal(send('keydown', { key: ' ', repeat: true }), true)
  send('keyup', { key: ' ', timeStamp: 80 })
  assert.deepEqual(view.scrolled, [525])
  send('keydown', { key: ' ', shiftKey: true })
  send('keyup', { key: ' ', timeStamp: 80 })
  assert.deepEqual(view.scrolled, [525, -525])
  // Someone else takes it, as the end of a page would.
  text.taken = true
  send('keydown', { key: ' ' })
  send('keyup', { key: ' ', timeStamp: 80 })
  assert.equal(presses.length, 3)
  text.taken = false
  send('keydown', { key: ' ' })
  send('keyup', { key: ' ', timeStamp: 900 })
  send('keydown', { key: ' ' })
  assert.equal(send('pointerdown', { clientX: 400, clientY: 300 }), true)
  assert.equal(send('mousedown'), true)
  send('pointermove', { clientX: 300, clientY: 300 })
  assert.equal(view.scrollLeft, 200)
  send('pointerup')
  send('keyup', { key: ' ', timeStamp: 200 })
  assert.equal(view.scrolled.length, 2)
})

test('Space is left alone on a button, with Ctrl, and where the page fits across', () => {
  const { button, send } = setup()
  assert.equal(send('keydown', { key: ' ', target: button }), false)
  assert.equal(send('keydown', { key: ' ', ctrlKey: true }), false)
  assert.equal(setup({ width: 800 }).send('keydown', { key: ' ' }), false)
})

test('the left button moves an image, but selects in a PDF', () => {
  const pdf = setup()
  pdf.send('pointerdown', { clientX: 400, clientY: 300 })
  pdf.send('pointermove', { clientX: 300, clientY: 300 })
  assert.equal(pdf.view.scrollLeft, 100)
  const image = setup({ image: true })
  image.send('pointerdown', { clientX: 400, clientY: 300 })
  image.send('pointermove', { clientX: 300, clientY: 300 })
  assert.equal(image.view.scrollLeft, 200)
  image.send('pointerup')
  assert.equal(image.send('click'), true)
})

test('scrollbars, a view that fits, and a button let go outside', () => {
  const { view, send } = setup()
  assert.equal(send('pointerdown', { button: 1, clientX: 805, clientY: 300 }), false)
  const small = setup({ width: 800, height: 600 })
  assert.equal(small.send('pointerdown', { button: 1, clientX: 400, clientY: 300 }), false)
  send('pointerdown', { button: 1, clientX: 400, clientY: 300 })
  send('pointermove', { clientX: 300, clientY: 300 })
  send('pointermove', { clientX: 200, clientY: 300, buttons: 0 })
  send('pointermove', { clientX: 100, clientY: 300 })
  assert.equal(view.scrollLeft, 200)
})

test('leaving the window lets go, and the end takes every listener away', () => {
  const { window, view, body, listeners, end, send } = setup()
  send('pointerdown', { button: 1, clientX: 400, clientY: 300 })
  send('pointermove', { clientX: 300, clientY: 300 })
  send('blur')
  assert.equal(body.children.length, 1)
  send('blur', { target: window })
  assert.equal(body.children.length, 0)
  send('pointermove', { clientX: 200, clientY: 300 })
  assert.equal(view.scrollLeft, 200)
  end()
  assert.deepEqual(Object.keys(listeners), [])
})
