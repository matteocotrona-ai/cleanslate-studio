export type PiiToggles = {
  email: boolean
  phone: boolean
  url: boolean
  ip: boolean
  date: boolean
  idCodes: boolean
  card: boolean
  name: boolean
}

export const DEFAULT_PII_TOGGLES: PiiToggles = {
  email: true, phone: true, url: true, ip: true, date: true, idCodes: true, card: true, name: false,
}

const MONTHS_IT = 'gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre|gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic'
const MONTHS_EN = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec'
const MONTHS = `${MONTHS_IT}|${MONTHS_EN}`

const HONORIFICS = 'Sig\\.ra|Sig\\.na|Sigg\\.|Sig\\.|Sig|Dott\\.ssa|Dott\\.|Dott|Dr\\.|Dr|Mr\\.|Mr|Mrs\\.|Mrs|Ms\\.|Ms|Prof\\.ssa|Prof\\.|Prof|Avv\\.|Avv|Ing\\.|Ing'
const FIRST_NAMES = [
  'Mario', 'Luigi', 'Giuseppe', 'Giovanni', 'Marco', 'Luca', 'Paolo', 'Andrea', 'Francesco', 'Alessandro', 'Matteo', 'Lorenzo', 'Davide', 'Simone', 'Roberto', 'Stefano', 'Antonio', 'Giorgio', 'Franco', 'Maria', 'Anna', 'Giulia', 'Francesca', 'Chiara', 'Sara', 'Laura', 'Elena', 'Valentina', 'Paola', 'Giovanna', 'Silvia', 'Martina', 'Federica', 'Elisa', 'Alessia', 'Claudia', 'Roberta', 'Monica',
  'John', 'James', 'Michael', 'David', 'Robert', 'William', 'Peter', 'Paul', 'Mary', 'Jennifer', 'Sarah', 'Emily', 'Emma', 'Jane', 'Thomas', 'Daniel', 'Mark', 'Steven', 'George', 'Charles', 'Elizabeth', 'Susan', 'Karen', 'Jessica', 'Richard', 'Joseph', 'Christopher', 'Anthony',
]
const CAPWORD = "\\p{Lu}[\\p{Ll}'’]+"

/**
 * E-mail address. The left boundary and the bounded local part / labels keep it linear: without them
 * a long token with no "@" is rescanned from every position (quadratic, freezes the tab).
 */
export const EMAIL_RE = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){0,8}\.\p{L}{2,63}/gu

const ph = (name: string) => `[${name}]`
const valid = (d: number, m: number) => d >= 1 && d <= 31 && m >= 1 && m <= 12

function luhn(digits: string): boolean {
  let sum = 0
  let dbl = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48
    if (dbl) { n *= 2; if (n > 9) n -= 9 }
    sum += n
    dbl = !dbl
  }
  return sum % 10 === 0
}

function isIPv6(s: string): boolean {
  if (!s.includes(':')) return false
  const dbl = s.split('::')
  if (dbl.length > 2) return false
  const ok = (g: string) => /^[0-9a-f]{1,4}$/i.test(g)
  if (dbl.length === 2) {
    const l = dbl[0] ? dbl[0].split(':') : []
    const r = dbl[1] ? dbl[1].split(':') : []
    return l.length + r.length <= 7 && [...l, ...r].every(ok) && /[0-9a-f:]/i.test(s)
  }
  const g = s.split(':')
  return g.length === 8 && g.every(ok)
}

