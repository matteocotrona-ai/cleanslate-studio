import { CLICHES, HIDDEN_CHARS, STOPWORDS_EN, STOPWORDS_IT } from './patterns'

export const SCORE_DISCLAIMER =
  "Stima statistica euristica: non è una prova né un verdetto forense sull'origine del testo."

export const MAX_ANALYZED_CHARS = 200000

export interface ScoreItem {
  id: string
  label: string
  value: number
  max: number
  explanation: string
}

export interface TextReport {
  chars: number
  charsNoSpaces: number
  words: number
  sentences: number
  paragraphs: number
  avgSentenceLen: number
  stdSentenceLen: number
  burstiness: number
  sentenceLengths: number[]
  hidden: { id: string; name: string; code: string; count: number }[]
  hiddenTotal: number
  dashes: { em: number; en: number; per1000Words: number }
  cliches: { phrase: string; count: number }[]
  clicheHits: number
  bulletLines: number
  bulletRatio: number
  boldLeadLines: number
  emojiCount: number
  lang: 'it' | 'en' | 'mixed' | 'unknown'
  aiScore: number
  scoreBreakdown: ScoreItem[]
  tooLong: boolean
}

const ABBREVIATIONS = new Set([
  'es', 'ecc', 'sig', 'sigg', 'dott', 'dr', 'prof', 'ing', 'avv', 'sig.ra', 'mr', 'mrs', 'ms', 'etc', 'eg', 'ie', 'vs', 'cfr', 'ad', 'pag', 'pp', 'cap', 'art', 'n', 'st', 'jr', 'sr',
])

const WORD_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu
const EMOJI_RE = /\p{Extended_Pictographic}/gu
const BULLET_RE = /^\s*(?:[-*•+]|\d+[.)])\s+\S/
const BOLD_LEAD_RE = /^\s*(?:\*\*[^*\n]+\*\*|__[^_\n]+__)/

const fmt = (code: number) => 'U+' + code.toString(16).toUpperCase().padStart(4, '0')
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

