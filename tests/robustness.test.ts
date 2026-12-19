import { describe, it, expect } from 'vitest'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { inspect, UnsupportedFormatError } from '../src/lib/image/inspect'
import { strip, verifyClean, DEFAULT_STRIP_OPTIONS } from '../src/lib/image/strip'
import { readMetadata } from '../src/lib/image/metadata'

const load = (n: string) => new Uint8Array(readFileSync(`tests/fixtures/${n}`))
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

function pillowSame(a: Uint8Array, b: Uint8Array): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'cs-px-'))
  try {
    const pa = path.join(dir, 'a.jpg'), pb = path.join(dir, 'b.jpg')
    writeFileSync(pa, a)
    writeFileSync(pb, b)
    const r = spawnSync('python3', ['-I', 'scripts/verify_pixels.py', pa, pb], { encoding: 'utf8' })
    return (r.stdout || r.stderr).trim()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('JPEG with extraneous bytes between segments', () => {
  const orig = load('gps.jpg')
  const dqt = inspect(orig).blocks.find(b => b.kind === 'DQT')!
  const bad = concat(orig.subarray(0, dqt.offset), new Uint8Array([0, 0]), orig.subarray(dqt.offset))

  it('inspect accepts it and reports the bytes as a removable block', () => {
    const r = inspect(bad)
    const g = r.blocks.find(b => b.kind === 'GARBAGE')!
    expect(g).toMatchObject({ offset: dqt.offset, length: 2, category: 'other' })
    expect(r.blocks.some(b => b.kind === 'SOS')).toBe(true)
  })
  it('strip removes them, output verifies clean and Pillow decodes identical pixels', () => {
    const out = strip(bad, DEFAULT_STRIP_OPTIONS)
    expect(out.removed.some(b => b.kind === 'GARBAGE')).toBe(true)
    expect(verifyClean(out.bytes, DEFAULT_STRIP_OPTIONS).ok).toBe(true)
    expect(inspect(out.bytes).blocks.some(b => b.kind === 'GARBAGE')).toBe(false)
    expect(pillowSame(orig, out.bytes)).toBe('PIXELS IDENTICAL')
  })
  it('a file that is only garbage after SOI is still refused', () => {
    expect(() => inspect(new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0, 3, 0, 1, 2, 3]))).toThrow()
  })
})

