import { detectFormat, inspect } from './inspect'
import type { Block, Category, Format } from './inspect'
import { readMetadata } from './metadata'
import type { MetaReport } from './metadata'
import { detectAiSignals } from './aiSignals'
import type { AiSignal } from './aiSignals'
import { imageDataFingerprint, strip, verifyClean } from './strip'
import type { StripOptions } from './strip'

/** Files above this size are refused before reading them. */
export const MAX_INPUT_BYTES = 80 * 1024 * 1024
/** Above this pixel count the canvas pipeline downscales (see safeCanvasSize). */
export const LARGE_PIXELS = 40_000_000

export const UNSUPPORTED_MESSAGE = 'Formato non supportato: usa JPEG, PNG, WebP o HEIC'
export const TOO_LARGE_MESSAGE = 'File troppo grande: il limite è 80 MB per foto.'

export const MIME_BY_FORMAT: Record<Format, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
}

export type ImageAnalysis = {
  format: Format
  blocks: Block[]
  truncated: boolean
  meta: MetaReport
  signals: AiSignal[]
}

export async function analyzeImage(bytes: Uint8Array): Promise<ImageAnalysis> {
  const format = detectFormat(bytes)
  if (!format) throw new Error(UNSUPPORTED_MESSAGE)
  const r = inspect(bytes)
  const meta = await readMetadata(bytes)
  const signals = detectAiSignals(bytes, r.blocks, meta)
  return { format, blocks: r.blocks, truncated: !!r.truncated, meta, signals }
}

export type CleanOutput = {
  bytes: Uint8Array
  format: Format
  removed: Block[]
  blocksAfter: Block[]
  verify: { ok: boolean; residual: Block[] }
  metaAfter: MetaReport
  /** AI/provenance signals still detectable in the output (should be empty). */
  signalsAfter: AiSignal[]
  /** null when pixels were re-encoded on purpose. */
  pixelsIdentical: boolean | null
}

const sameChunks = (a: Uint8Array[], b: Uint8Array[]) =>
  a.length === b.length &&
  a.every((x, i) => x.length === b[i].length && x.every((v, j) => v === b[i][j]))

/** Lossless path ("Pixel intatti"): drop metadata blocks, keep image data bit for bit. */
export async function cleanLossless(bytes: Uint8Array, opts: StripOptions): Promise<CleanOutput> {
  const res = strip(bytes, opts)
  const verify = verifyClean(res.bytes, opts)
  const metaAfter = await readMetadata(res.bytes)
  const blocksAfter = inspect(res.bytes).blocks
  const pixelsIdentical = sameChunks(imageDataFingerprint(bytes), imageDataFingerprint(res.bytes))
  const signalsAfter = detectAiSignals(res.bytes, blocksAfter, metaAfter)
  return {
    signalsAfter,
    bytes: res.bytes,
    format: inspect(res.bytes).format,
    removed: res.removed,
    blocksAfter,
    verify,
    metaAfter,
    pixelsIdentical,
  }
}

/**
 * Canvas path: the encoder may still add blocks of its own (JFIF, ICC...), so the encoded
 * output is stripped and verified like any other file.
 */
export async function finishEncoded(encoded: Uint8Array, opts: StripOptions): Promise<CleanOutput> {
  const out = await cleanLossless(encoded, { ...opts, keepOrientation: false })
  return { ...out, pixelsIdentical: null }
}

/** Count of blocks per category, e.g. to show "EXIF 0 · XMP 0" after cleaning. */
export function countByCategory(blocks: Block[]): Record<Category, number> {
  const c = { image: 0, structure: 0, exif: 0, xmp: 0, iptc: 0, icc: 0, c2pa: 0, text: 0, comment: 0, other: 0 }
  for (const b of blocks) c[b.category]++
  return c
}

/** Metadata fields that describe the person, device, place or software (file structure excluded). */
export function privateFieldCount(meta: MetaReport): number {
  return meta.groups.filter((g) => g.id !== 'structure').reduce((n, g) => n + g.fields.length, 0)
}

