import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  detectFormat,
  inspect,
  UnsupportedFormatError,
  CorruptFileError,
} from '../src/lib/image/inspect'

const load = (n: string) => new Uint8Array(readFileSync(`tests/fixtures/${n}`))
const cats = (b: Uint8Array) => inspect(b).blocks.map((x) => x.category)

describe('detectFormat', () => {
  it('detects fixtures', () => {
    expect(detectFormat(load('gps.jpg'))).toBe('jpeg')
    expect(detectFormat(load('ai.png'))).toBe('png')
    expect(detectFormat(load('meta.webp'))).toBe('webp')
  })
  it('detects heic family and rejects avif/garbage', () => {
    const ftyp = (brand: string) =>
      new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, ...[...brand].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(detectFormat(ftyp('heic'))).toBe('heic')
    expect(detectFormat(ftyp('mif1'))).toBe('heic')
    expect(detectFormat(ftyp('avif'))).toBe(null)
    expect(detectFormat(new Uint8Array([1, 2, 3]))).toBe(null)
  })
  it('inspect heic returns no blocks', () => {
    const b = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(inspect(b)).toEqual({ format: 'heic', blocks: [] })
  })
})

describe('inspect jpeg', () => {
  const blocks = inspect(load('gps.jpg')).blocks
  it('categorises segments', () => {
    const c = blocks.map((b) => b.category)
    for (const k of ['exif', 'xmp', 'comment', 'c2pa', 'iptc', 'icc', 'image', 'structure'])
      expect(c).toContain(k)
  })
  it('blocks are contiguous and cover the file', () => {
    const buf = load('gps.jpg')
    let off = 0
    for (const b of blocks) {
      expect(b.offset).toBe(off)
      off += b.length
    }
    expect(off).toBe(buf.length)
  })
  it('has exactly one image block', () => {
    expect(blocks.filter((b) => b.category === 'image')).toHaveLength(1)
  })
  it('truncated jpeg is corrupt', () => {
    expect(() => inspect(load('gps.jpg').slice(0, 50))).toThrow(CorruptFileError)
  })
})

describe('inspect png', () => {
  it('categorises chunks', () => {
    const c = cats(load('ai.png'))
    for (const k of ['text', 'exif', 'c2pa', 'icc', 'image', 'structure', 'other']) expect(c).toContain(k)
  })
  it('tIME is other, contiguous coverage', () => {
    const buf = load('ai.png')
    const bl = inspect(buf).blocks
    expect(bl.find((b) => b.kind === 'tIME')?.category).toBe('other')
    expect(bl.reduce((s, b) => s + b.length, 0)).toBe(buf.length)
  })
  it('xmp iTXt is xmp', () => {
    expect(cats(load('ai.png'))).toContain('xmp')
  })
  it('truncated png is corrupt', () => {
    expect(() => inspect(load('ai.png').slice(0, 60))).toThrow(CorruptFileError)
  })
  it('plain png has no metadata', () => {
    const c = cats(load('plain.png'))
    expect(c).not.toContain('exif')
    expect(c).not.toContain('text')
  })
})

describe('inspect webp', () => {
  it('categorises chunks', () => {
    const c = cats(load('meta.webp'))
    for (const k of ['exif', 'xmp', 'image', 'structure']) expect(c).toContain(k)
  })
  it('truncated webp is corrupt', () => {
    expect(() => inspect(load('meta.webp').slice(0, 30))).toThrow(CorruptFileError)
  })
})

describe('errors', () => {
  it('garbage is unsupported', () => {
    expect(() => inspect(new Uint8Array([1, 2, 3]))).toThrow(UnsupportedFormatError)
  })
  it('error messages are Italian', () => {
    expect(new UnsupportedFormatError().message).toMatch(/non supportato/)
    expect(new CorruptFileError().message).toMatch(/corrotto/)
  })
  it('oversized segment length is corrupt', () => {
    const b = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0, 0])
    expect(() => inspect(b)).toThrow(CorruptFileError)
  })
})

describe('inspect edge cases (task 3)', () => {
  const cat = (a: Uint8Array, b: Uint8Array) => {
    const o = new Uint8Array(a.length + b.length)
    o.set(a, 0)
    o.set(b, a.length)
    return o
  }
  const ftyp = (brands: string[]) => {
    const body = ['heic', ...brands].map((s) => [...s].map((c) => c.charCodeAt(0))).flat()
    return new Uint8Array([0, 0, 0, 8 + 4 + body.length, 0x66, 0x74, 0x79, 0x70, ...body])
  }

  it('jpeg without EOI: scan runs to EOF, truncated flag, no throw', () => {
    const buf = load('gps.jpg')
    const cut = buf.slice(0, buf.length - 2) // drop EOI
    const r = inspect(cut)
    expect(r.truncated).toBe(true)
    expect(r.blocks.reduce((s, b) => s + b.length, 0)).toBe(cut.length)
    expect(r.blocks[r.blocks.length - 1]?.category).toBe('image')
    expect(inspect(buf).truncated).toBeUndefined()
  })
  it('jpeg scan cut mid-way is not fatal', () => {
    const buf = load('gps.jpg')
    const r = inspect(buf.slice(0, buf.length - 40))
    expect(r.truncated).toBe(true)
  })
  it('jpeg truncated segment header still throws', () => {
    expect(() => inspect(load('gps.jpg').slice(0, 30))).toThrow(CorruptFileError)
  })
  it('heic detection rejects avif/avis among compatible brands', () => {
    expect(detectFormat(ftyp(['mif1']))).toBe('heic')
    expect(detectFormat(ftyp(['mif1', 'avif']))).toBe(null)
    expect(detectFormat(ftyp(['mif1', 'avis']))).toBe(null)
  })
  it('png rendering chunks are structure', () => {
    const png = load('plain.png')
    const mk = (type: string) => {
      const out = new Uint8Array(12)
      out[3] = 0
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
      return out // bad CRC, non-fatal
    }
    for (const t of ['bKGD', 'cICP', 'cLLi', 'mDCv', 'sPLT', 'hIST']) {
      const iend = png.length - 12
      const b = cat(cat(png.slice(0, iend), mk(t)), png.slice(iend))
      expect(inspect(b).blocks.find((x) => x.kind === t)?.category).toBe('structure')
    }
  })
  it('png bad CRC is non-fatal', () => {
    const png = load('ai.png').slice()
    const bl = inspect(png).blocks
    const t = bl.find((b) => b.kind === 'tEXt')!
    png[t.offset + t.length - 1] ^= 0xff
    const r = inspect(png)
    expect(r.blocks.find((b) => b.offset === t.offset)?.crcOk).toBe(false)
  })
  it('trailer after EOI is an other block', () => {
    const b = cat(load('gps.jpg'), new Uint8Array([1, 2, 3, 4]))
    expect((() => { const bl = inspect(b).blocks; return bl[bl.length - 1] })()).toMatchObject({ kind: 'TRAILER', category: 'other', length: 4 })
  })
})
