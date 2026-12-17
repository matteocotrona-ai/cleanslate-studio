import { u16be, u32be, u32le, ascii } from './bytes'

export type Format = 'jpeg' | 'png' | 'webp' | 'heic'
export type Category =
  | 'image' | 'structure' | 'exif' | 'xmp' | 'iptc' | 'icc' | 'c2pa' | 'text' | 'comment' | 'other'

export interface Block {
  kind: string
  label: string
  offset: number
  length: number
  category: Category
  /** PNG only: false when the stored CRC does not match (not fatal). */
  crcOk?: boolean
}

export class UnsupportedFormatError extends Error {
  constructor(message = 'Formato non supportato') {
    super(message)
    this.name = 'UnsupportedFormatError'
  }
}

export class CorruptFileError extends Error {
  constructor(message = 'File corrotto o troncato') {
    super(message)
    this.name = 'CorruptFileError'
  }
}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'])

export function detectFormat(b: Uint8Array): Format | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b.length >= 8 && u32be(b, 0) === 0x89504e47 && u32be(b, 4) === 0x0d0a1a0a) return 'png'
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp'
  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp' && HEIC_BRANDS.has(ascii(b, 8, 4))) {
    // AVIF files may list a HEIF brand among the compatible brands: not HEIC.
    const boxEnd = Math.min(b.length, Math.max(16, u32be(b, 0)))
    for (let o = 16; o + 4 <= boxEnd; o += 4) {
      const brand = ascii(b, o, 4)
      if (brand === 'avif' || brand === 'avis') return null
    }
    return 'heic'
  }
  return null
}

export interface InspectResult {
  format: Format
  blocks: Block[]
  /** JPEG only: the file has no EOI (scan runs to EOF). */
  truncated?: boolean
}

export function inspect(b: Uint8Array): InspectResult {
  const format = detectFormat(b)
  if (!format) throw new UnsupportedFormatError()
  switch (format) {
    case 'jpeg': {
      const { blocks, truncated } = inspectJpeg(b)
      return truncated ? { format, blocks, truncated: true } : { format, blocks }
    }
    case 'png': return { format, blocks: inspectPng(b) }
    case 'webp': return { format, blocks: inspectWebp(b) }
    default: return { format, blocks: [] }
  }
}

// ---------- JPEG ----------

const startsWith = (b: Uint8Array, o: number, s: string) => ascii(b, o, s.length) === s

function jpegApp(b: Uint8Array, marker: number, dataOff: number, segLen: number): { category: Category; label: string } {
  const n = marker - 0xe0
  const kind = `APP${n}`
  if (marker === 0xe0) {
    if (!startsWith(b, dataOff, 'JFIF\0')) return { category: 'other', label: startsWith(b, dataOff, 'JFXX\0') ? 'Miniatura JFXX (APP0)' : `${kind} sconosciuto` }
    // JFIF may embed an uncompressed RGB thumbnail (Xthumb/Ythumb at +12/+13)
    // Only the canonical 16-byte JFIF segment is structure; shorter or longer ones can't be trusted.
    if (segLen < 16) return { category: 'other', label: 'JFIF troncato (APP0)' }
    if (segLen > 16 || b[dataOff + 12] * b[dataOff + 13] > 0) return { category: 'other', label: 'JFIF con miniatura/dati extra (APP0)' }
    return { category: 'structure', label: 'JFIF (APP0)' }
  }
  if (marker === 0xe1) {
    if (startsWith(b, dataOff, 'Exif\0\0')) return { category: 'exif', label: 'EXIF (APP1)' }
    if (startsWith(b, dataOff, 'http://ns.adobe.com/xap/1.0/\0')) return { category: 'xmp', label: 'XMP (APP1)' }
    if (startsWith(b, dataOff, 'http://ns.adobe.com/xmp/extension/\0')) return { category: 'xmp', label: 'XMP esteso (APP1)' }
    return { category: 'other', label: `${kind} sconosciuto` }
  }
  if (marker === 0xe2 && startsWith(b, dataOff, 'ICC_PROFILE\0')) return { category: 'icc', label: 'Profilo colore ICC (APP2)' }
  if (marker === 0xed && startsWith(b, dataOff, 'Photoshop 3.0')) return { category: 'iptc', label: 'IPTC/Photoshop (APP13)' }
  if (marker === 0xeb && startsWith(b, dataOff, 'JP')) return { category: 'c2pa', label: 'C2PA/JUMBF (APP11)' }
  if (marker === 0xee && startsWith(b, dataOff, 'Adobe')) return { category: 'structure', label: 'Adobe (APP14)' }
  return { category: 'other', label: `${kind}` }
}

