import { describe, it, expect, vi } from 'vitest'
import { cleanInvisible, DEFAULT_CLEAN_OPTIONS, type CleanOptions } from '../src/lib/text/clean'
import { redactPII, DEFAULT_PII_TOGGLES } from '../src/lib/text/pii'
import { humanize } from '../src/lib/text/humanize'
import { llmRewrite, buildRewritePrompt, DEFAULT_LLM_CONFIG } from '../src/lib/text/llm'
import { analyze } from '../src/lib/text/analyze'

const clean = (t: string, o: Partial<CleanOptions> = {}) => cleanInvisible(t, { ...DEFAULT_CLEAN_OPTIONS, ...o })

describe('cleanInvisible', () => {
  it('removes ZWSP/BOM/soft hyphen/tag chars and counts them', () => {
    const r = clean('a\u200Bb\uFEFFc\u00ADd' + String.fromCodePoint(0xe0041) + 'e')
    expect(r.text).toBe('abcde')
    expect(r.removed.zwsp).toBe(1)
    expect(r.removed.bom).toBe(1)
    expect(r.removed.shy).toBe(1)
    expect(r.removed.tag).toBe(1)
  })
  it('NBSP → space and collapses spaces', () => {
    expect(clean('uno\u00A0due\u202Ftre   quattro').text).toBe('uno due tre quattro')
  })
  it('CRLF → LF, trims line ends, max 2 blank lines', () => {
    expect(clean('a  \r\nb\n\n\n\n\nc').text).toBe('a\nb\n\n\nc')
  })
  it('fixes spacing around punctuation', () => {
    expect(clean('Ciao , mondo .Come stai ?Bene').text).toBe('Ciao, mondo. Come stai? Bene')
  })
  it('dashes comma / parentheses / period', () => {
    const s = 'Il progetto — nato nel 2020 — è cresciuto.'
    expect(clean(s, { dashes: 'comma' }).text).toBe('Il progetto, nato nel 2020, è cresciuto.')
    expect(clean(s, { dashes: 'parentheses' }).text).toBe('Il progetto (nato nel 2020) è cresciuto.')
    expect(clean('Funziona — ma costa molto.', { dashes: 'comma' }).text).toBe('Funziona, ma costa molto.')
    expect(clean('Funziona — ma costa molto.', { dashes: 'period' }).text).toBe('Funziona. Ma costa molto.')
    expect(clean(s, { dashes: 'keep' }).text).toBe(s)
  })
  it('keeps numeric ranges', () => {
    expect(clean('pagine 10–20').text).toBe('pagine 10–20')
  })
  it('flattenMarkdown: lists, bold, headings', () => {
    expect(clean('- mele\n- pere\n- kiwi', { flattenMarkdown: true, lang: 'it' }).text).toBe('Mele, pere e kiwi.')
    expect(clean('- apples\n- pears\n- kiwis', { flattenMarkdown: true, lang: 'en' }).text).toBe('Apples, pears and kiwis.')
    expect(clean('Questo è **importante** e __chiaro__.', { flattenMarkdown: true }).text).toBe('Questo è importante e chiaro.')
    expect(clean('# Titolo\nTesto.', { flattenMarkdown: true }).text).toBe('Titolo\nTesto.')
    const long = clean('- Prima voce che è decisamente molto lunga davvero\n- Seconda voce altrettanto lunga e articolata qui', { flattenMarkdown: true, lang: 'it' }).text
    expect(long).toBe('Prima voce che è decisamente molto lunga davvero. Seconda voce altrettanto lunga e articolata qui.')
  })
  it('removeEmoji incl. skin tones and ZWJ sequences', () => {
    expect(clean('ok 👍🏽 bene 👨‍👩‍👧 fine', { removeEmoji: true }).text).toBe('ok bene fine')
    expect(clean('ok 👍', { removeEmoji: false }).text).toBe('ok 👍')
  })
})

