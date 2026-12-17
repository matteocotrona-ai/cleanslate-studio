import exifr from 'exifr'
import { unzlibSync } from 'fflate'
import { inspect } from './inspect'
import type { Block, Format } from './inspect'
import { u16be, u32be, u32le, ascii } from './bytes'

export type MetaField = { key: string; label: string; value: string; sensitive: boolean }
export type MetaGroupId = 'location' | 'device' | 'time' | 'author' | 'software' | 'structure' | 'other'
export type MetaGroup = { id: MetaGroupId; title: string; fields: MetaField[] }
export type MetaReport = {
  groups: MetaGroup[]
  gps?: { lat: number; lon: number; alt?: number; time?: string }
  orientation?: number
  width?: number
  height?: number
  byteSize: number
  fieldCount: number
  warnings: string[]
}

const TITLES: Record<MetaGroupId, string> = {
  location: 'Posizione',
  device: 'Dispositivo e scatto',
  time: 'Date e ore',
  author: 'Autore e diritti',
  software: 'Software ed editing',
  structure: 'Struttura file',
  other: 'Altro',
}
const ORDER: MetaGroupId[] = ['location', 'device', 'time', 'author', 'software', 'structure', 'other']

export const ORIENTATION_IT: Record<number, string> = {
  1: 'Normale',
  2: 'Specchiata orizzontalmente',
  3: 'Ruotata 180°',
  4: 'Specchiata verticalmente',
  5: 'Specchiata e ruotata 90° in senso antiorario',
  6: 'Ruotata 90° in senso orario',
  7: 'Specchiata e ruotata 90° in senso orario',
  8: 'Ruotata 90° in senso antiorario',
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
export function aspectRatio(w: number, h: number): string {
  const g = gcd(w, h)
  const a = w / g
  const b = h / g
  if (a <= 50 && b <= 50) return `${a}:${b}`
  return (w / h).toFixed(2)
}

const dec = (b: Uint8Array) => new TextDecoder('utf-8').decode(b)
const latin1 = (b: Uint8Array) => ascii(b, 0, b.length)

// ---------- low-level readers over inspect blocks ----------

/** Position of the marker byte (after fill 0xFF bytes) for a JPEG segment block. */
function jpegSeg(b: Uint8Array, blk: Block): { data: number; end: number } {
  let p = blk.offset
  while (p < b.length && b[p] === 0xff) p++
  p++ // marker
  const len = u16be(b, p)
  return { data: p + 2, end: p + len }
}

function readDimensions(b: Uint8Array, format: Format, blocks: Block[]): { width?: number; height?: number } {
  try {
    if (format === 'jpeg') {
      const sof = blocks.find(x => /^SOF\d+$/.test(x.kind))
      if (!sof) return {}
      const { data } = jpegSeg(b, sof)
      return { height: u16be(b, data + 1), width: u16be(b, data + 3) }
    }
    if (format === 'png') {
      const ihdr = blocks.find(x => x.kind === 'IHDR')
      if (!ihdr) return {}
      return { width: u32be(b, ihdr.offset + 8), height: u32be(b, ihdr.offset + 12) }
    }
    if (format === 'webp') {
      const le24 = (o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)
      const vp8x = blocks.find(x => x.kind === 'VP8X')
      if (vp8x) return { width: 1 + le24(vp8x.offset + 12), height: 1 + le24(vp8x.offset + 15) }
      const vp8 = blocks.find(x => x.kind === 'VP8 ')
      if (vp8) {
        const d = vp8.offset + 8
        return { width: (b[d + 6] | (b[d + 7] << 8)) & 0x3fff, height: (b[d + 8] | (b[d + 9] << 8)) & 0x3fff }
      }
      const vp8l = blocks.find(x => x.kind === 'VP8L')
      if (vp8l) {
        const d = vp8l.offset + 8
        const bits = (b[d + 1] | (b[d + 2] << 8) | (b[d + 3] << 16) | (b[d + 4] << 24)) >>> 0
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
      }
    }
  } catch { /* ignore */ }
  return {}
}

export function readJpegComments(b: Uint8Array, blocks: Block[]): string[] {
  const out: string[] = []
  for (const blk of blocks) {
    if (blk.kind !== 'COM') continue
    try {
      const { data, end } = jpegSeg(b, blk)
      out.push(dec(b.subarray(data, end)).replace(/\0+$/, ''))
    } catch { /* ignore */ }
  }
  return out
}

export type PngText = { keyword: string; text: string }
export function readPngTexts(b: Uint8Array, blocks: Block[], warnings: string[] = []): PngText[] {
  const out: PngText[] = []
  for (const blk of blocks) {
    if (blk.category !== 'text' && blk.category !== 'xmp') continue
    if (blk.kind !== 'tEXt' && blk.kind !== 'zTXt' && blk.kind !== 'iTXt') continue
    try {
      const s = blk.offset + 8
      const e = s + u32be(b, blk.offset)
      let z = s
      while (z < e && b[z] !== 0) z++
      const keyword = latin1(b.subarray(s, z))
      if (blk.kind === 'tEXt') {
        out.push({ keyword, text: latin1(b.subarray(z + 1, e)) })
      } else if (blk.kind === 'zTXt') {
        out.push({ keyword, text: dec(unzlibSync(b.subarray(z + 2, e))) })
      } else {
        const compressed = b[z + 1] === 1
        let p = z + 3
        while (p < e && b[p] !== 0) p++ // language tag
        p++
        while (p < e && b[p] !== 0) p++ // translated keyword
        p++
        const body = b.subarray(p, e)
        out.push({ keyword, text: dec(compressed ? unzlibSync(body) : body) })
      }
    } catch {
      warnings.push(`Chunk di testo PNG non leggibile (${blk.kind})`)
    }
  }
  return out
}

/** Raw XMP packets (text) found in the file's xmp blocks. */
export function readXmpTexts(b: Uint8Array, blocks: Block[]): string[] {
  const out: string[] = []
  for (const blk of blocks) {
    if (blk.category !== 'xmp') continue
    try {
      out.push(dec(b.subarray(blk.offset, blk.offset + blk.length)))
    } catch { /* ignore */ }
  }
  return out
}

// ---------- helpers ----------

type Fields = Record<MetaGroupId, MetaField[]>

function fmtVal(v: unknown): string | null {
  if (v === undefined || v === null) return null
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString().replace('.000Z', 'Z')
  if (v instanceof Uint8Array || ArrayBuffer.isView(v)) return null
  if (Array.isArray(v)) return v.map(x => fmtVal(x) ?? '').filter(Boolean).join(', ') || null
  if (typeof v === 'object') return null
  const s = String(v).trim()
  return s ? s : null
}

function xmpTag(xmp: string, tag: string): string | null {
  const m = xmp.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))
  if (m) {
    const li = [...m[1].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/g)].map(x => x[1].trim()).filter(Boolean)
    const val = li.length ? li.join(', ') : m[1].replace(/<[^>]+>/g, '').trim()
    return val || null
  }
  const a = xmp.match(new RegExp(`${tag}="([^"]*)"`))
  return a && a[1].trim() ? a[1].trim() : null
}