function inspectJpeg(b: Uint8Array): { blocks: Block[]; truncated: boolean } {
  const blocks: Block[] = []
  const len = b.length
  blocks.push({ kind: 'SOI', label: 'Inizio immagine (SOI)', offset: 0, length: 2, category: 'structure' })
  let pos = 2
  let sawEoi = false
  let sawSos = false
  while (pos < len) {
    if (b[pos] !== 0xff) {
      // Extraneous bytes between segments (some encoders/editors leave padding): skip to the next
      // marker and report them as a removable block instead of refusing the file.
      let next = pos
      while (next < len && b[next] !== 0xff) next++
      if (next >= len && !sawSos) throw new CorruptFileError()
      blocks.push({ kind: 'GARBAGE', label: 'Byte estranei tra segmenti', offset: pos, length: next - pos, category: 'other' })
      pos = next
      continue
    }
    const start = pos
    while (pos < len && b[pos] === 0xff) pos++ // fill bytes
    if (pos >= len) throw new CorruptFileError()
    const marker = b[pos++]
    if (marker === 0xd9) {
      blocks.push({ kind: 'EOI', label: 'Fine immagine (EOI)', offset: start, length: pos - start, category: 'structure' })
      sawEoi = true
      break
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      blocks.push({ kind: `M${marker.toString(16)}`, label: 'Marcatore', offset: start, length: pos - start, category: 'structure' })
      continue
    }
    if (pos + 2 > len) throw new CorruptFileError()
    const segLen = u16be(b, pos)
    if (segLen < 2 || pos + segLen > len) throw new CorruptFileError()
    const dataOff = pos + 2
    let end = pos + segLen
    if (marker === 0xda) {
      // SOS: header + entropy-coded data up to the next real marker
      let p = end
      for (;;) {
        if (p + 1 >= len) { p = len; break }
        if (b[p] === 0xff) {
          const m = b[p + 1]
          if (m === 0x00 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { p += m === 0xff ? 1 : 2; continue }
          break
        }
        p++
      }
      end = p
      sawSos = true
      blocks.push({ kind: 'SOS', label: 'Dati immagine (scan)', offset: start, length: end - start, category: 'image' })
      pos = end
      continue
    }
    let category: Category = 'other'
    let label = `Segmento 0x${marker.toString(16).toUpperCase()}`
    let kind = `M${marker.toString(16).toUpperCase()}`
    if (marker >= 0xe0 && marker <= 0xef) {
      const r = jpegApp(b, marker, dataOff, segLen)
      category = r.category
      label = r.label
      kind = `APP${marker - 0xe0}`
    } else if (marker === 0xfe) {
      category = 'comment'; label = 'Commento (COM)'; kind = 'COM'
    } else if (marker === 0xdb) { category = 'structure'; label = 'Tabelle quantizzazione (DQT)'; kind = 'DQT' }
    else if (marker === 0xc4) { category = 'structure'; label = 'Tabelle Huffman (DHT)'; kind = 'DHT' }
    else if (marker === 0xcc) { category = 'structure'; label = 'Condizionamento aritmetico (DAC)'; kind = 'DAC' }
    else if (marker === 0xdd) { category = 'structure'; label = 'Restart interval (DRI)'; kind = 'DRI' }
    else if (marker === 0xdc) { category = 'structure'; label = 'Numero di righe (DNL)'; kind = 'DNL' }
    else if (marker === 0xde) { category = 'structure'; label = 'Gerarchico (DHP)'; kind = 'DHP' }
    else if (marker === 0xdf) { category = 'structure'; label = 'Espansione (EXP)'; kind = 'EXP' }
    else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8) { category = 'structure'; label = 'Frame (SOF)'; kind = `SOF${marker - 0xc0}` }
    blocks.push({ kind, label, offset: start, length: end - start, category })
    pos = end
  }
  if (!sawEoi && !sawSos) throw new CorruptFileError()
  if (pos < len) blocks.push({ kind: 'TRAILER', label: 'Dati dopo la fine immagine', offset: pos, length: len - pos, category: 'other' })
  return { blocks, truncated: !sawEoi }
}

// ---------- PNG ----------

const PNG_STRUCT = new Set(['IHDR', 'PLTE', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'pHYs', 'acTL', 'fcTL',
  'bKGD', 'cICP', 'cLLi', 'mDCv', 'sPLT', 'hIST'])

