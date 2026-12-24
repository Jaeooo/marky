const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { runTabCommand } = loadTs(resolve('src/main/tab-commands.ts'))

function run(command) {
  const calls = []
  const actions = new Proxy(
    {},
    {
      get:
        (_target, name) =>
        (...args) =>
          calls.push([name, ...args].join(':'))
    }
  )
  runTabCommand(command, actions)
  return calls
}

test('every tab bar command runs its own action', () => {
  assert.deepEqual(run('new-tab'), ['newTab'])
  assert.deepEqual(run('settings'), ['openSettings'])
  assert.deepEqual(run('minimize'), ['minimize'])
  assert.deepEqual(run('close'), ['close'])
  assert.deepEqual(run('back'), ['navigate:back', 'focusDocument'])
  assert.deepEqual(run('forward'), ['navigate:forward', 'focusDocument'])
  assert.deepEqual(run('sidebar'), ['toggleSidebar', 'focusDocument'])
  assert.deepEqual(run('agent'), ['toggleAgent', 'focusDocument'])
  assert.deepEqual(run('split'), ['toggleSplit'])
  assert.deepEqual(run('open-folder'), ['pickFolder', 'focusDocument'])
  assert.deepEqual(run('quick-open'), ['quickOpen', 'focusDocument'])
  assert.deepEqual(run('theme'), ['toggleTheme', 'focusDocument'])
  // The maximize button once did nothing: the focus hand-back ran in its place.
  assert.deepEqual(run('maximize'), ['toggleMaximize', 'focusDocument'])
})

test('unknown or malformed commands do nothing', () => {
  for (const command of ['nope', 'toString', '__proto__', 7, null, undefined, {}])
    assert.deepEqual(run(command), [])
})