describe('redactPII', () => {
  const r = (t: string, o = {}) => redactPII(t, { ...DEFAULT_PII_TOGGLES, ...o })
  it.each([
    ['scrivi a mario.rossi@example.com ora', '[EMAIL]'],
    ['chiama +39 333 123 4567 ora', '[TELEFONO]'],
    ['chiama 06 1234 5678 ora', '[TELEFONO]'],
    ['vedi https://example.com/x ora', '[URL]'],
    ['server 192.168.1.10 ora', '[IP]'],
    ['server 2001:db8::1 ora', '[IP]'],
    ['il 12/03/2024 ora', '[DATA]'],
    ['il 12 marzo 2024 ora', '[DATA]'],
    ['on March 12, 2024 now', '[DATA]'],
    ['il 2024-03-12 ora', '[DATA]'],
    ['cf RSSMRA85T10A562S ora', '[CF/IBAN]'],
    ['iban IT60X0542811101000000123456 ora', '[CF/IBAN]'],
    ['carta 4111 1111 1111 1111 ora', '[CARTA]'],
  ])('%s', (input, ph) => {
    const out = r(input).text
    expect(out).toContain(ph)
    expect(out.replace(ph, '')).toMatch(/^[a-zA-Z ]+$/)
  })
  it('counts and leaves plain numbers untouched', () => {
    expect(r('Nel 2024 ho speso 12,50 euro').text).toBe('Nel 2024 ho speso 12,50 euro')
    expect(r('prezzo 1234.56 e 3.14').text).toBe('prezzo 1234.56 e 3.14')
    const x = r('a@b.it e c@d.it')
    expect(x.counts.EMAIL).toBe(2)
  })
  it('email inside text is not broken by URL; URL with path ok', () => {
    expect(r('mail a@b.it, sito https://b.it/a?x=1.').text).toBe('mail [EMAIL], sito [URL].')
  })
  it('name toggle', () => {
    expect(r('Parla il Dott. Mario Rossi oggi').text).toBe('Parla il Dott. Mario Rossi oggi')
    expect(r('Parla il Dott. Mario Rossi oggi', { name: true }).text).toBe('Parla il Dott. [NOME] oggi')
    expect(r('Ieri Giulia Bianchi è partita', { name: true }).text).toBe('Ieri [NOME] è partita')
  })
})

const CLICHE_IT = `È importante notare che la tecnologia svolge un ruolo cruciale nel mondo odierno. Inoltre, è fondamentale capire ogni aspetto del tema. Tuttavia, un aspetto fondamentale riguarda i dati. In definitiva, la strategia aiuta le aziende. Va sottolineato che il risultato dipende dal contesto. Nel panorama attuale, approfondire questi temi è essenziale per tutti. In conclusione, il futuro offre grandi opportunità.`
const CLICHE_EN = `It's important to note that technology plays a crucial role. Moreover, we must delve into every aspect of the landscape. Furthermore, it is a game-changer for teams. Additionally, a seamless and robust approach helps. In conclusion, we should leverage it.`
const UNIFORM = Array.from({ length: 12 }, (_, i) => `Il gatto numero ${i} mangia il pesce fresco ogni mattina presto e poi dorme sul divano fino a sera tardi, come sempre accade`).join('. ') + '.'
const LONG = Array.from({ length: 8 }, () => CLICHE_IT).join(' ')
const opts = (o = {}) => ({ register: 'natural' as const, level: 'strong' as const, seed: 1, ...o })

