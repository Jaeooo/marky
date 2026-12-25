const assert = require('node:assert/strict')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { copyFolderText } = loadTs(resolve('src/main/folder-text.ts'), {
  './document-links': { OPEN_EXT: /\.(md|png)$/, TEXTLESS_EXT: /\.png$/ }
})

test("a folder's documents are copied as text, without hidden files or anything behind a link", async () => {
  const base = fs.mkdtempSync(join(tmpdir(), 'muni-folder-'))
  const [root, dest, outside] = ['root', 'dest', 'outside'].map((name) => join(base, name))
  for (const dir of [root, join(root, 'sub'), join(root, '.git'), join(root, 'own'), outside])
    fs.mkdirSync(dir)
  const put = (...path) => fs.writeFileSync(join(...path), path.at(-1))
  put(root, 'a.md')
  put(root, 'sub', 'b.md')
  put(root, 'c.exe')
  put(root, 'd.png')
  put(root, '.secret.md')
  put(root, '.git', 'e.md')
  put(root, 'own', 'f.md')
  put(outside, 'g.md')
  fs.symlinkSync(outside, join(root, 'link'), 'junction')
  const read = []
  const options = {
    readText: async (path) => {
      read.push(path)
      return fs.readFileSync(path, 'utf8').toUpperCase()
    },
    isStopped: () => false,
    avoid: join(root, 'own')
  }
  const copies = () => fs.readdirSync(dest, { recursive: true }).filter((n) => n.endsWith('.txt'))
  assert.deepEqual({ ...(await copyFolderText(root, dest, options)) }, { files: 2, left: 0 })
  assert.deepEqual(copies().sort(), ['a.md.txt', join('sub', 'b.md.txt')])
  assert.equal(fs.readFileSync(join(dest, 'a.md.txt'), 'utf8'), 'A.MD')

  // Unchanged files are not read again; a deleted file's copy goes.
  fs.rmSync(join(root, 'a.md'))
  await copyFolderText(root, dest, options)
  assert.equal(read.length, 2)
  assert.deepEqual(copies(), [join('sub', 'b.md.txt')])
})
