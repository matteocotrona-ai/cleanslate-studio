import { describe, it, expect } from 'vitest'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect } from '../src/lib/image/inspect'
import type { Block } from '../src/lib/image/inspect'
import { UnsupportedFormatError } from '../src/lib/image/inspect'
import {
  strip,
  imageDataFingerprint,
  verifyClean,
  DEFAULT_STRIP_OPTIONS,
} from '../src/lib/image/strip'

const load = (n: string) => new Uint8Array(readFileSync(`tests/fixtures/${n}`))
const BAD = ['exif', 'xmp', 'iptc', 'c2pa', 'text', 'comment', 'other']
const none = { keepOrientation: false, keepICC: false }
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

function orientationOf(buf: Uint8Array, blk: Block): number | null {
  const t = blk.offset + 10
  const le = buf[t] === 0x49
  const r16 = (o: number) => (le ? buf[o] | (buf[o + 1] << 8) : (buf[o] << 8) | buf[o + 1])
  const r32 = (o: number) => (le ? u32le(buf, o) : ((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0)
  const ifd = t + r32(t + 4)
  const n = r16(ifd)
  for (let i = 0; i < n; i++) if (r16(ifd + 2 + i * 12) === 0x0112) return r16(ifd + 2 + i * 12 + 8)
  return null
}

describe('defaults', () => {
  it('DEFAULT_STRIP_OPTIONS', () => {
    expect(DEFAULT_STRIP_OPTIONS).toEqual({ keepOrientation: true, keepICC: false })
  })
})

describe.each(['gps.jpg', 'ai.png', 'meta.webp'])('strip %s', (name) => {
  const orig = load(name)
  const res = strip(orig, DEFAULT_STRIP_OPTIONS)
  const out = inspect(res.bytes)

  it('removes all metadata categories (except minimal orientation APP1)', () => {
    const left = out.blocks.filter((b) => BAD.includes(b.category))
    if (name === 'gps.jpg') {
      expect(left).toHaveLength(1)
      expect(left[0].category).toBe('exif')
      expect(left[0].length).toBeLessThanOrEqual(40)
      expect(orientationOf(res.bytes, left[0])).toBe(6)
    } else expect(left).toHaveLength(0)
    expect(out.blocks.some((b) => b.category === 'icc')).toBe(false)
  })
  it('image data fingerprint is identical', () => {
    expect(imageDataFingerprint(res.bytes)).toEqual(imageDataFingerprint(orig))
    expect(imageDataFingerprint(orig).length).toBeGreaterThan(0)
  })
  it('verifyClean ok on output, not on original', () => {
    expect(verifyClean(res.bytes, DEFAULT_STRIP_OPTIONS)).toEqual({ ok: true, residual: [] })
    const v = verifyClean(orig, DEFAULT_STRIP_OPTIONS)
    expect(v.ok).toBe(false)
    expect(v.residual.length).toBeGreaterThan(0)
  })
  it('removed + kept describe the original', () => {
    expect(res.removed.length).toBeGreaterThan(0)
    const total = [...res.removed, ...res.kept].reduce((s, b) => s + b.length, 0)
    expect(total).toBe(orig.length)
  })
  it('pixels identical via Pillow', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cs-'))
    try {
      const a = join(dir, 'a' + name.slice(name.lastIndexOf('.')))
      const b = join(dir, 'b' + name.slice(name.lastIndexOf('.')))
      writeFileSync(a, orig)
      writeFileSync(b, res.bytes)
      const o = execFileSync('python3', ['scripts/verify_pixels.py', a, b]).toString()
      expect(o).toContain('PIXELS IDENTICAL')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('jpeg specifics', () => {
  it('keepOrientation false → zero exif blocks', () => {
    const r = strip(load('gps.jpg'), none)
    expect(inspect(r.bytes).blocks.filter((b) => b.category === 'exif')).toHaveLength(0)
    expect(verifyClean(r.bytes, none).ok).toBe(true)
  })
  it('keepICC keeps icc block', () => {
    const r = strip(load('gps.jpg'), { keepOrientation: true, keepICC: true })
    expect(inspect(r.bytes).blocks.some((b) => b.category === 'icc')).toBe(true)
    expect(verifyClean(r.bytes, { keepOrientation: true, keepICC: true }).ok).toBe(true)
    expect(verifyClean(r.bytes, DEFAULT_STRIP_OPTIONS).ok).toBe(false)
  })
  it('orient6.jpg keeps orientation 6 in minimal APP1 right after SOI/JFIF', () => {
    const r = strip(load('orient6.jpg'), DEFAULT_STRIP_OPTIONS)
    const bl = inspect(r.bytes).blocks
    const ex = bl.filter((b) => b.category === 'exif')
    expect(ex).toHaveLength(1)
    expect(orientationOf(r.bytes, ex[0])).toBe(6)
    const idx = bl.indexOf(ex[0])
    expect(bl[idx - 1].kind === 'SOI' || bl[idx - 1].kind === 'APP0').toBe(true)
    expect(verifyClean(r.bytes, DEFAULT_STRIP_OPTIONS).ok).toBe(true)
  })
  it('orientation absent → nothing inserted', () => {
    const r = strip(strip(load('gps.jpg'), none).bytes, DEFAULT_STRIP_OPTIONS)
    expect(inspect(r.bytes).blocks.some((b) => b.category === 'exif')).toBe(false)
  })
  it('trailer after EOI is removed', () => {
    const g = load('gps.jpg')
    const withTrailer = new Uint8Array(g.length + 5)
    withTrailer.set(g)
    withTrailer.set([9, 9, 9, 9, 9], g.length)
    const r = strip(withTrailer, none)
    expect(inspect(r.bytes).blocks.some((b) => b.kind === 'TRAILER')).toBe(false)
    expect(r.removed.some((b) => b.kind === 'TRAILER')).toBe(true)
    expect(imageDataFingerprint(r.bytes)).toEqual(imageDataFingerprint(g))
  })
  it('RST markers and FF fill bytes inside the scan are preserved', () => {
    const g = load('gps.jpg')
    const sos = inspect(g).blocks.find((b) => b.kind === 'SOS')!
    const hdrLen = 2 + ((g[sos.offset + 2] << 8) | g[sos.offset + 3])
    const at = sos.offset + hdrLen + 1
    const extra = new Uint8Array([0xff, 0xd0, 0x12, 0xff, 0x00, 0xff, 0xff, 0xd1, 0x34])
    const mod = new Uint8Array(g.length + extra.length)
    mod.set(g.subarray(0, at))
    mod.set(extra, at)
    mod.set(g.subarray(at), at + extra.length)
    const before = imageDataFingerprint(mod)
    expect(before).toHaveLength(1)
    expect(before[0].length).toBe(sos.length + extra.length)
    expect(imageDataFingerprint(strip(mod, none).bytes)).toEqual(before)
  })
  it('truncated jpeg (no EOI) can be stripped', () => {
    const g = load('gps.jpg')
    const r = strip(g.slice(0, g.length - 2), none)
    expect(verifyClean(r.bytes, none).ok).toBe(true)
  })
})

describe('png specifics', () => {
  it('all CRCs valid after strip', () => {
    const r = strip(load('ai.png'), DEFAULT_STRIP_OPTIONS)
    const bl = inspect(r.bytes).blocks.filter((b) => b.crcOk !== undefined)
    expect(bl.length).toBeGreaterThan(2)
    expect(bl.every((b) => b.crcOk)).toBe(true)
  })
  it('keepICC keeps iCCP', () => {
    const r = strip(load('ai.png'), { keepOrientation: true, keepICC: true })
    expect(inspect(r.bytes).blocks.some((b) => b.kind === 'iCCP')).toBe(true)
  })
  it('plain.png is byte-identical', () => {
    const p = load('plain.png')
    const r = strip(p, DEFAULT_STRIP_OPTIONS)
    expect(Buffer.from(r.bytes).equals(Buffer.from(p))).toBe(true)
    expect(r.removed).toHaveLength(0)
  })
})

describe('webp specifics', () => {
  it('RIFF size and VP8X flags are fixed', () => {
    const r = strip(load('meta.webp'), DEFAULT_STRIP_OPTIONS).bytes
    expect(u32le(r, 4)).toBe(r.length - 8)
    const vp8x = inspect(r).blocks.find((b) => b.kind === 'VP8X')!
    expect(r[vp8x.offset + 8] & (0x08 | 0x04)).toBe(0)
    expect(r[vp8x.offset + 8] & 0x20).toBe(0)
    expect(load('meta.webp')[inspect(load('meta.webp')).blocks.find((b) => b.kind === 'VP8X')!.offset + 8] & 0x0c).toBe(0x0c)
  })
})

describe('errors', () => {
  it('heic throws UnsupportedFormatError', () => {
    const b = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(() => strip(b, DEFAULT_STRIP_OPTIONS)).toThrow(UnsupportedFormatError)
  })
})

describe('jpeg APP0 / unknown markers (fix round 1)', () => {
  const seg = (marker: number, payload: number[]) => {
    const len = payload.length + 2
    return [0xff, marker, len >> 8, len & 0xff, ...payload]
  }
  const asc = (s: string) => [...s].map((c) => c.charCodeAt(0))
  const SECRET = asc('SECRET-THUMB-DATA')
  const withSegs = (segs: number[][], at = 'afterSoi') => {
    const g = load('gps.jpg')
    const pos = at === 'afterSoi' ? 2 : 2
    const extra = segs.flat()
    const o = new Uint8Array(g.length + extra.length)
    o.set(g.subarray(0, pos)); o.set(extra, pos); o.set(g.subarray(pos), pos + extra.length)
    return o
  }
  const contains = (b: Uint8Array, s: number[]) => Buffer.from(b).includes(Buffer.from(s))
  const jfif = (xt: number, yt: number, extra: number[]) =>
    seg(0xe0, [...asc('JFIF\0'), 1, 2, 1, 0, 72, 0, 72, xt, yt, ...extra])

  it('JFXX APP0 is removed and flagged', () => {
    const o = withSegs([seg(0xe0, [...asc('JFXX\0'), 0x10, ...SECRET])])
    const r = strip(o, DEFAULT_STRIP_OPTIONS)
    expect(contains(r.bytes, SECRET)).toBe(false)
    expect(verifyClean(o, DEFAULT_STRIP_OPTIONS).ok).toBe(false)
    expect(verifyClean(r.bytes, DEFAULT_STRIP_OPTIONS).ok).toBe(true)
  })
  it('vendor APP0 is removed', () => {
    const o = withSegs([seg(0xe0, [...asc('VENDOR\0'), ...SECRET])])
    expect(contains(strip(o, none).bytes, SECRET)).toBe(false)
  })
  it.each([0xf0, 0xf5, 0xfd])('marker FF%s segment is removed', (m) => {
    const o = withSegs([seg(m, SECRET)])
    expect(verifyClean(o, none).ok).toBe(false)
    const r = strip(o, none)
    expect(contains(r.bytes, SECRET)).toBe(false)
    expect(verifyClean(r.bytes, none).ok).toBe(true)
  })
  it('JFIF thumbnail is replaced by an 18-byte thumbnail-free JFIF', () => {
    const o = withSegs([jfif(6, 1, [...SECRET, 0])])
    const info = inspect(o).blocks.find((b) => b.kind === 'APP0')!
    expect(info.category).toBe('other')
    expect(verifyClean(o, none).ok).toBe(false)
    const r = strip(o, none)
    expect(contains(r.bytes, SECRET)).toBe(false)
    const bl = inspect(r.bytes).blocks
    expect(bl[1]).toMatchObject({ kind: 'APP0', category: 'structure', length: 18 })
    expect([...r.bytes.subarray(bl[1].offset + 9, bl[1].offset + 18)]).toEqual([1, 2, 1, 0, 72, 0, 72, 0, 0])
    expect(r.removed.some((b) => b.kind === 'APP0')).toBe(true)
    expect(verifyClean(r.bytes, none).ok).toBe(true)
    expect(imageDataFingerprint(r.bytes)).toEqual(imageDataFingerprint(load('gps.jpg')))
  })
  it('JFIF thumbnail + orientation: APP1 comes right after rewritten JFIF', () => {
    const g = load('orient6.jpg')
    const o = new Uint8Array(g.length + 21)
    const j = jfif(1, 1, [1, 2, 3])
    expect(j.length).toBe(21)
    o.set(g.subarray(0, 2)); o.set(j, 2); o.set(g.subarray(2), 23)
    const r = strip(o, DEFAULT_STRIP_OPTIONS)
    const bl = inspect(r.bytes).blocks
    expect(bl.map((b) => b.kind).slice(0, 3)).toEqual(['SOI', 'APP0', 'APP1'])
    expect(verifyClean(r.bytes, DEFAULT_STRIP_OPTIONS).ok).toBe(true)
  })
  it('plain JFIF without thumbnail is kept verbatim', () => {
    const o = withSegs([jfif(0, 0, [])])
    const r = strip(o, none)
    expect(r.kept.some((b) => b.kind === 'APP0')).toBe(true)
    expect(contains(r.bytes, jfif(0, 0, []))).toBe(true)
  })
  it('JFIF with 0x0 thumb but oversized segment is rewritten to 18 bytes', () => {
    const o = withSegs([seg(0xe0, [...asc('JFIF\0'), 1, 2, 1, 0, 72, 0, 72, 0, 0, ...SECRET, ...new Array(67).fill(0x41)])])
    expect(inspect(o).blocks.find((b) => b.kind === 'APP0')?.category).toBe('other')
    expect(verifyClean(o, none).ok).toBe(false)
    const r = strip(o, none)
    expect(contains(r.bytes, SECRET)).toBe(false)
    const bl = inspect(r.bytes).blocks
    expect(bl[1]).toMatchObject({ kind: 'APP0', category: 'structure', length: 18 })
    expect(verifyClean(r.bytes, none).ok).toBe(true)
  })
  it('JFIF with segment length 10 is dropped without rewrite', () => {
    const o = withSegs([seg(0xe0, [...asc('JFIF\0'), 1, 2, 1, 0])])
    expect(inspect(o).blocks.find((b) => b.kind === 'APP0')?.category).toBe('other')
    const r = strip(o, DEFAULT_STRIP_OPTIONS)
    const app0 = (b: Uint8Array) => inspect(b).blocks.filter((x) => x.kind === 'APP0').length
    expect(app0(r.bytes)).toBe(app0(strip(load('gps.jpg'), DEFAULT_STRIP_OPTIONS).bytes))
    expect(r.removed.some((b) => b.kind === 'APP0')).toBe(true)
    expect(verifyClean(r.bytes, DEFAULT_STRIP_OPTIONS).ok).toBe(true)
  })
})