describe('WebP with EXIF larger than 64 KB', () => {
  // Big-endian TIFF: IFD0 (Make, Orientation 6, GPS pointer, 70 KB padding tag 0xEA1C) with the
  // GPS IFD placed after the padding, i.e. beyond 64 KB from the start of the EXIF data.
  function bigTiff(): Uint8Array {
    const PAD = 70_000
    const make = 62, pad = 70, gpsIfd = pad + PAD, lat = gpsIfd + 54, lon = lat + 24, end = lon + 24
    const t = new Uint8Array(end)
    const dv = new DataView(t.buffer)
    t.set([0x4d, 0x4d, 0, 42, 0, 0, 0, 8])
    let p = 8
    const entry = (tag: number, type: number, count: number, value: number, short = false) => {
      dv.setUint16(p, tag); dv.setUint16(p + 2, type); dv.setUint32(p + 4, count)
      if (short) dv.setUint16(p + 8, value)
      else dv.setUint32(p + 8, value)
      p += 12
    }
    dv.setUint16(p, 4); p += 2
    entry(0x010f, 2, 8, make)
    entry(0x0112, 3, 1, 6, true)
    entry(0x8825, 4, 1, gpsIfd)
    entry(0xea1c, 7, PAD, pad)
    dv.setUint32(p, 0)
    t.set(new TextEncoder().encode('TestCam\0'), make)
    p = gpsIfd
    dv.setUint16(p, 4); p += 2
    entry(1, 2, 2, 0); t.set([0x4e, 0], p - 4)
    entry(2, 5, 3, lat)
    entry(3, 2, 2, 0); t.set([0x45, 0], p - 4)
    entry(4, 5, 3, lon)
    dv.setUint32(p, 0)
    const rat = (o: number, v: [number, number][]) => v.forEach(([n, d], i) => { dv.setUint32(o + i * 8, n); dv.setUint32(o + i * 8 + 4, d) })
    rat(lat, [[45, 1], [27, 1], [5112, 100]])
    rat(lon, [[9, 1], [11, 1], [24, 1]])
    return t
  }
  const exifPayload = bigTiff()
  const webp = load('meta.webp')
  const blocks = inspect(webp).blocks
  const chunk = (type: string, data: Uint8Array) => {
    const h = new Uint8Array(8)
    h.set([...type].map(c => c.charCodeAt(0)), 0)
    new DataView(h.buffer).setUint32(4, data.length, true)
    return concat(h, data, new Uint8Array(data.length & 1))
  }
  const keep = blocks.filter(b => b.kind !== 'RIFF' && b.kind !== 'EXIF').map(b => webp.subarray(b.offset, b.offset + b.length))
  const body = concat(new TextEncoder().encode('WEBP'), ...keep, chunk('EXIF', exifPayload))
  const head = new Uint8Array(8)
  head.set([0x52, 0x49, 0x46, 0x46], 0)
  new DataView(head.buffer).setUint32(4, body.length, true)
  const big = concat(head, body)

  it('the EXIF chunk really is larger than 64 KB, GPS IFD beyond 64 KB', () => {
    expect(inspect(big).blocks.find(b => b.kind === 'EXIF')!.length).toBeGreaterThan(65_536)
    expect(new DataView(exifPayload.buffer).getUint32(8 + 2 + 2 * 12 + 8)).toBeGreaterThan(65_536)
  })
  it('the "Prima" report still shows GPS and orientation', async () => {
    const r = await readMetadata(big)
    expect(r.gps?.lat).toBeCloseTo(45.4642, 3)
    expect(r.gps?.lon).toBeCloseTo(9.19, 3)
    expect(r.orientation).toBe(6)
    expect(r.groups.find(g => g.id === 'device')!.fields.map(f => f.value)).toContain('TestCam')
    expect(r.warnings).toEqual([])
  })
  it('an "Exif\\0\\0"-prefixed payload is read too', async () => {
    const r = await readMetadata(load('meta.webp'))
    expect(r.groups.find(g => g.id === 'device')!.fields.map(f => f.value)).toContain('TestCam')
  })
})

describe('PNG with an unknown critical chunk', () => {
  const png = load('plain.png')
  const crcChunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length)
    const dv = new DataView(out.buffer)
    dv.setUint32(0, data.length)
    out.set([...type].map(c => c.charCodeAt(0)), 4)
    out.set(data, 8)
    dv.setUint32(8 + data.length, 0) // CRC is not checked for fatality
    return out
  }
  // Apple's CgBI goes before IHDR.
  const cgbi = concat(png.subarray(0, 8), crcChunk('CgBI', new Uint8Array([0x50, 0, 0x20, 2])), png.subarray(8))

  it('inspect refuses it with a specific Italian message', () => {
    expect(() => inspect(cgbi)).toThrow(UnsupportedFormatError)
    expect(() => inspect(cgbi)).toThrow('PNG con chunk critico sconosciuto (CgBI): non supportato')
  })
  it('strip refuses it too (no silent "Pixel identici")', () => {
    expect(() => strip(cgbi, DEFAULT_STRIP_OPTIONS)).toThrow(/CgBI/)
  })
  it('unknown ancillary chunks are still removed as before', () => {
    const anc = concat(png.subarray(0, 33), crcChunk('prVt', new Uint8Array([1, 2, 3])), png.subarray(33))
    const out = strip(anc, DEFAULT_STRIP_OPTIONS)
    expect(out.removed.map(b => b.kind)).toContain('prVt')
  })
})
