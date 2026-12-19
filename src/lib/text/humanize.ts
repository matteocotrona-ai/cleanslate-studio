import { analyze } from './analyze'
import { CLICHES, STOPWORDS_EN, STOPWORDS_IT } from './patterns'

export type HumanizeRegister = 'natural' | 'casual' | 'direct'
export type HumanizeLevel = 'conservative' | 'moderate' | 'strong'
export type HumanizeChange = {
  type: 'cliche' | 'split' | 'merge' | 'connective' | 'parallel' | 'register'
  before: string
  after: string
}
export type HumanizeOptions = { register: HumanizeRegister; level: HumanizeLevel; seed?: number }

const PROB: Record<HumanizeLevel, number> = { conservative: 0.5, moderate: 0.8, strong: 1 }
const RHYTHM_DIV: Record<HumanizeLevel, number> = { conservative: 6, moderate: 4, strong: 2 }

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------- protection of code, URLs, emails, placeholders, numbers ----------
const S0 = '\uE000'
const S1 = '\uE001'
// The e-mail part has a left boundary and bounded parts so long tokens stay linear (see pii.ts EMAIL_RE).
const PROTECT_RE = /```[\s\S]*?```|`[^`\n]+`|(?:https?:\/\/|www\.)[^\s<>"'`]+|(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){1,8}|\[[A-Z][A-Z/ ]*\]|\d+(?:[.,/:-]\d+)*/gu
const SENT_RE = /\uE000\d+\uE001/g

function protect(text: string): { text: string; store: string[] } {
  const store: string[] = []
  const t = text.replace(PROTECT_RE, m => {
    let keep = m
    let tail = ''
    if (/^(?:https?:\/\/|www\.)/.test(m)) {
      tail = /[.,;:!?)\]}»”]+$/.exec(m)?.[0] ?? ''
      keep = m.slice(0, m.length - tail.length)
    }
    store.push(keep)
    return `${S0}${store.length - 1}${S1}${tail}`
  })
  return { text: t, store }
}
const restore = (t: string, store: string[]) => t.replace(SENT_RE, m => store[Number(m.slice(1, -1))])