export function redactPII(text: string, t: PiiToggles): { text: string; counts: Record<string, number> } {
  const counts: Record<string, number> = {}
  let out = text
  const sub = (name: string, re: RegExp, fn?: (m: string, ...g: string[]) => string | null) => {
    out = out.replace(re, (...args: unknown[]) => {
      const m = args[0] as string
      const groups = args.slice(1, -2) as string[]
      const r = fn ? fn(m, ...groups) : ph(name)
      if (r === null) return m
      if (r !== m) counts[name] = (counts[name] ?? 0) + 1
      return r
    })
  }

  if (t.url) {
    sub('URL', /(?<![\w@])(?:https?:\/\/|www\.)[^\s<>"'`]+/gi, m => {
      const trail = /[.,;:!?)\]}»”]+$/.exec(m)?.[0] ?? ''
      return ph('URL') + trail
    })
  }
  if (t.email) sub('EMAIL', EMAIL_RE)
  if (t.idCodes) {
    sub('CF/IBAN', /\b[A-Z]{2}\d{2}(?: [A-Z0-9]{4}){2,7}(?: [A-Z0-9]{1,4})?\b/g)
    sub('CF/IBAN', /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g)
    sub('CF/IBAN', /\b[A-Z]{6}\d{2}[A-EHLMPR-T]\d{2}[A-Z]\d{3}[A-Z]\b/gi)
    sub('CF/IBAN', /\b((?:p\.?\s?iva|partita\s+iva|vat(?:\s+(?:no\.?|number|id))?)\s*[:.]?\s*(?:IT)?)(\d{11})\b/gi, (_m, pre) => pre + ph('CF/IBAN'))
  }
  if (t.card) {
    sub('CARTA', /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g, m => {
      const d = m.replace(/\D/g, '')
      return d.length >= 13 && d.length <= 19 && luhn(d) ? ph('CARTA') : null
    })
  }
  if (t.ip) {
    sub('IP', /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?!\d|\.\d)/g)
    sub('IP', /(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:])/gi, m => (isIPv6(m) ? ph('IP') : null))
  }
  if (t.date) {
    sub('DATA', /(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?![\d])/g, (_m, d, sep, mo, y) => {
      if (!valid(+d, +mo)) return null
      if (sep === '.' && y.length === 2 && (d.length < 2 || mo.length < 2)) return null
      return ph('DATA')
    })
    sub('DATA', /(?<![\d-])(\d{4})([-/.])(\d{2})\2(\d{2})(?!\d)/g, (_m, _y, _s, mo, d) => (valid(+d, +mo) ? ph('DATA') : null))
    sub('DATA', new RegExp(`(?<![\\p{L}\\d])\\d{1,2}(?:º|°|st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS})\\.?,?\\s+\\d{4}(?!\\d)`, 'giu'))
    sub('DATA', new RegExp(`(?<![\\p{L}\\d])(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}(?!\\d)`, 'giu'))
  }
  if (t.phone) {
    const digits = (m: string) => m.replace(/\D/g, '').length
    sub('TELEFONO', /(?<![\w+])(?:\+|00)\d{1,3}(?:[ .\-]?\(?\d{1,5}\)?){2,6}(?!\d)/g, m => (digits(m) >= 8 && digits(m) <= 15 ? ph('TELEFONO') : null))
    sub('TELEFONO', /(?<![\w.,+-])3\d{2}[ .-]?\d{3}[ .-]?\d{3,4}(?!\d|[.,]\d)/g)
    sub('TELEFONO', /(?<![\w.,+-])0\d{1,3}[ .\-/]\d{3,4}[ .-]?\d{2,4}(?!\d|[.,]\d)/g)
    sub('TELEFONO', /(?<![\w.,+-])0\d{8,10}(?!\d|[.,]\d)/g)
  }
  if (t.name) {
    sub('NOME', new RegExp(`\\b(${HONORIFICS})(\\s+)${CAPWORD}(?:\\s+${CAPWORD}){0,2}`, 'gu'), (_m, h, ws) => h + ws + ph('NOME'))
    sub('NOME', new RegExp(`(?<![\\p{L}])(?:${FIRST_NAMES.join('|')})\\s+(?:(?:De|Di|Da|Del|Della|Van|Von)\\s+)?${CAPWORD}(?![\\p{L}])`, 'gu'), m => (m.includes('[') ? null : ph('NOME')))
  }
  return { text: out, counts }
}