function countHidden(text: string) {
  const counts = new Map<string, number>()
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    if (cp > 0x20 && cp < 0xa0 && !(cp >= 0x7f)) continue
    if (cp >= 0x20 && cp < 0x7f) continue
    let id: string | undefined
    if ((cp < 0x20 && cp !== 9 && cp !== 10 && cp !== 13) || (cp >= 0x7f && cp <= 0x9f)) id = 'ctrl'
    else id = SPECIAL.get(cp)
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

const SPECIAL = new Map<number, string>()
for (const h of HIDDEN_CHARS) {
  if (h.id === 'ctrl') continue
  const end = h.rangeEnd ?? h.code
  for (let c = h.code; c <= end; c++) SPECIAL.set(c, h.id)
}

function splitSentences(text: string): string[] {
  const out: string[] = []
  let start = 0
  const n = text.length
  for (let i = 0; i < n; i++) {
    const c = text[i]
    if (c === '\n' && text[i + 1] === '\n') {
      // paragraph break ends a sentence
      out.push(text.slice(start, i))
      start = i + 1
      continue
    }
    if (c !== '.' && c !== '!' && c !== '?' && c !== '…') continue
    // swallow consecutive terminators / closing quotes
    let j = i
    while (j + 1 < n && /[.!?…"'»”)\]]/.test(text[j + 1])) j++
    const next = text[j + 1]
    if (next !== undefined && !/\s/.test(next)) { i = j; continue }
    if (c === '.' && j === i) {
      // abbreviation / initial / decimal check
      let k = i - 1
      while (k >= 0 && /[\p{L}.]/u.test(text[k])) k--
      const word = text.slice(k + 1, i).toLowerCase()
      if (ABBREVIATIONS.has(word.replace(/\./g, '')) || ABBREVIATIONS.has(word)) { i = j; continue }
      if (/^\p{Lu}$/u.test(text.slice(k + 1, i)) && word.length === 1) { i = j; continue }
    }
    out.push(text.slice(start, j + 1))
    start = j + 1
    i = j
  }
  out.push(text.slice(start))
  return out.filter(s => /[\p{L}\p{N}]/u.test(s))
}

function emptyReport(chars: number, tooLong: boolean): TextReport {
  return {
    chars, charsNoSpaces: 0, words: 0, sentences: 0, paragraphs: 0, avgSentenceLen: 0, stdSentenceLen: 0,
    burstiness: 0, sentenceLengths: [], hidden: [], hiddenTotal: 0, dashes: { em: 0, en: 0, per1000Words: 0 },
    cliches: [], clicheHits: 0, bulletLines: 0, bulletRatio: 0, boldLeadLines: 0, emojiCount: 0,
    lang: 'unknown', aiScore: 0, scoreBreakdown: [], tooLong,
  }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const CLICHE_RES = CLICHES.map(c => {
  const alnumStart = /^[\p{L}\p{N}]/u.test(c.phrase)
  const alnumEnd = /[\p{L}\p{N}]$/u.test(c.phrase)
  const p = escapeRe(c.phrase).replace(/['’]/g, "['’]")
  return { c, re: new RegExp((alnumStart ? '(?<![\\p{L}\\p{N}])' : '') + p + (alnumEnd ? '(?![\\p{L}\\p{N}])' : ''), 'giu') }
})

export function analyze(input: string): TextReport {
  const tooLong = input.length > MAX_ANALYZED_CHARS
  const text = tooLong ? input.slice(0, MAX_ANALYZED_CHARS) : input
  const chars = Array.from(text).length
  if (!text.trim() && !text) return emptyReport(0, false)

  const charsNoSpaces = text.replace(/\s/gu, '').length
  const wordsArr = text.match(WORD_RE) ?? []
  const words = wordsArr.length
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim()).length

  const sents = splitSentences(text)
  const sentenceLengths = sents.map(s => (s.match(WORD_RE) ?? []).length).filter(n => n > 0)
  const ns = sentenceLengths.length
  const avg = ns ? sentenceLengths.reduce((a, b) => a + b, 0) / ns : 0
  const std = ns ? Math.sqrt(sentenceLengths.reduce((a, b) => a + (b - avg) ** 2, 0) / ns) : 0
  const burstiness = ns >= 2 && avg > 0 ? std / avg : 0

  const hc = countHidden(text)
  const hidden = HIDDEN_CHARS.filter(h => hc.has(h.id)).map(h => ({
    id: h.id, name: h.name, code: fmt(h.code), count: hc.get(h.id)!,
  }))
  const hiddenTotal = hidden.reduce((s, h) => s + h.count, 0)
  const removableTotal = hidden.reduce((s, h) => s + (HIDDEN_CHARS.find(x => x.id === h.id)!.removable ? h.count : 0), 0)

  let em = 0, en = 0
  for (const ch of text) { if (ch === '\u2014') em++; else if (ch === '\u2013') en++ }
  const per1000 = words ? ((em + en) / words) * 1000 : 0

  const cliches: { phrase: string; count: number }[] = []
  let clicheHits = 0
  let weighted = 0
  for (const { c, re } of CLICHE_RES) {
    const m = text.match(re)
    if (m) { cliches.push({ phrase: c.phrase, count: m.length }); clicheHits += m.length; weighted += m.length * c.weight }
  }

  const lines = text.split('\n')
  const nonEmpty = lines.filter(l => l.trim()).length
  let bulletLines = 0, boldLeadLines = 0
  for (const l of lines) {
    if (BULLET_RE.test(l)) bulletLines++
    if (BOLD_LEAD_RE.test(l)) boldLeadLines++
  }
  const bulletRatio = nonEmpty ? bulletLines / nonEmpty : 0
  const emojiCount = (text.match(EMOJI_RE) ?? []).length

  let itN = 0, enN = 0
  for (const w of wordsArr) {
    const lw = w.toLowerCase()
    if (STOPWORDS_IT.has(lw)) itN++
    if (STOPWORDS_EN.has(lw)) enN++
  }
  let lang: TextReport['lang'] = 'unknown'
  if (itN + enN >= 2) {
    if (itN >= enN * 2) lang = 'it'
    else if (enN >= itN * 2) lang = 'en'
    else lang = 'mixed'
  }

  const clichePer1000 = words ? (weighted / words) * 1000 : 0
  const pts = (id: string, label: string, raw: number, max: number, explanation: string): ScoreItem => ({
    id, label, max, value: round(clamp(raw, 0, max)), explanation,
  })
  const boldRatio = nonEmpty ? boldLeadLines / nonEmpty : 0
  const scoreBreakdown: ScoreItem[] = [
    pts('rhythm', 'Uniformità del ritmo', ns >= 3 ? 25 * clamp((0.6 - burstiness) / 0.45, 0, 1) : 0, 25,
      `25 × clamp((0,6 − ${round(burstiness)}) / 0,45, 0, 1), solo con almeno 3 frasi (burstiness = deviazione std / media lunghezza frasi)`),
    pts('cliches', 'Formule ricorrenti (cliché)', Math.min(25, clichePer1000 * 2.5), 25,
      `min(25, ${round(clichePer1000)} cliché pesati ogni 1000 parole × 2,5)`),
    pts('dashes', 'Trattini lunghi', Math.min(15, per1000 * 1.5), 15,
      `min(15, ${round(per1000)} trattini lunghi/medi ogni 1000 parole × 1,5)`),
    pts('format', 'Formattazione rigida', 15 * Math.min(1, bulletRatio * 1.5 + boldRatio * 1.5), 15,
      `15 × min(1, ${round(bulletRatio)} × 1,5 + ${round(boldRatio)} × 1,5) (elenchi puntati e righe che iniziano in grassetto)`),
    pts('hidden', 'Caratteri invisibili', removableTotal > 0 ? Math.min(10, 4 + removableTotal) : 0, 10,
      `${removableTotal} caratteri invisibili rimovibili: se > 0, min(10, 4 + ${removableTotal})`),
    pts('avglen', 'Lunghezza media delle frasi', 10 * clamp((avg - 18) / 12, 0, 1), 10,
      `10 × clamp((${round(avg)} − 18) / 12, 0, 1)`),
  ]
  const aiScore = Math.round(scoreBreakdown.reduce((s, x) => s + x.value, 0))

  return {
    chars, charsNoSpaces, words, sentences: ns, paragraphs,
    avgSentenceLen: round(avg), stdSentenceLen: round(std), burstiness: round(burstiness, 4), sentenceLengths,
    hidden, hiddenTotal, dashes: { em, en, per1000Words: round(per1000) },
    cliches, clicheHits, bulletLines, bulletRatio, boldLeadLines, emojiCount, lang, aiScore, scoreBreakdown, tooLong,
  }
}
