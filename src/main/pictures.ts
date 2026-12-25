import { writeFile } from 'fs/promises'
import { join } from 'path'
import { crc32, deflateSync } from 'zlib'
import type { IFD } from 'utif2'
import { sheetsPage } from './convert'

// Pictures that Chromium cannot draw: photos of phones (HEIC) and scans (TIFF), as PNG.

interface Picture {
  width: number
  height: number
  /** Red, green, blue and alpha of each pixel. */
  data: Uint8Array
}

function chunk(name: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(name, 'latin1'), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

/** `profile`: the ICC profile that says what the colours mean, when they are not sRGB. */
export function png({ width, height, data }: Picture, profile?: Uint8Array): Buffer {
  const row = width * 4
  const lines = Buffer.alloc((row + 1) * height)
  for (let y = 0; y < height; y++) {
    const from = y * row
    const to = y * (row + 1) + 1
    // The "Sub" filter, each value less the one to its left: photos get much smaller.
    lines[to - 1] = 1
    for (let x = 0; x < row; x++) lines[to + x] = data[from + x] - (x < 4 ? 0 : data[from + x - 4])
  }
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0])
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    ...(profile
      ? [chunk('iCCP', Buffer.concat([Buffer.from('icc\0\0', 'latin1'), deflateSync(profile)]))]
      : []),
    // Fast: the file only lives in the temp folder.
    chunk('IDAT', deflateSync(lines, { level: 1 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

interface HeifImage {
  get_width(): number
  get_height(): number
  is_primary(): boolean
  display(
    target: { data: Uint8ClampedArray; width: number; height: number },
    done: (result: { data: Uint8ClampedArray } | null) => void
  ): void
}

/** The first RGB colour profile in a HEIC file: iPhones write their wider colours with one. */
function heicProfile(data: Buffer): Buffer | undefined {
  for (let at = data.indexOf('colrprof'); at >= 4; at = data.indexOf('colrprof', at + 8)) {
    const profile = data.subarray(at + 8, at - 4 + data.readUInt32BE(at - 4))
    if (profile.toString('latin1', 16, 20) === 'RGB ') return profile
  }
  return undefined
}

/** A HEIC photo as PNG, turned the way it was taken. */
export async function heicPicture(data: Buffer): Promise<Buffer> {
  // Some files are only named so, and hold a JPEG that Chromium draws itself.
  if (data.toString('latin1', 4, 8) !== 'ftyp') return data
  // @ts-expect-error: comes without types
  const { default: heif } = await import('libheif-js/wasm-bundle.js')
  const images: HeifImage[] = new heif.HeifDecoder().decode(data)
  const image = images.find((one) => one.is_primary()) ?? images[0]
  if (!image) throw new Error('No picture in the HEIC file')
  const [width, height] = [image.get_width(), image.get_height()]
  const drawn = await new Promise<{ data: Uint8ClampedArray } | null>((done) =>
    image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, done)
  )
  if (!drawn) throw new Error('The HEIC picture cannot be decoded')
  return png({ width, height, data: new Uint8Array(drawn.data.buffer) }, heicProfile(data))
}

/** Turned and mirrored as TIFF's orientation 1 to 8 asks. */
export function upright({ width, height, data }: Picture, orientation: number): Picture {
  if (!(orientation >= 2 && orientation <= 8)) return { width, height, data }
  const sideways = orientation >= 5
  const [w, h] = sideways ? [height, width] : [width, height]
  const from = new Uint32Array(data.buffer, data.byteOffset, width * height)
  const to = new Uint32Array(width * height)
  const right = [2, 3, 7, 8].includes(orientation)
  const bottom = [3, 4, 6, 7].includes(orientation)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let [column, line] = sideways ? [y, x] : [x, y]
      if (right) column = width - 1 - column
      if (bottom) line = height - 1 - line
      to[y * w + x] = from[line * width + column]
    }
  return { width: w, height: h, data: new Uint8Array(to.buffer) }
}

const tag = (page: IFD, id: number): number | undefined =>
  (page[`t${id}`] as number[] | undefined)?.[0]

/** Pixels in one CSS pixel; the resolution counts only when it can be one of a scan. */
function density(page: IFD, id: number): number {
  const [over, under] = (page[`t${id}`] as unknown as [number, number][] | undefined)?.[0] ?? [0, 1]
  const unit = tag(page, 296) ?? 2
  const dpi = unit === 1 ? 0 : (over / under) * (unit === 3 ? 2.54 : 1)
  return dpi >= 50 && dpi <= 2400 ? dpi / 96 : 1
}

/**
 * Whether UTIF draws the page right. It draws noise, and says nothing, for the rest.
 * shortcut: those rare kinds do not open; use a build of libtiff when readers have such files.
 */
function readable(page: IFD): boolean {
  const compression = tag(page, 259) ?? 1
  const colour = tag(page, 262) ?? 0
  const bits = tag(page, 258) ?? 1
  const samples = tag(page, 277) ?? 1
  const fax = [2, 3, 4].includes(compression)
  return (
    (fax || [1, 5, 6, 7, 8, 32773, 32946].includes(compression)) &&
    // Grey, RGB, a palette, CMYK, and the colours of JPEG.
    ([0, 1, 2, 3, 5].includes(colour) || (colour === 6 && [6, 7].includes(compression))) &&
    // Each colour in a part of its own.
    !(tag(page, 284) === 2 && samples > 1) &&
    // CMYK as JPEG or in 16 bits, and the old kind of JPEG in grey.
    !(colour === 5 && (compression === 7 || bits !== 8)) &&
    !(compression === 6 && colour !== 6) &&
    !(bits === 32 && tag(page, 339) !== 3) &&
    !(bits === 16 && samples === 2) &&
    // The bits of each byte from right to left.
    !(tag(page, 266) === 2 && !fax && bits < 8)
  )
}

function colours(toRGBA8: (page: IFD) => Uint8Array, page: IFD): Uint8Array {
  const { width, height } = page
  // UTIF leaves out grey of 4 bits: make it 8.
  if (tag(page, 262) === 1 && tag(page, 258) === 4 && (tag(page, 277) ?? 1) === 1) {
    const grey = new Uint8Array(width * height)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        grey[y * width + x] =
          ((page.data[y * Math.ceil(width / 2) + (x >> 1)] >> (x & 1 ? 0 : 4)) & 15) * 17
    page.data = grey
    page.t258 = [8]
  }
  const data = toRGBA8(page)
  // UTIF says nothing about colours that it does not know, and leaves them all empty.
  if (!data.some(Boolean)) throw new Error('Unknown colours in the TIFF file')
  // A fourth value that the file does not call alpha is no transparency.
  if (tag(page, 262) === 2 && ![1, 2].includes(tag(page, 338) ?? 0))
    for (let i = 3; i < data.length; i += 4) data[i] = 255
  return data
}

/** Every page of a TIFF as a sheet of its real size. The pictures are written to `dir`. */
export async function tiffPage(path: string, data: Buffer, dir: string): Promise<string> {
  // UTIF asks a browser's window for a colour library before it does CMYK by itself.
  Object.assign(globalThis, { window: {} })
  const { default: UTIF } = await import('utif2')
  // Without the small copies of a page that some programs add.
  const pages = UTIF.decode(data).filter((page) => page.t256 && !((tag(page, 254) ?? 0) & 1))
  if (!pages.length) throw new Error('No picture in the TIFF file')
  const size = { width: 0, height: 0 }
  let body = ''
  for (const [index, page] of pages.entries()) {
    // Some files leave out how many values a pixel has: one for each number of bits.
    page.t277 ??= [(page.t258 as number[] | undefined)?.length ?? 1]
    if (!readable(page)) throw new Error('Unknown kind of TIFF')
    UTIF.decodeImage(data, page)
    const orientation = tag(page, 274) ?? 1
    const picture = upright(
      { width: page.width, height: page.height, data: colours(UTIF.toRGBA8, page) },
      orientation
    )
    // A long file does not have all its pages in memory.
    page.data = new Uint8Array()
    await writeFile(join(dir, `${index + 1}.png`), png(picture))
    const [across, down] = orientation >= 5 ? [283, 282] : [282, 283]
    const width = Math.max(1, Math.round(picture.width / density(page, across)))
    const height = Math.max(1, Math.round(picture.height / density(page, down)))
    size.width = Math.max(size.width, width)
    size.height = Math.max(size.height, height)
    body += `<section class="sheet" style="width:${width}px;height:${height}px"><img src="${index + 1}.png" alt="${index + 1}"></section>`
  }
  return sheetsPage(path, body, size, [])
}
