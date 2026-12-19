import { HIDDEN_CHARS } from './patterns'
import { analyze } from './analyze'

export type CleanOptions = {
  removeInvisible: boolean
  normalizeSpaces: boolean
  normalizePunctuation: boolean
  dashes: 'keep' | 'comma' | 'parentheses' | 'period'
  removeEmoji: boolean
  flattenMarkdown: boolean
  lang?: 'it' | 'en'
}

export const DEFAULT_CLEAN_OPTIONS: CleanOptions = {
  removeInvisible: true,
  normalizeSpaces: true,
  normalizePunctuation: true,
  dashes: 'comma',
  removeEmoji: false,
  flattenMarkdown: false,
}

const ID_BY_CODE = new Map<number, string>()
for (const h of HIDDEN_CHARS) {
  if (h.id === 'ctrl' || h.id === 'vs') continue
  for (let c = h.code; c <= (h.rangeEnd ?? h.code); c++) ID_BY_CODE.set(c, h.id)
}
const SPACE_IDS = new Set(['nbsp', 'nnbsp', 'figsp'])
const isPict = (cp: number) => /\p{Extended_Pictographic}/u.test(String.fromCodePoint(cp))

const EMOJI_UNIT = '(?:\\p{Extended_Pictographic}|\\p{Regional_Indicator}{2})(?:\\uFE0F|\\p{Emoji_Modifier}|\\u20E3)*'
const EMOJI_RE = new RegExp(`${EMOJI_UNIT}(?:\\u200D${EMOJI_UNIT})*|[\\uFE00-\\uFE0F\\u20E3]`, 'gu')
const KEEP_SYMBOLS = new Set(['©', '®', '™', '‼', '⁉', '↔', '↕', '↖', '↗', '↘', '↙', '▪', '▫'])

function bump(r: Record<string, number>, id: string) {
  r[id] = (r[id] ?? 0) + 1
}

function stripChars(text: string, o: CleanOptions, removed: Record<string, number>): string {
  let out = ''
  const cps = Array.from(text)
  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i]
    const cp = ch.codePointAt(0)!
    const id = ID_BY_CODE.get(cp)
    const isCtrl = (cp < 0x20 && cp !== 9 && cp !== 10 && cp !== 13) || (cp >= 0x7f && cp <= 0x9f)
    if (SPACE_IDS.has(id ?? '')) {
      if (o.normalizeSpaces) { bump(removed, id!); out += ' ' } else if (o.removeInvisible && id !== 'nbsp') { bump(removed, id!); out += ' ' } else out += ch
      continue
    }
    if (!o.removeInvisible) { out += ch; continue }
    if (isCtrl) { bump(removed, 'ctrl'); continue }
    if (!id) { out += ch; continue }
    // keep a ZWJ that glues emoji together (unless emoji are being removed, already handled)
    if (id === 'zwj') {
      const prev = out ? out.codePointAt(out.length - 1 - (out.length > 1 && /[\uDC00-\uDFFF]/.test(out[out.length - 1]) ? 1 : 0))! : 0
      const next = cps[i + 1]?.codePointAt(0) ?? 0
      if ((isPict(prev) || prev === 0xfe0f) && isPict(next)) { out += ch; continue }
    }
    bump(removed, id)
  }
  return out
}

const DASH_RE = /(?<=\S)[ \t]+[—–][ \t]+(?=\S)|(?<=[\p{L}\p{N}])—(?=[\p{L}\p{N}])/gu

function capFirst(s: string): string {
  return s.replace(/^(\P{L}*)(\p{Ll})/u, (_, a: string, b: string) => a + b.toUpperCase())
}

function fixDashesInSentence(s: string, mode: 'comma' | 'parentheses' | 'period'): string {
  const hits: { index: number; len: number }[] = []
  for (const m of s.matchAll(DASH_RE)) {
    const idx = m.index!
    const before = s[idx - 1] ?? ''
    const after = s[idx + m[0].length] ?? ''
    if (m[0].includes('–') && /\d/.test(before) && /\d/.test(after)) continue // numeric range
    hits.push({ index: idx, len: m[0].length })
  }
  if (!hits.length) return s
  const usePairs = mode === 'parentheses' && hits.length >= 2
  let out = ''
  let pos = 0
  hits.forEach((h, i) => {
    out += s.slice(pos, h.index)
    pos = h.index + h.len
    const prevChar = out.slice(-1)
    const nextChar = s[pos] ?? ''
    if (usePairs && i < hits.length - (hits.length % 2)) {
      out += i % 2 === 0 ? ' (' : /[,.;:!?]/.test(nextChar) ? ')' : ') '
    } else if (mode === 'period') {
      out += '. ' + '\u0000' // marker: capitalise following letter
    } else {
      out += prevChar === ',' ? ' ' : ', '
    }
  })
  out += s.slice(pos)
  out = out.replace(/\u0000(\p{Ll})/gu, (_, c: string) => c.toUpperCase()).replace(/\u0000/g, '')
  return out
}