describe('humanize', () => {
  it('deterministic per seed, different across seeds', () => {
    expect(humanize(LONG, opts()).text).toBe(humanize(LONG, opts()).text)
    const outs = new Set([1, 2, 3, 4].map(s => humanize(LONG, opts({ seed: s })).text))
    expect(outs.size).toBeGreaterThan(1)
  })
  it('reduces clichés IT and EN', () => {
    const itOut = humanize(CLICHE_IT, opts())
    expect(analyze(itOut.text).clicheHits).toBeLessThan(analyze(CLICHE_IT).clicheHits)
    expect(itOut.changes.length).toBeGreaterThan(0)
    const enOut = humanize(CLICHE_EN, opts())
    expect(analyze(enOut.text).clicheHits).toBeLessThan(analyze(CLICHE_EN).clicheHits)
  })
  it('increases stdSentenceLen on uniform text', () => {
    const before = analyze(UNIFORM)
    const after = analyze(humanize(UNIFORM, opts()).text)
    expect(after.stdSentenceLen).toBeGreaterThan(before.stdSentenceLen)
  })
  it('preserves code, URLs, placeholders, numbers', () => {
    const t = 'Inoltre, usa `Inoltre, foo` e https://example.com/Inoltre, scrivi a [EMAIL] il 12/03/2024. In conclusione, finito.\n\n```\nInoltre, code\n```\n'
    for (const level of ['conservative', 'moderate', 'strong'] as const) {
      const out = humanize(t, opts({ level })).text
      expect(out).toContain('`Inoltre, foo`')
      expect(out).toContain('https://example.com/Inoltre,')
      expect(out).toContain('[EMAIL]')
      expect(out).toContain('12/03/2024')
      expect(out).toContain('```\nInoltre, code\n```')
    }
  })
  it('no double spaces or " ,", keeps paragraphs', () => {
    for (const reg of ['natural', 'casual', 'direct'] as const) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const out = humanize(LONG + '\n\n' + CLICHE_EN, opts({ register: reg, seed })).text
        expect(out).not.toMatch(/ {2}/)
        expect(out).not.toMatch(/ ,/)
        expect(out).toContain('\n\n')
      }
    }
  })
  it('direct removes hedges, casual contracts EN', () => {
    expect(humanize('Per certi versi funziona bene.', opts({ register: 'direct' })).text).not.toMatch(/certi versi/i)
    expect(humanize('We do not know. It is fine.', opts({ register: 'casual' })).text).toBe("We don't know. It's fine.")
  })
  it('varies parallel openings', () => {
    const t = 'Il cane corre. Il gatto salta. Il topo dorme. Il pesce nuota nel lago.'
    const out = humanize(t, opts({ level: 'strong', register: 'casual' }))
    expect(out.changes.some(c => c.type === 'parallel')).toBe(true)
  })
})

describe('humanize safety (fix round 1)', () => {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8]
  const bal = (s: string, a: string, b: string) => (s.split(a).length - 1) === (s.split(b).length - 1)
  const long = (q: string) => Array.from({ length: 6 }, () => q).join(' ')
  const cases = [
    'Il cliente ha detto "non lo faremo mai, ma ci penseremo ancora una volta" prima di uscire.',
    'Il cliente ha detto «non lo faremo mai, ma ci penseremo ancora una volta» prima di uscire.',
    'Il cliente ha detto “non lo faremo mai; ma ci penseremo e il gatto dorme” prima di uscire.',
    'The client said "we will never do it, but we will think about it once more" before leaving.',
    'The client said “we will never do it, but the team will think about it” before leaving.',
  ]
  it.each(cases)('quoted splits never happen: %s', q => {
    for (const seed of seeds) for (const level of ['moderate', 'strong'] as const) {
      const out = humanize(long(q), opts({ seed, level, register: 'natural' })).text
      const quoted = /[«“"][^»”"]+[»”"]/.exec(q)![0]
      expect(out.split(quoted).length).toBe(7)
      expect(bal(out, '«', '»')).toBe(true)
      expect(bal(out, '“', '”')).toBe(true)
      expect((out.match(/"/g) ?? []).length % 2).toBe(0)
    }
  })
  it('ecc. e never yields ".."', () => {
    const t = Array.from({ length: 5 }, () => 'Ha comprato frutta, verdura, pane, latte, uova, formaggio, ecc. e poi ha chiuso il negozio e se ne è andato a casa stanco morto.').join(' ')
    for (const seed of seeds) expect(humanize(t, opts({ seed })).text).not.toMatch(/\.\./)
  })
  it('decimals are never split', () => {
    const t = Array.from({ length: 5 }, () => 'Il valore è salito di 3.5 punti e poi di 3,5 punti nel periodo successivo, mentre il resto del mercato è rimasto stabile per tutta la durata.').join(' ')
    for (const seed of seeds) {
      const out = humanize(t, opts({ seed })).text
      expect(out).not.toMatch(/\d\. \d|\d, \d\./)
      expect(out).toContain('3.5')
      expect(out).toContain('3,5')
    }
  })
  it('natural produces no parallel changes', () => {
    const t = 'Il cane corre. Il gatto salta. Il topo dorme. Il pesce nuota nel lago.'
    for (const seed of seeds) expect(humanize(t, opts({ seed, register: 'natural' })).changes.some(c => c.type === 'parallel')).toBe(false)
  })
})

describe('llm', () => {
  const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response
  it('disabled → rejects without request', async () => {
    const f = vi.fn()
    await expect(llmRewrite('x', DEFAULT_LLM_CONFIG, { register: 'natural', level: 'moderate' }, f as unknown as typeof fetch)).rejects.toThrow('Hook LLM disattivato')
    expect(f).not.toHaveBeenCalled()
  })
  it('ollama request shape', async () => {
    const f = vi.fn(async () => ok({ message: { content: 'ciao' } }))
    const out = await llmRewrite('testo', { ...DEFAULT_LLM_CONFIG, enabled: true }, { register: 'casual', level: 'strong' }, f as unknown as typeof fetch)
    expect(out).toBe('ciao')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://localhost:11434/api/chat')
    expect(init.method).toBe('POST')
    const body = JSON.parse(init.body as string)
    expect(body.model).toBe('llama3.1')
    expect(body.stream).toBe(false)
    expect(body.options.temperature).toBe(0.7)
    expect(body.messages.at(-1).content).toContain('testo')
  })
  it('openai-compatible request shape', async () => {
    const f = vi.fn(async () => ok({ choices: [{ message: { content: 'hi' } }] }))
    const cfg = { ...DEFAULT_LLM_CONFIG, enabled: true, kind: 'openai-compatible' as const, endpoint: 'http://x/v1/', apiKey: 'sk-1', model: 'm' }
    expect(await llmRewrite('text here', cfg, { register: 'natural', level: 'moderate' }, f as unknown as typeof fetch)).toBe('hi')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://x/v1/chat/completions')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-1')
    expect(JSON.parse(init.body as string).model).toBe('m')
  })
  it('non-2xx → error with status', async () => {
    const f = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }) as Response)
    await expect(llmRewrite('t', { ...DEFAULT_LLM_CONFIG, enabled: true }, { register: 'natural', level: 'moderate' }, f as unknown as typeof fetch)).rejects.toThrow(/503/)
  })
  it('prompt in text language', () => {
    expect(buildRewritePrompt('x', 'natural', 'moderate', 'it')).toMatch(/Riscrivi/)
    expect(buildRewritePrompt('x', 'natural', 'moderate', 'en')).toMatch(/Rewrite/)
  })
})