// ---------- text helpers ----------
const capFirst = (s: string) => s.replace(/^([^\p{L}\uE000]*)(\p{Ll})/u, (_, a: string, b: string) => a + b.toUpperCase())
const lowerFirst = (s: string) =>
  s.replace(/^([^\p{L}\uE000]*)(\p{Lu})(\p{L}*)/u, (m, a: string, b: string, rest: string) =>
    (b === 'I' && (rest === '' || /^['’]/.test(s.slice(a.length + 1)))) || /^\p{Lu}{2,}$/u.test(b + rest) ? m : a + b.toLowerCase() + rest,
  )
const startsUpper = (s: string) => /^[^\p{L}\uE000]*\p{Lu}/u.test(s)
const words = (s: string) => s.split(/\s+/).filter(w => /[\p{L}\p{N}\uE000]/u.test(w))
const wordCount = (s: string) => words(s).length
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const pick = <T,>(rng: () => number, a: T[]): T => a[Math.floor(rng() * a.length) % a.length]

function tidy(s: string, recap: boolean): string {
  let r = s
    .replace(/\s+([,;.!?])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/^[\s,;:]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  if (recap) r = capFirst(r)
  return r
}

const ABBR_END = /(?:^|\s)(?:Sig|Sigg|Sig\.ra|Dott|Dr|Prof|Ing|Avv|Mr|Mrs|Ms|St|ecc|es|etc|vs|cfr|pag|art|n|eg|ie|\p{Lu})\.$/u

function splitSentences(line: string): string[] {
  const raw = line.trim().split(/(?<=[.!?…]["'»”)\]]*)\s+(?=["'«“(\[]*[\p{Lu}\uE000\d])/u)
  const out: string[] = []
  for (const s of raw) {
    if (out.length && ABBR_END.test(out[out.length - 1])) out[out.length - 1] += ' ' + s
    else out.push(s)
  }
  return out.filter(Boolean)
}

const isEnglish = (s: string) => {
  let it = 0, en = 0
  for (const w of s.toLowerCase().match(/[\p{L}']+/gu) ?? []) {
    if (STOPWORDS_IT.has(w)) it++
    if (STOPWORDS_EN.has(w)) en++
  }
  return en > it
}

// ---------- rule 3: mechanical connectives ----------
type Kind = 'add' | 'adv' | 'cons'
const CONNECTIVES: { re: RegExp; kind: Kind; en: boolean }[] = [
  { re: /^(Inoltre|Per di più|Altresì|Oltre a ciò),\s*/i, kind: 'add', en: false },
  { re: /^(Tuttavia|Ciononostante|Nondimeno),\s*/i, kind: 'adv', en: false },
  { re: /^(Pertanto|Di conseguenza|Ne consegue che),\s*/i, kind: 'cons', en: false },
  { re: /^(Moreover|Furthermore|Additionally|In addition),\s*/i, kind: 'add', en: true },
  { re: /^(However|Nevertheless|Nonetheless),\s*/i, kind: 'adv', en: true },
  { re: /^(Therefore|Thus|Consequently|Hence),\s*/i, kind: 'cons', en: true },
]
const CONN_ALTS: Record<HumanizeRegister, Record<'it' | 'en', Record<Kind, string[]>>> = {
  natural: {
    it: { add: ['Poi,', 'In più,', ''], adv: ['Però', 'Ma', ''], cons: ['Quindi', 'Così', ''] },
    en: { add: ['Also,', 'Plus,', 'And', ''], adv: ['But', 'Still,', ''], cons: ['So', ''] },
  },
  casual: {
    it: { add: ['E poi', 'E', 'Poi,'], adv: ['Ma', 'Però'], cons: ['Insomma,', 'Quindi'] },
    en: { add: ['And', 'Plus,', 'Also,'], adv: ['But', 'Still,'], cons: ['So'] },
  },
  direct: {
    it: { add: [''], adv: [''], cons: [''] },
    en: { add: [''], adv: [''], cons: [''] },
  },
}
const NO_CLICHE_RULE = new Set(['Inoltre,', 'Tuttavia,', 'Moreover,', 'Furthermore,', 'Additionally,'])

// ---------- rule 5: register ----------
const CONTRACTIONS: [RegExp, string][] = [
  [/\bdo not\b/gi, "don't"], [/\bdoes not\b/gi, "doesn't"], [/\bdid not\b/gi, "didn't"],
  [/\bis not\b/gi, "isn't"], [/\bare not\b/gi, "aren't"], [/\bwas not\b/gi, "wasn't"], [/\bwere not\b/gi, "weren't"],
  [/\bcannot\b/gi, "can't"], [/\bwill not\b/gi, "won't"], [/\bwould not\b/gi, "wouldn't"], [/\bshould not\b/gi, "shouldn't"],
  [/\bcould not\b/gi, "couldn't"], [/\bhave not\b/gi, "haven't"], [/\bhas not\b/gi, "hasn't"],
  [/\bit is\b/gi, "it's"], [/\bthat is\b/gi, "that's"], [/\bthere is\b/gi, "there's"],
  [/\bwe are\b/gi, "we're"], [/\bthey are\b/gi, "they're"], [/\byou are\b/gi, "you're"], [/\bI am\b/g, "I'm"],
  [/\bwe have\b/gi, "we've"], [/\bwe will\b/gi, "we'll"],
]
const LIGHT_IT: [RegExp, string][] = [
  [/\bal fine di\b/gi, 'per'], [/\bqualora\b/gi, 'se'], [/\bovvero\b/gi, 'cioè'], [/\bpertanto\b/gi, 'quindi'],
  [/\btuttavia\b/gi, 'però'], [/\bdunque\b/gi, 'quindi'], [/\bnonché\b/gi, 'e'], [/\bin merito a\b/gi, 'su'],
]
const HEDGES: RegExp[] = [
  /\bin un certo senso\b/gi, /\bper certi versi\b/gi, /\bpotrebbe essere utile\b/gi, /\bin qualche modo\b/gi,
  /\bit could be argued that\b/gi, /\bit is worth mentioning that\b/gi, /\bit might be said that\b/gi,
  /\bin a sense,?(?=\s)/gi, /\bto some extent,?(?=\s)/gi,
]

const keepCase = (orig: string, rep: string) => (/^\p{Lu}/u.test(orig) ? capFirst(rep) : rep)

// ---------- rule 2: split / merge ----------
const SAFE_NEXT = new Set(
  ('il lo la i gli le un uno una questo questa questi queste quel quella poi allora così infine ora adesso quindi anche spesso sempre io tu lui lei noi voi loro ' +
    'the a an he she it we they this that these those i you there our their his her its then also now so still').split(' '),
)
type SplitPoint = { at: number; len: number; head: string; tailPrefix: string }

const ABBR_TAIL = /(?:^|\s)(?:e\.g|i\.e|\p{L}{1,4})\.$/u

function quoteState(s: string): { depth: number; straightOdd: boolean } {
  let depth = 0, straight = 0
  for (const ch of s) {
    if (ch === '«' || ch === '“') depth++
    else if (ch === '»' || ch === '”') depth--
    else if (ch === '"') straight++
  }
  return { depth, straightOdd: straight % 2 === 1 }
}

function findSplit(s: string, minPart: number): SplitPoint | null {
  const whole = quoteState(s)
  if (whole.depth !== 0 || whole.straightOdd) return null
  const total = wordCount(s)
  const pts: SplitPoint[] = []
  const add = (re: RegExp, make: (m: RegExpExecArray) => { head: string; tailPrefix: string } | null) => {
    for (const m of s.matchAll(re)) {
      const made = make(m as RegExpExecArray)
      if (made) pts.push({ at: m.index!, len: m[0].length, ...made })
    }
  }
  const nextWord = (m: RegExpExecArray) => (s.slice(m.index! + m[0].length).match(/^[\p{L}']+/u)?.[0] ?? '').toLowerCase()
  add(/;\s+(?=\p{L})/gu, () => ({ head: '.', tailPrefix: '' }))
  add(/,?\s+(ma|but)\s+(?=\p{L})/giu, m => (m[1].toLowerCase() === 'ma' || SAFE_NEXT.has(nextWord(m)) ? { head: '.', tailPrefix: m[1] + ' ' } : null))
  add(/,?\s+(e|and)\s+(?=\p{L})/giu, m => (SAFE_NEXT.has(nextWord(m)) ? { head: '.', tailPrefix: '' } : null))
  add(/,\s+which\s+(?=\p{L})/giu, () => ({ head: '.', tailPrefix: 'This ' }))
  let best: SplitPoint | null = null
  let bestD = Infinity
  for (const p of pts) {
    const headStr = s.slice(0, p.at)
    const q = quoteState(headStr)
    if (q.depth !== 0 || q.straightOdd) continue
    if (/\.$/.test(headStr.trimEnd()) && ABBR_TAIL.test(headStr.trimEnd())) continue
    const left = wordCount(headStr)
    const right = total - left
    if (left < minPart || right < minPart) continue
    const d = Math.abs(left - total / 2)
    if (d < bestD) { best = p; bestD = d }
  }
  return best
}

function doSplit(s: string, p: SplitPoint): [string, string] {
  const headRaw = s.slice(0, p.at).replace(/[,;:\s]+$/, '')
  const first = /[.!?…]$/.test(headRaw) ? headRaw : headRaw + p.head
  const second = capFirst(p.tailPrefix + s.slice(p.at + p.len))
  return [first, second]
}

export function humanize(
  text: string,
  opts: HumanizeOptions,
): { text: string; changes: HumanizeChange[] } {
  const changes: HumanizeChange[] = []
  if (!text.trim()) return { text, changes }
  const rng = mulberry32(opts.seed ?? 0x5eed)
  const p = PROB[opts.level]
  const report = analyze(text)
  const langs: ('it' | 'en')[] = report.lang === 'it' ? ['it'] : report.lang === 'en' ? ['en'] : ['it', 'en']
  const { text: prot, store } = protect(text)

  const cliches = CLICHES.filter(c => langs.includes(c.lang) && !NO_CLICHE_RULE.has(c.phrase))
    .sort((a, b) => b.phrase.length - a.phrase.length)
    .map(c => {
      const a = /^[\p{L}\p{N}]/u.test(c.phrase) ? '(?<![\\p{L}\\p{N}])' : ''
      const z = /[\p{L}\p{N}]$/u.test(c.phrase) ? '(?![\\p{L}\\p{N}])' : ''
      return { c, re: new RegExp(a + esc(c.phrase).replace(/['’]/g, "['’]") + z, 'giu') }
    })

  // split into lines, each line into sentences
  const parts = prot.split(/(\n+)/)
  type Line = { idx: number; lead: string; trail: string; sents: string[] }
  const lines: Line[] = []
  parts.forEach((part, idx) => {
    if (idx % 2 || !part.trim()) return
    if (/^\s*\uE000\d+\uE001\s*$/.test(part)) return
    lines.push({ idx, lead: /^\s*/.exec(part)![0], trail: /\s*$/.exec(part)![0], sents: splitSentences(part) })
  })
  const isList = (l: Line) => /^(?:[-*•+#>]|\d+[.)])\s/.test(l.sents[0] ?? '')

  const log = (type: HumanizeChange['type'], before: string, after: string) => {
    if (before !== after) changes.push({ type, before: restore(before, store), after: restore(after, store) })
  }

  for (const line of lines) {
    const out: string[] = []
    for (let s of line.sents) {
      const wasCap = startsUpper(s)
      // rule 3 — connectives
      for (const cn of CONNECTIVES) {
        const m = cn.re.exec(s)
        if (!m || rng() >= p) continue
        const alt = pick(rng, CONN_ALTS[opts.register][cn.en ? 'en' : 'it'][cn.kind])
        const rest = s.slice(m[0].length)
        const next = alt ? `${alt} ${rest}` : rest
        const after = tidy(alt ? next : capFirst(next), wasCap)
        log('connective', m[0].trim(), alt)
        s = after
        break
      }
      // rule 1 — clichés
      for (const { c, re } of cliches) {
        s = s.replace(re, (m, ...rest) => {
          const off = rest[rest.length - 2] as number
          if (rng() >= p) return m
          const alt = pick(rng, c.alternatives)
          const atStart = /^[\s"'«“(\[]*$/.test(s.slice(0, off))
          const rep = alt === '' ? '' : atStart ? capFirst(alt) : lowerFirst(alt)
          log('cliche', m, rep)
          return rep
        })
      }
      // rule 5 — register
      if (opts.register === 'casual') {
        for (const [re, rep] of [...CONTRACTIONS, ...LIGHT_IT]) {
          s = s.replace(re, m => {
            if (rng() >= p) return m
            const r = keepCase(m, rep)
            log('register', m, r)
            return r
          })
        }
      } else if (opts.register === 'direct') {
        for (const re of HEDGES) {
          s = s.replace(re, m => {
            if (rng() >= p) return m
            log('register', m, '')
            return ''
          })
        }
      }
      s = tidy(s, wasCap)
      if (s && /[\p{L}\p{N}\uE000]/u.test(s)) out.push(s)
    }
    line.sents = out
  }

  // rule 4 — parallel structures (not for 'natural': rules 1–3 only)
  for (const line of lines) {
    if (opts.register === 'natural' || isList(line)) continue
    const s = line.sents
    const first = (x: string) => /^[^\p{L}\p{N}\uE000]*([\p{L}\p{N}']+)/u.exec(x)?.[1]?.toLowerCase()
    let i = 0
    while (i < s.length) {
      let j = i
      const w = first(s[i])
      while (w && j + 1 < s.length && first(s[j + 1]) === w) j++
      if (w && j - i >= 2) {
        for (let k = i + 1; k < j; k += 2) {
          if (k >= s.length || rng() >= p) continue
          const before = s[k]
          const prev = s[k - 1]
          const canMerge =
            /\.$/.test(prev) && wordCount(prev) + wordCount(before) <= 26 && !/[?!]$/.test(prev) && rng() < 0.5
          if (canMerge) {
            const en = isEnglish(prev)
            const merged = prev.replace(/\.$/, '') + (en ? ' and ' : ' e ') + lowerFirst(before)
            log('parallel', `${prev} ${before}`, merged)
            s[k - 1] = merged
            s.splice(k, 1)
            j--
            k--
          } else {
            const adv = isEnglish(before) ? ['Then,', 'Meanwhile,', 'Next,'] : ['Poi', 'Intanto', 'Dopo']
            const nv = `${pick(rng, adv)} ${lowerFirst(before)}`
            log('parallel', before, nv)
            s[k] = nv
          }
        }
      }
      i = Math.max(j, i) + 1
    }
  }

  // rule 2 — rhythm
  const flat = lines.filter(l => !isList(l))
  const total = flat.reduce((n, l) => n + l.sents.length, 0)
  if (report.burstiness < 0.35 && total >= 2) {
    const ops = Math.max(1, Math.floor(total / RHYTHM_DIV[opts.level]))
    type Ref = { line: Line; i: number }
    const used = new Set<string>()
    const key = (l: Line, i: number) => `${l.idx}:${i}`
    const splitCands = (strict: boolean) => {
      const r: { ref: Ref; pt: SplitPoint }[] = []
      for (const l of flat) l.sents.forEach((s, i) => {
        const n = wordCount(s)
        if (n < (strict ? 29 : 14)) return
        const pt = findSplit(s, 5)
        if (pt) r.push({ ref: { line: l, i }, pt })
      })
      return r
    }
    const mergeCands = (strict: boolean) => {
      const r: Ref[] = []
      const lim = strict ? 9 : 13
      for (const l of flat) for (let i = 0; i + 1 < l.sents.length; i++) {
        const a = l.sents[i], b = l.sents[i + 1]
        const w0 = /^[^\p{L}]*([\p{L}']+)/u.exec(b)?.[1]?.toLowerCase() ?? ''
        if (wordCount(a) < lim && wordCount(b) < lim && /\.$/.test(a) && (STOPWORDS_IT.has(w0) || STOPWORDS_EN.has(w0)) && wordCount(a) + wordCount(b) <= 24) r.push({ line: l, i })
      }
      return r
    }
    let splits = splitCands(true)
    if (!splits.length) splits = splitCands(false)
    let merges = mergeCands(true)
    if (!merges.length) merges = mergeCands(false)
    const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
    shuffle(splits); shuffle(merges)
    type Edit = { split?: [string, string]; merge?: string; drop?: boolean }
    const edits = new Map<string, Edit>()
    let done = 0
    while (done < ops && (splits.length || merges.length)) {
      const wantSplit = splits.length && (!merges.length || rng() < 0.5)
      if (wantSplit) {
        const c = splits.pop()!
        if (used.has(key(c.ref.line, c.ref.i))) continue
        used.add(key(c.ref.line, c.ref.i))
        const sent = c.ref.line.sents[c.ref.i]
        const pair = doSplit(sent, c.pt)
        edits.set(key(c.ref.line, c.ref.i), { split: pair })
        log('split', sent, pair.join(' '))
        done++
      } else {
        const c = merges.pop()!
        const k0 = key(c.line, c.i), k1 = key(c.line, c.i + 1)
        if (used.has(k0) || used.has(k1)) continue
        used.add(k0); used.add(k1)
        const a = c.line.sents[c.i], b = c.line.sents[c.i + 1]
        const en = isEnglish(a)
        const sep = en ? pick(rng, ['; ', ', and ']) : pick(rng, ['; ', ' e '])
        const merged = a.replace(/\.$/, '') + sep + lowerFirst(b)
        edits.set(k0, { merge: merged })
        edits.set(k1, { drop: true })
        log('merge', `${a} ${b}`, merged)
        done++
      }
    }
    for (const l of flat) {
      const next: string[] = []
      l.sents.forEach((s, i) => {
        const e = edits.get(key(l, i))
        if (!e) next.push(s)
        else if (e.split) next.push(...e.split)
        else if (e.merge) next.push(e.merge)
      })
      l.sents = next
    }
  }

  for (const l of lines) {
    const body = l.sents.join(' ').replace(/(?<=\S) {2,}/g, ' ').replace(/ +([,;])/g, '$1')
    parts[l.idx] = l.lead + body + l.trail
  }
  return { text: restore(parts.join(''), store), changes }
}
