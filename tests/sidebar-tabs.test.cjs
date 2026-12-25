const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { sidebarTabs, sidebarView, UNREAD_HEADINGS } = loadTs(
  resolve('src/renderer/src/sidebar-tabs.ts')
)
const heading = { id: 'a', text: 'A', level: 1 }
const pdfTabs = (headings, folder = null) => sidebarTabs(folder, headings, [], true, false)
const view = (headings, chosen = 'files', last = null, folder = null) =>
  JSON.parse(JSON.stringify(sidebarView(pdfTabs(headings, folder), chosen, headings, last)))

test('no tab opens for a first PDF until its outline is read', () => {
  assert.deepEqual(view(UNREAD_HEADINGS), { tabs: [], current: null })
  assert.deepEqual(view([heading]), { tabs: ['outline', 'pages', 'bookmarks'], current: 'outline' })
  assert.deepEqual(view([]), { tabs: ['pages', 'bookmarks'], current: 'pages' })
  assert.equal(view([{ ...heading, guessed: true }]).current, 'pages')
})

test('the files stay open, and so does the tab of the document before', () => {
  assert.deepEqual(view(UNREAD_HEADINGS, 'files', null, '/f'), {
    tabs: ['files'],
    current: 'files'
  })
  const last = { tabs: ['outline', 'bookmarks'], current: 'outline' }
  assert.deepEqual(view(UNREAD_HEADINGS, 'files', last), last)
  assert.equal(view(UNREAD_HEADINGS, 'bookmarks', last).current, 'bookmarks')
})