// ---------- main ----------

export async function readMetadata(buf: Uint8Array): Promise<MetaReport> {
  const warnings: string[] = []
  const f: Fields = { location: [], device: [], time: [], author: [], software: [], structure: [], other: [] }
  const add = (g: MetaGroupId, key: string, label: string, v: unknown, sensitive = false) => {
    const s = typeof v === 'string' ? v.trim() : fmtVal(v)
    if (s) f[g].push({ key, label, value: s, sensitive })
  }

  let format: Format | undefined
  let blocks: Block[] = []
  try {
    const r = inspect(buf)
    format = r.format
    blocks = r.blocks
  } catch (e) {
    warnings.push(`Struttura non analizzabile: ${(e as Error).message}`)
  }

  const report: MetaReport = { groups: [], byteSize: buf.length, fieldCount: 0, warnings }

  // exifr
  let ex: Record<string, any> = {}
  let src: Uint8Array = buf
  if (format === 'webp') {
    // exifr can't read RIFF: hand it the EXIF chunk's TIFF payload ("II*\0" / "MM\0*"), which it parses
    // as a TIFF file. (Wrapping it in a JPEG APP1 overflowed the 16-bit segment length above 64 KB.)
    const blk = blocks.find(x => x.kind === 'EXIF')
    src = new Uint8Array(0)
    if (blk) {
      let payload = buf.subarray(blk.offset + 8, blk.offset + 8 + u32le(buf, blk.offset + 4))
      if (ascii(payload, 0, 6) === 'Exif\0\0') payload = payload.subarray(6)
      const tiff = ascii(payload, 0, 4)
      if (tiff === 'II*\0' || tiff === 'MM\0*') src = payload.slice()
      else warnings.push('Blocco EXIF del WebP non riconosciuto: non è stato possibile leggerlo.')
    }
  }
  if (src.length && (format === 'jpeg' || format === 'png' || format === 'webp' || format === 'heic')) {
    try {
      ex = (await exifr.parse(src, {
        tiff: true, exif: true, gps: true, xmp: false, iptc: true, icc: true, jfif: true, ihdr: true,
        mergeOutput: false, translateValues: true, reviveValues: true, sanitize: true,
      } as any)) ?? {}
    } catch (e) {
      warnings.push(`EXIF/IPTC non leggibili: ${(e as Error).message}`)
    }
  }
  if (blocks.some(x => x.category === 'exif') && !ex.ifd0 && !ex.exif && !ex.gps ) {
    warnings.push('Blocco EXIF presente ma non leggibile (corrotto?)')
  }
  const ifd0 = ex.ifd0 ?? {}
  const exif = ex.exif ?? {}
  const gps = ex.gps ?? {}

  // orientation (raw number)
  try {
    const o = await exifr.orientation(src)
    if (typeof o === 'number' && o >= 1 && o <= 8) report.orientation = o
  } catch { /* none */ }

  // GPS
  if (typeof gps.latitude === 'number' && typeof gps.longitude === 'number' && isFinite(gps.latitude) && isFinite(gps.longitude)) {
    const g: NonNullable<MetaReport['gps']> = { lat: gps.latitude, lon: gps.longitude }
    if (typeof gps.GPSAltitude === 'number') g.alt = gps.GPSAltitude
    if (gps.GPSDateStamp || gps.GPSTimeStamp) {
      const d = String(gps.GPSDateStamp ?? '').replace(/:/g, '-')
      const t = String(gps.GPSTimeStamp ?? '').split(':').map(x => x.padStart(2, '0')).join(':')
      g.time = `${d} ${t}`.trim()
    }
    report.gps = g
    add('location', 'gps.lat', 'Latitudine', g.lat.toFixed(6), true)
    add('location', 'gps.lon', 'Longitudine', g.lon.toFixed(6), true)
    if (g.alt !== undefined) add('location', 'gps.alt', 'Altitudine', `${g.alt} m`, true)
    if (g.time) add('time', 'gps.time', 'Data/ora GPS', g.time, true)
  }

  // device
  add('device', 'Make', 'Marca', ifd0.Make)
  add('device', 'Model', 'Modello', ifd0.Model)
  add('device', 'LensModel', 'Obiettivo', exif.LensModel)
  add('device', 'ISO', 'ISO', exif.ISO)
  add('device', 'FNumber', 'Apertura (f)', exif.FNumber)
  add('device', 'ExposureTime', 'Tempo di esposizione', exif.ExposureTime)
  add('device', 'FocalLength', 'Lunghezza focale', exif.FocalLength !== undefined ? `${exif.FocalLength} mm` : undefined)
  add('device', 'BodySerialNumber', 'Numero di serie corpo', exif.BodySerialNumber ?? ifd0.BodySerialNumber, true)
  add('device', 'SerialNumber', 'Numero di serie', exif.SerialNumber ?? ifd0.SerialNumber, true)
  add('device', 'LensSerialNumber', 'Numero di serie obiettivo', exif.LensSerialNumber, true)
  add('device', 'Firmware', 'Firmware', exif.FirmwareVersion ?? ifd0.FirmwareVersion)

  // time
  add('time', 'DateTimeOriginal', 'Data scatto', exif.DateTimeOriginal)
  add('time', 'CreateDate', 'Data creazione', exif.CreateDate ?? exif.DateTimeDigitized)
  add('time', 'ModifyDate', 'Data modifica', ifd0.ModifyDate ?? exif.ModifyDate)
  for (const k of ['OffsetTimeOriginal', 'OffsetTime']) add('time', k, 'Fuso orario', exif[k])
  const tIME = blocks.find(x => x.kind === 'tIME')
  if (tIME && tIME.length >= 19) {
    const p = (n: number) => String(n).padStart(2, '0')
    const o = tIME.offset + 8
    add('time', 'tIME', 'Ultima modifica (PNG tIME)', `${u16be(buf, o)}-${p(buf[o + 2])}-${p(buf[o + 3])} ${p(buf[o + 4])}:${p(buf[o + 5])}:${p(buf[o + 6])}`)
  }

  // author
  add('author', 'Artist', 'Artista', ifd0.Artist, true)
  add('author', 'Copyright', 'Copyright', ifd0.Copyright, true)
  add('author', 'ImageDescription', 'Descrizione immagine', ifd0.ImageDescription, true)
  if (typeof exif.UserComment === 'string') add('author', 'UserComment', 'Commento utente', exif.UserComment.replace(/\0/g, ''), true)
  const iptc = ex.iptc ?? {}
  add('author', 'iptc.Byline', 'IPTC By-line', iptc.Byline ?? iptc.Creator, true)
  add('author', 'iptc.Credit', 'IPTC Credit', iptc.Credit, true)
  add('author', 'iptc.Copyright', 'IPTC Copyright', iptc.CopyrightNotice ?? iptc.Copyright, true)
  add('author', 'iptc.Caption', 'IPTC Didascalia', iptc.Caption ?? iptc.CaptionAbstract, true)

  // XMP (raw)
  const xmps = blocks.length ? readXmpTexts(buf, blocks) : []
  for (const x of xmps) {
    add('author', 'xmp.creator', 'XMP dc:creator', xmpTag(x, 'dc:creator'), true)
    add('author', 'xmp.rights', 'XMP dc:rights', xmpTag(x, 'dc:rights'), true)
    add('software', 'xmp.CreatorTool', 'XMP CreatorTool', xmpTag(x, 'xmp:CreatorTool'))
    add('software', 'xmp.softwareAgent', 'XMP SoftwareAgent', xmpTag(x, 'stEvt:softwareAgent'))
    add('software', 'xmp.DigitalSourceType', 'Tipo sorgente digitale', xmpTag(x, 'Iptc4xmpExt:DigitalSourceType'))
  }

  // software
  add('software', 'Software', 'Software', ifd0.Software)

  // JPEG COM
  if (format === 'jpeg') {
    readJpegComments(buf, blocks).forEach((c, i) => add('author', `com.${i}`, 'Commento JPEG (COM)', c, true))
  }
  // PNG text
  if (format === 'png') {
    for (const t of readPngTexts(buf, blocks, warnings)) {
      if (t.keyword === 'XML:com.adobe.xmp') continue
      const isPrompt = /^(parameters|prompt|workflow|dream|sd-metadata|invokeai_metadata)/i.test(t.keyword)
      let text = t.text
      if (isPrompt && text.length > 300) text = text.slice(0, 300) + '…'
      if (/^(Author|Artist|Copyright|Creator)$/i.test(t.keyword)) add('author', `png.${t.keyword}`, `PNG ${t.keyword}`, text, true)
      else add('software', `png.${t.keyword}`, `PNG ${t.keyword}`, text, isPrompt)
    }
  }

  // structure
  if (format) add('structure', 'format', 'Formato', format.toUpperCase())
  const dims = format ? readDimensions(buf, format, blocks) : {}
  if (dims.width && dims.height) {
    report.width = dims.width
    report.height = dims.height
    add('structure', 'dimensions', 'Dimensioni', `${dims.width} × ${dims.height} px`)
    add('structure', 'aspect', 'Proporzioni', aspectRatio(dims.width, dims.height))
  }
  if (report.orientation) add('structure', 'Orientation', 'Orientamento', `${report.orientation} — ${ORIENTATION_IT[report.orientation]}`)
  const icc = ex.icc
  if (icc?.ProfileDescription) add('structure', 'icc', 'Profilo colore ICC', icc.ProfileDescription)
  const ihdr = ex.ihdr
  if (format === 'png' && ihdr) {
    add('structure', 'BitDepth', 'Profondità colore', ihdr.BitDepth !== undefined ? `${ihdr.BitDepth} bit` : undefined)
    add('structure', 'ColorType', 'Tipo di colore', ihdr.ColorType)
  }
  add('structure', 'byteSize', 'Dimensione file', formatBytes(buf.length))

  report.groups = ORDER.filter(id => f[id].length).map(id => ({ id, title: TITLES[id], fields: f[id] }))
  report.fieldCount = report.groups.reduce((n, g) => n + g.fields.length, 0)
  return report
}