/** Whether a field from the "before" report is gone in the "after" report. */
export function fieldGone(key: string, value: string, after: MetaReport | undefined): boolean {
  if (!after) return false
  return !after.groups.some((g) => g.fields.some((f) => f.key === key && f.value === value))
}

export const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/** "IMG_1234.JPG" + image/jpeg → "IMG_1234-clean.JPG"; "foto.heic" + image/jpeg → "foto-clean.jpg". */
export function cleanFileName(original: string, mime: string): string {
  const dot = original.lastIndexOf('.')
  const base = (dot > 0 ? original.slice(0, dot) : original).trim() || 'foto'
  const origExt = dot > 0 ? original.slice(dot + 1) : ''
  const ext = EXT_BY_MIME[mime] ?? 'jpg'
  const compatible =
    origExt.toLowerCase() === ext || (ext === 'jpg' && origExt.toLowerCase() === 'jpeg')
  return `${base}-clean.${compatible ? origExt : ext}`
}

/** "Nome file neutro": foto-pulita-<n>.<ext>, n = 1-based position in the queue (no date or camera name). */
export function neutralFileName(index: number, mime: string): string {
  return `foto-pulita-${Math.max(1, Math.floor(index))}.${EXT_BY_MIME[mime] ?? 'jpg'}`
}

/** Name for a cleaned file: neutral when the setting is on, otherwise the original base name + "-clean". */
export function outputFileName(original: string, mime: string, opts: { neutral: boolean; index: number }): string {
  return opts.neutral ? neutralFileName(opts.index, mime) : cleanFileName(original, mime)
}

/** Animated WebP (ANIM/ANMF) or APNG (acTL): the canvas path keeps only the first frame. */
export function isAnimated(blocks: Block[]): boolean {
  return blocks.some((b) => b.kind === 'ANIM' || b.kind === 'ANMF' || b.kind === 'acTL')
}

export const ANIMATION_NOTE =
  'Animazione: in modalità anti-riconoscimento viene salvato solo il primo fotogramma.'

/**
 * Text of the "verified" badge, or null when the output cannot be called clean: the block check must
 * pass and no GPS, AI/provenance signal or personal field may be readable in the output. When an ICC
 * profile or the orientation-only APP1 is kept on purpose, the badge says "personali".
 */
export function verifyBadge(r: Pick<CleanOutput, 'verify' | 'metaAfter' | 'signalsAfter' | 'blocksAfter'>): string | null {
  if (!r.verify.ok || r.metaAfter.gps || r.signalsAfter.length > 0 || privateFieldCount(r.metaAfter) > 0) return null
  const keptSomething = r.blocksAfter.some((b) => b.category === 'icc' || b.category === 'exif')
  return keptSomething ? 'Verificato: 0 metadati personali' : 'Verificato: 0 metadati'
}

function dms(value: number, pos: string, neg: string): string {
  const hemi = value >= 0 ? pos : neg
  const abs = Math.abs(value)
  let d = Math.floor(abs)
  let m = Math.floor((abs - d) * 60)
  let s = Math.round(((abs - d) * 60 - m) * 60 * 10) / 10
  if (s >= 60) { s = 0; m += 1 }
  if (m >= 60) { m = 0; d += 1 }
  return `${d}°${String(m).padStart(2, '0')}′${s.toFixed(1).padStart(4, '0')}″ ${hemi}`
}

export function formatGps(lat: number, lon: number): { decimal: string; dms: string } {
  return {
    decimal: `${lat.toFixed(6)}, ${lon.toFixed(6)}`,
    dms: `${dms(lat, 'N', 'S')}, ${dms(lon, 'E', 'O')}`,
  }
}

export function osmUrl(lat: number, lon: number): string {
  const la = lat.toFixed(6)
  const lo = lon.toFixed(6)
  return `https://www.openstreetmap.org/?mlat=${la}&mlon=${lo}#map=16/${la}/${lo}`
}