function fixDashes(text: string, mode: 'comma' | 'parentheses' | 'period'): string {
  return text
    .split('\n')
    .map(line => {
      if (!/[—–]/.test(line)) return line
      return line
        .split(/((?<=[.!?…])\s+)/)
        .map((part, i) => (i % 2 ? part : fixDashesInSentence(part, mode)))
        .join('')
    })
    .join('\n')
}

function fixPunctuation(text: string): string {
  let t = text.replace(/[ \t]+([,.;:!?])/g, (m, p: string, off: number, s: string) => {
    // keep "..." / "…" runs and line-start punctuation untouched
    if (off === 0 || s[off - 1] === '\n') return m
    return p
  })
  t = t.replace(/\S+/g, tok => {
    if (/:\/\/|@|^www\./i.test(tok)) return tok
    return tok
      .replace(/([,;:!?])(?=\p{L})/gu, '$1 ')
      .replace(/([\p{Ll}\p{N}])\.(?=\p{Lu}\p{Ll})/gu, (m, a: string, off: number) => (/\d/.test(a) && /\d/.test(tok[off + 2] ?? '') ? m : a + '. '))
  })
  return t
}

const ordRe = /^[ \t]*(?:[-*•+]|\d+[.)])[ \t]+(.*)$/

function flattenMarkdown(text: string, lang: 'it' | 'en'): string {
  const t = text.replace(/\*\*(.+?)\*\*/gs, '$1').replace(/__(.+?)__/gs, '$1')
  const lines = t.split('\n')
  const out: string[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!ordRe.test(line)) {
      out.push(line.replace(/^[ \t]*#{1,6}[ \t]+/, ''))
      i++
      continue
    }
    const items: string[] = []
    while (i < lines.length && ordRe.test(lines[i])) {
      items.push(ordRe.exec(lines[i])![1].trim().replace(/[.;,:]+$/, ''))
      i++
    }
    const prev = out[out.length - 1]
    const lead = prev !== undefined && /:\s*$/.test(prev)
    const short = items.length >= 2 && items.every(it => it.split(/\s+/).length <= 6)
    let prose: string
    if (short) {
      const conj = lang === 'en' ? 'and' : 'e'
      const lower = lead ? items : items.map((it, k) => (k === 0 ? capFirst(it) : it))
      prose = (items.length === 2 ? `${lower[0]} ${conj} ${lower[1]}` : `${lower.slice(0, -1).join(', ')} ${conj} ${lower[items.length - 1]}`) + '.'
    } else {
      prose = items.map(it => capFirst(it) + '.').join(' ')
    }
    if (lead) out[out.length - 1] = prev.replace(/\s+$/, '') + ' ' + prose
    else out.push(prose)
  }
  return out.join('\n')
}

export function cleanInvisible(input: string, opts: CleanOptions): { text: string; removed: Record<string, number> } {
  const removed: Record<string, number> = {}
  let t = input
  if (opts.normalizeSpaces) t = t.replace(/\r\n?/g, '\n')

  if (opts.removeEmoji) {
    t = t.replace(EMOJI_RE, m => {
      if (KEEP_SYMBOLS.has(m)) return m
      bump(removed, 'emoji')
      return ''
    })
  }
  t = stripChars(t, opts, removed)

  if (opts.flattenMarkdown) {
    const lang = opts.lang ?? (analyze(t).lang === 'en' ? 'en' : 'it')
    t = flattenMarkdown(t, lang)
  }
  if (opts.dashes !== 'keep') t = fixDashes(t, opts.dashes)
  if (opts.normalizePunctuation) t = fixPunctuation(t)
  if (opts.normalizeSpaces) {
    t = t
      .replace(/(?<=\S)[ \t]{2,}/g, ' ')
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{4,}/g, '\n\n\n')
  }
  return { text: t, removed }
}
