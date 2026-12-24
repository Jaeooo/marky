const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { wheelTurner } = loadTs(resolve('src/renderer/src/pdf/wheel-turn.ts'))
const turns = (steps) => {
  const turn = wheelTurner()
  return steps.map(([delta, time]) => turn(delta, time)).filter(Boolean)
}

test('each notch of a mouse wheel turns a page, but not faster than it can be seen', () => {
  assert.deepEqual(
    turns([
      [100, 0],
      [100, 200],
      [-120, 400]
    ]),
    [1, 1, -1]
  )
  assert.deepEqual(
    turns([
      [100, 0],
      [100, 10],
      [100, 20],
      [100, 90]
    ]),
    [1, 1]
  )
})

test('a trackpad swipe turns one page however long it glides', () => {
  const swipe = (from, delta) => Array.from({ length: 60 }, (_, i) => [delta, from + i * 16])
  assert.deepEqual(turns(swipe(0, 12)), [1])
  assert.deepEqual(turns([...swipe(0, 12), ...swipe(1500, -12)]), [1, -1])
  assert.deepEqual(
    turns([
      [5, 0],
      [5, 16],
      [5, 32]
    ]),
    []
  )
})