describe('long single tokens stay fast (no quadratic e-mail scan)', () => {
  const N = 300_000
  const shapes: [string, string][] = [
    ['letters', 'a'.repeat(N)],
    ['dotted', 'a.'.repeat(N / 2)],
    ['plus/percent', 'a+b%c_'.repeat(N / 6)],
    ['@ without domain', 'a'.repeat(N - 1) + '@'],
    ['many @', 'a@'.repeat(N / 2)],
    ['long domain', 'a@' + 'b'.repeat(N - 2)],
    ['digits', '1'.repeat(N)],
  ]
  it.each(shapes)('%s: redactPII < 500 ms', (_n, token) => {
    const t0 = performance.now()
    redactPII(`Scrivi a ${token} grazie.`, { ...DEFAULT_PII_TOGGLES, name: true })
    expect(performance.now() - t0).toBeLessThan(500)
  })
  it.each(shapes)('%s: humanize < 500 ms', (_n, token) => {
    const t0 = performance.now()
    humanize(`Scrivi a ${token} grazie.`, { register: 'natural', level: 'strong', seed: 1 })
    expect(performance.now() - t0).toBeLessThan(500)
  })
  it('e-mail addresses are still redacted and protected', () => {
    expect(redactPII('Scrivi a mario.rossi@example.com o a anna@mail.posta.it.', DEFAULT_PII_TOGGLES).text)
      .toBe('Scrivi a [EMAIL] o a [EMAIL].')
    // RFC 5321 limits: local part up to 64 characters, labels up to 63.
    expect(redactPII('x'.repeat(64) + '@' + 'd'.repeat(63) + '.example.com', DEFAULT_PII_TOGGLES).text).toBe('[EMAIL]')
    const h = humanize('In conclusione, scrivi a mario.rossi@example.com per i dettagli.', { register: 'casual', level: 'strong', seed: 3 })
    expect(h.text).toContain('mario.rossi@example.com')
  })
})
