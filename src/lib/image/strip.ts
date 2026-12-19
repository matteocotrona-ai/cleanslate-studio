import { inspect, UnsupportedFormatError } from './inspect'
import type { Block, Category } from './inspect'
import { u16be, u32be, u32le, ascii } from './bytes'

export type StripOptions = { keepOrientation: boolean; keepICC: boolean }
export const DEFAULT_STRIP_OPTIONS: StripOptions = { keepOrientation: true, keepICC: false }

export interface StripResult {
  bytes: Uint8Array
  removed: Block[]
  kept: Block[]
}

const REMOVABLE: ReadonlySet<Category> = new Set(['exif', 'xmp', 'iptc', 'c2pa', 'text', 'comment', 'other'])

const isRemovable = (b: Block, opts: StripOptions) =>
  REMOVABLE.has(b.category) || (b.category === 'icc' && !opts.keepICC)

// ---------- EXIF orientation (JPEG) ----------

/** Reads IFD0 tag 0x0112 from a JPEG APP1 Exif block; null if absent/unreadable. */
function readOrientation(buf: Uint8Array, blk: Block): number | null {
  const t = blk.offset + 10 // marker(2) + length(2) + "Exif\0\0"(6)
  const end = blk.offset + blk.length
  if (t + 8 > end) return null
  const le = buf[t] === 0x49 && buf[t + 1] === 0x49
  const be = buf[t] === 0x4d && buf[t + 1] === 0x4d
  if (!le && !be) return null
  const r16 = (o: number) => (le ? buf[o] | (buf[o + 1] << 8) : u16be(buf, o))
  const r32 = (o: number) => (le ? u32le(buf, o) : u32be(buf, o))
  const ifd = t + r32(t + 4)
  if (ifd + 2 > end) return null
  const n = r16(ifd)
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12
    if (e + 12 > end) return null
    if (r16(e) === 0x0112) return r16(e + 8)
  }
  return null
}

/** Minimal APP1: "Exif\0\0" + big-endian TIFF with IFD0 holding only Orientation. 36 bytes. */
function buildOrientationApp1(o: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xe1, 0x00, 0x22,
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // "Exif\0\0"
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // "MM", 42, IFD0 offset 8
    0x00, 0x01, // 1 entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, (o >> 8) & 0xff, o & 0xff, 0x00, 0x00, // 0x0112 SHORT x1
    0x00, 0x00, 0x00, 0x00, // next IFD = 0
  ])
}

/** Recognises the minimal orientation APP1 produced above (or an equivalent one). */
function isMinimalOrientation(buf: Uint8Array, blk: Block): boolean {
  if (blk.kind !== 'APP1' || blk.category !== 'exif' || blk.length > 40) return false
  const t = blk.offset + 10
  const end = blk.offset + blk.length
  if (t + 10 > end) return false
  const le = buf[t] === 0x49
  const r16 = (o: number) => (le ? buf[o] | (buf[o + 1] << 8) : u16be(buf, o))
  const r32 = (o: number) => (le ? u32le(buf, o) : u32be(buf, o))
  const ifd = t + r32(t + 4)
  if (ifd + 2 > end || r16(ifd) !== 1) return false
  return ifd + 14 <= end && r16(ifd + 2) === 0x0112
}

/** 18-byte JFIF APP0: same version/units/density, Xthumb = Ythumb = 0. */
function rewriteJfif(buf: Uint8Array, b: Block): Uint8Array {
  const d = b.offset + 4
  return new Uint8Array([
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00,
    buf[d + 5], buf[d + 6], buf[d + 7], buf[d + 8], buf[d + 9], buf[d + 10], buf[d + 11], 0, 0,
  ])
}

// ---------- strip ----------

export function strip(buf: Uint8Array, opts: StripOptions): StripResult {
  const info = inspect(buf)
  if (info.format === 'heic') throw new UnsupportedFormatError('HEIC non supportato dal modo Pixel intatti')

  const removed: Block[] = []
  const kept: Block[] = []
  for (const b of info.blocks) (isRemovable(b, opts) ? removed : kept).push(b)

  const parts: Uint8Array[] = []
  const slice = (b: Block) => buf.subarray(b.offset, b.offset + b.length)

  if (info.format === 'jpeg') {
    let orientation: number | null = null
    if (opts.keepOrientation) {
      const ex = info.blocks.find((b) => b.kind === 'APP1' && b.category === 'exif')
      if (ex) orientation = readOrientation(buf, ex)
    }
    const isJfif = (x?: Block) => !!x && x.kind === 'APP0' && ascii(buf, x.offset + 4, 5) === 'JFIF\0' && u16be(buf, x.offset + 2) >= 16
    let inserted = orientation === null || orientation === 1
    const maybeInsert = () => {
      if (!inserted) { parts.push(buildOrientationApp1(orientation as number)); inserted = true }
    }
    for (const b of info.blocks) {
      if (isRemovable(b, opts)) {
        // JFIF APP0 carrying a thumbnail: replace with a thumbnail-free 18-byte JFIF header
        if (isJfif(b)) {
          parts.push(rewriteJfif(buf, b))
          maybeInsert()
        }
        continue
      }
      parts.push(slice(b))
      if (b.kind === 'SOI' && !isJfif(info.blocks[1])) maybeInsert()
      if (isJfif(b)) maybeInsert()
    }
  } else {
    for (const b of kept) parts.push(slice(b))
  }

  const total = parts.reduce((s, p) => s + p.length, 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }

  if (info.format === 'webp') {
    // WebP has no orientation tag preserved in this mode: keepOrientation is a no-op.
    out[4] = (total - 8) & 0xff
    out[5] = ((total - 8) >>> 8) & 0xff
    out[6] = ((total - 8) >>> 16) & 0xff
    out[7] = ((total - 8) >>> 24) & 0xff
    const vp8x = inspect(out).blocks.find((b) => b.kind === 'VP8X')
    if (vp8x) {
      const hasIcc = kept.some((b) => b.kind === 'ICCP')
      out[vp8x.offset + 8] &= ~(0x08 | 0x04 | (hasIcc ? 0 : 0x20)) & 0xff
    }
  }

  return { bytes: out, removed, kept }
}

/** Bytes of every 'image' block, in order. */
export function imageDataFingerprint(buf: Uint8Array): Uint8Array[] {
  return inspect(buf)
    .blocks.filter((b) => b.category === 'image')
    .map((b) => buf.slice(b.offset, b.offset + b.length))
}

/** Re-inspects `buf` and lists blocks that should not survive stripping with `opts`. */
export function verifyClean(buf: Uint8Array, opts: StripOptions): { ok: boolean; residual: Block[] } {
  const residual = inspect(buf).blocks.filter(
    (b) => isRemovable(b, opts) && !(opts.keepOrientation && isMinimalOrientation(buf, b)),
  )
  return { ok: residual.length === 0, residual }
}