let crcTable: Uint32Array | null = null
function crc32(b: Uint8Array, start: number, end: number): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (let i = start; i < end; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngCategory(b: Uint8Array, type: string, dataOff: number): { category: Category; label: string } {
  if (PNG_STRUCT.has(type)) return { category: 'structure', label: `Struttura (${type})` }
  if (type === 'IDAT' || type === 'fdAT') return { category: 'image', label: `Dati immagine (${type})` }
  // Uppercase first letter = critical chunk: a decoder must understand it (e.g. Apple CgBI changes
  // how IDAT is coded). Dropping or ignoring it would silently change the image.
  if (type.charCodeAt(0) >= 0x41 && type.charCodeAt(0) <= 0x5a) {
    throw new UnsupportedFormatError(`PNG con chunk critico sconosciuto (${type}): non supportato`)
  }
  if (type === 'iTXt' && startsWith(b, dataOff, 'XML:com.adobe.xmp\0')) return { category: 'xmp', label: 'XMP (iTXt)' }
  if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
    let k = ''
    for (let i = dataOff; i < b.length && b[i] !== 0 && i < dataOff + 80; i++) k += String.fromCharCode(b[i])
    return { category: 'text', label: k ? `Testo: ${k} (${type})` : `Testo (${type})` }
  }
  if (type === 'eXIf') return { category: 'exif', label: 'EXIF (eXIf)' }
  if (type === 'iCCP') return { category: 'icc', label: 'Profilo colore ICC (iCCP)' }
  if (type === 'caBX') return { category: 'c2pa', label: 'C2PA (caBX)' }
  if (type === 'tIME') return { category: 'other', label: 'Data modifica (tIME)' }
  return { category: 'other', label: `Chunk ${type}` }
}

function inspectPng(b: Uint8Array): Block[] {
  const blocks: Block[] = [
    { kind: 'SIGNATURE', label: 'Firma PNG', offset: 0, length: 8, category: 'structure' },
  ]
  let pos = 8
  let sawIend = false
  while (pos < b.length) {
    if (pos + 12 > b.length) throw new CorruptFileError()
    const dlen = u32be(b, pos)
    const total = dlen + 12
    if (pos + total > b.length) throw new CorruptFileError()
    const type = ascii(b, pos + 4, 4)
    if (!/^[A-Za-z]{4}$/.test(type)) throw new CorruptFileError()
    const crcOk = crc32(b, pos + 4, pos + 8 + dlen) === u32be(b, pos + 8 + dlen)
    const { category, label } = pngCategory(b, type, pos + 8)
    blocks.push({ kind: type, label, offset: pos, length: total, category, crcOk })
    pos += total
    if (type === 'IEND') { sawIend = true; break }
  }
  if (!sawIend) throw new CorruptFileError()
  if (pos < b.length) blocks.push({ kind: 'TRAILER', label: 'Dati dopo IEND', offset: pos, length: b.length - pos, category: 'other' })
  return blocks
}

// ---------- WebP ----------

function webpCategory(type: string): { category: Category; label: string } {
  switch (type) {
    case 'VP8X': return { category: 'structure', label: 'Intestazione estesa (VP8X)' }
    case 'VP8 ': case 'VP8L': case 'ALPH': case 'ANIM': case 'ANMF':
      return { category: 'image', label: `Dati immagine (${type.trim()})` }
    case 'EXIF': return { category: 'exif', label: 'EXIF' }
    case 'XMP ': return { category: 'xmp', label: 'XMP' }
    case 'ICCP': return { category: 'icc', label: 'Profilo colore ICC (ICCP)' }
    case 'C2PA': return { category: 'c2pa', label: 'C2PA' }
    default: return { category: 'other', label: `Chunk ${type.trim()}` }
  }
}

function inspectWebp(b: Uint8Array): Block[] {
  if (b.length < 12) throw new CorruptFileError()
  const riffEnd = u32le(b, 4) + 8
  if (riffEnd < 12 || riffEnd > b.length) throw new CorruptFileError()
  const blocks: Block[] = [
    { kind: 'RIFF', label: 'Intestazione RIFF/WEBP', offset: 0, length: 12, category: 'structure' },
  ]
  let pos = 12
  while (pos < riffEnd) {
    if (pos + 8 > riffEnd) throw new CorruptFileError()
    const type = ascii(b, pos, 4)
    const size = u32le(b, pos + 4)
    const total = 8 + size + (size & 1)
    if (pos + 8 + size > riffEnd) throw new CorruptFileError()
    const length = Math.min(total, riffEnd - pos) // tolerate missing final pad byte
    blocks.push({ kind: type, label: webpCategory(type).label, offset: pos, length, category: webpCategory(type).category })
    pos += length
  }
  if (riffEnd < b.length) blocks.push({ kind: 'TRAILER', label: 'Dati dopo RIFF', offset: riffEnd, length: b.length - riffEnd, category: 'other' })
  return blocks
}
