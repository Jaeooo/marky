const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const { inflateSync } = require('node:zlib')
const loadTs = require('./helpers/load-ts.cjs')
// It marks itself as an ES module without a default; Node's own import() gives it one.
// The code sets it in its own process, but these tests give it a global object of its own.
global.window = {}
const utif2 = { __esModule: true, default: require('utif2') }
const { convertToHtml } = loadTs(resolve('src/main/convert.ts'), { utif2 }, { Buffer })
const { heicPicture, png, upright } = loadTs(resolve('src/main/pictures.ts'), {}, { Buffer })

/** A TIFF of uncompressed pages: each has its tags as [id, value] and its bytes. */
function tiff(pages) {
  const parts = [Buffer.from('II*\0\0\0\0\0', 'latin1')]
  let end = 8
  let link = 4
  for (const { tags, bytes } of pages) {
    const all = [...tags, [273, end], [279, bytes.length]].sort((a, b) => a[0] - b[0])
    const at = end + bytes.length
    const directory = Buffer.alloc(2 + all.length * 12 + 4 + 8)
    directory.writeUInt16LE(all.length)
    all.forEach(([id, value], i) => {
      const entry = 2 + i * 12
      const fraction = id === 282 || id === 283
      directory.writeUInt16LE(id, entry)
      directory.writeUInt16LE(fraction ? 5 : 4, entry + 2)
      directory.writeUInt32LE(1, entry + 4)
      directory.writeUInt32LE(fraction ? at + directory.length - 8 : value, entry + 8)
      if (fraction) directory.writeUInt32LE(value, directory.length - 8)
    })
    directory.writeUInt32LE(1, directory.length - 4)
    parts.push(Buffer.from(bytes), directory)
    const whole = Buffer.concat(parts)
    whole.writeUInt32LE(at, link)
    parts.splice(0, parts.length, whole)
    link = at + 2 + all.length * 12
    end = whole.length
  }
  return parts[0]
}

const grey = (width, height, bits, more = []) => [
  [256, width],
  [257, height],
  [258, bits],
  [259, 1],
  [262, 1],
  [277, 1],
  ...more
]

/** The red of each pixel of a PNG that png() made. */
function reds(file) {
  const width = file.readUInt32BE(16)
  const at = file.indexOf('IDAT')
  const lines = inflateSync(file.subarray(at + 4, at + 4 + file.readUInt32BE(at - 4)))
  const out = []
  for (let line = 0; line < lines.length; line += width * 4 + 1)
    for (let x = 0, value = 0; x < width; x++)
      out.push((value = (value + lines[line + 1 + x * 4]) & 255))
  return out
}

test('every page of a TIFF is a sheet of its real size', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-pictures-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const save = (name, pages) => {
    writeFileSync(join(dir, name), tiff(pages))
    return join(dir, name)
  }
  const target = await convertToHtml(
    save('scan.tif', [
      { tags: grey(3, 1, 4), bytes: [0x1f, 0x80] },
      // A small copy of a page is none.
      { tags: grey(1, 1, 8, [[254, 1]]), bytes: [9] },
      // 192 dots an inch, lying on its side.
      {
        tags: grey(4, 2, 8, [
          [274, 6],
          [282, 192],
          [283, 192]
        ]),
        bytes: [1, 2, 3, 4, 5, 6, 7, 8]
      }
    ]),
    dir
  )
  const html = readFileSync(target, 'utf8')
  assert.deepEqual(
    [...html.matchAll(/<section class="sheet" style="([^"]*)"><img src="([^"]*)"/g)].map((m) => [
      m[1],
      m[2]
    ]),
    [
      ['width:3px;height:1px', '1.png'],
      ['width:1px;height:2px', '2.png']
    ]
  )
  assert.deepEqual(reds(readFileSync(join(target, '../1.png'))), [17, 255, 136])
  assert.deepEqual(reds(readFileSync(join(target, '../2.png'))), [5, 1, 6, 2, 7, 3, 8, 4])

  const cmyk = grey(2, 1, 8).map(([id, value]) => [id, { 262: 5, 277: 4 }[id] ?? value])
  const print = save('cmyk.tif', [{ tags: cmyk, bytes: [255, 0, 0, 0, 0, 0, 0, 0] }])
  const printed = await convertToHtml(print, dir)
  assert.deepEqual(reds(readFileSync(join(printed, '../1.png'))), [0, 255])

  // Colours that the decoder does not know must not open as an empty page.
  const lab = grey(1, 1, 8).map(([id, value]) => [id, id === 262 ? 8 : value])
  await assert.rejects(convertToHtml(save('lab.tif', [{ tags: lab, bytes: [200] }]), dir))
  const planes = [...grey(1, 1, 8).filter(([id]) => id !== 277), [277, 3], [284, 2]]
  await assert.rejects(convertToHtml(save('planes.tif', [{ tags: planes, bytes: [1, 2, 3] }]), dir))
  writeFileSync(join(dir, 'broken.tiff'), 'II*\0')
  await assert.rejects(convertToHtml(join(dir, 'broken.tiff'), dir))
})

test('a picture is turned as its orientation asks', () => {
  const picture = { width: 2, height: 1, data: new Uint8Array(new Uint32Array([1, 2]).buffer) }
  const turned = (orientation) => {
    const { width, height, data } = upright(picture, orientation)
    return [width, height, ...new Uint32Array(data.buffer)]
  }
  assert.deepEqual([1, 2, 3, 4].map(turned), [
    [2, 1, 1, 2],
    [2, 1, 2, 1],
    [2, 1, 2, 1],
    [2, 1, 1, 2]
  ])
  assert.deepEqual([5, 6, 7, 8].map(turned), [
    [1, 2, 1, 2],
    [1, 2, 1, 2],
    [1, 2, 2, 1],
    [1, 2, 2, 1]
  ])
})

test('a PNG names its colours, and a HEIC file that is none stays as it is', async () => {
  const dot = { width: 1, height: 1, data: Uint8Array.from([1, 2, 3, 255]) }
  assert.equal(png(dot).includes('iCCP'), false)
  assert.equal(png(dot, Buffer.from('profile')).includes('iCCPicc\0\0'), true)
  const jpeg = Buffer.from('ffd8ffe000104a464946', 'hex')
  assert.equal(await heicPicture(jpeg), jpeg)
  await assert.rejects(heicPicture(Buffer.from('\0\0\0\x18ftypheic', 'latin1')))
})
