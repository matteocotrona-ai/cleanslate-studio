import { describe, it, expect } from 'vitest'
import { analyze, SCORE_DISCLAIMER } from '../src/lib/text/analyze'

const LLM_TEXT = `È importante notare che la tecnologia svolge un ruolo cruciale nel mondo odierno. Inoltre, è fondamentale comprendere ogni aspetto del tema. Tuttavia, un aspetto fondamentale riguarda la gestione dei dati — un punto chiave. In definitiva, la strategia aiuta le aziende a crescere. Va sottolineato che il risultato dipende dal contesto — sempre. Nel panorama attuale, approfondire questi temi è essenziale per tutti. In conclusione, il futuro offre grandi opportunità per le persone.
- Primo punto importante
- Secondo punto importante
- Terzo punto importante`

const HUMAN_TEXT = `Ieri sono uscito tardi. Pioveva. Ho preso l'ombrello di mia nonna, quello verde con il manico rotto, e sono andato a piedi fino alla stazione dove ho aspettato quasi mezz'ora il treno che, come al solito, non arrivava mai davvero in orario. Boh. Alla fine ho comprato un caffè e un giornale vecchio. Mi sono seduto su una panchina a leggere le previsioni del tempo che erano completamente sbagliate come sempre. Che giornata strana!`

describe('analyze', () => {
  it('counts hidden chars', () => {
    const r = analyze('a\u200Bb\uFEFFc\u00A0d')
    const get = (c: string) => r.hidden.find(h => h.code === c)?.count
    expect(get('U+200B')).toBe(1)
    expect(get('U+FEFF')).toBe(1)
    expect(get('U+00A0')).toBe(1)
    expect(r.hiddenTotal).toBe(3)
  })
  it('counts tag chars', () => {
    const r = analyze('a\u{E0041}b')
    expect(r.hidden.find(h => h.id === 'tag')?.count).toBe(1)
  })
  it('detects IT cliche case-insensitively', () => {
    for (const t of ['È importante notare che sì.', 'ok, è importante notare che no.']) {
      expect(analyze(t).cliches.some(c => /importante notare/i.test(c.phrase))).toBe(true)
    }
  })
  it('detects EN cliche', () => {
    const r = analyze('We will delve into the topic.')
    expect(r.cliches.some(c => c.phrase.toLowerCase() === 'delve into')).toBe(true)
    expect(r.lang).toBe('en')
  })
  it('scores LLM-like text 20+ above human text', () => {
    const a = analyze(LLM_TEXT), b = analyze(HUMAN_TEXT)
    expect(a.sentences).toBeGreaterThanOrEqual(6)
    expect(b.sentences).toBeGreaterThanOrEqual(6)
    expect(a.aiScore).toBeGreaterThanOrEqual(b.aiScore + 20)
  })
  it('burstiness ~0 for equal sentences', () => {
    const r = analyze('Uno due tre quattro. Uno due tre quattro. Uno due tre quattro. Uno due tre quattro.')
    expect(r.burstiness).toBeCloseTo(0, 5)
  })
  it('counts dashes', () => {
    const r = analyze('Ciao — mondo — ok – sì.')
    expect(r.dashes.em).toBe(2)
    expect(r.dashes.en).toBe(1)
    expect(r.dashes.per1000Words).toBeGreaterThan(0)
  })
  it('bullet ratio', () => {
    const r = analyze('Titolo\n- uno\n- due\n* tre')
    expect(r.bulletLines).toBe(3)
    expect(r.bulletRatio).toBeCloseTo(0.75)
    expect(analyze('**Nota:** testo\n__Altro__ x').boldLeadLines).toBe(2)
  })
  it('abbreviations and decimals do not split', () => {
    expect(analyze('Il dott. Rossi è arrivato. Poi è uscito.').sentences).toBe(2)
    expect(analyze('Costa 3.5 euro. Ok.').sentences).toBe(2)
  })
  it('empty text', () => {
    const r = analyze('')
    expect(r.chars).toBe(0)
    expect(r.words).toBe(0)
    expect(r.sentences).toBe(0)
    expect(r.aiScore).toBe(0)
    expect(r.lang).toBe('unknown')
    expect(r.hiddenTotal).toBe(0)
  })
  it('lang it', () => {
    expect(analyze('Questo è il testo che ho scritto per la mia amica, con una frase.').lang).toBe('it')
  })
  it('huge input', () => {
    const t = 'Questa è una frase di prova abbastanza normale. '.repeat(6000)
    expect(t.length).toBeGreaterThan(250000)
    const s = performance.now()
    const r = analyze(t)
    expect(performance.now() - s).toBeLessThan(1000)
    expect(r.tooLong).toBe(true)
    expect(analyze('ciao').tooLong).toBe(false)
  })
  it('breakdown sums to score', () => {
    const r = analyze(LLM_TEXT + '\u200B\u200B')
    const sum = r.scoreBreakdown.reduce((s, x) => s + x.value, 0)
    expect(Math.abs(sum - r.aiScore)).toBeLessThanOrEqual(1)
    for (const x of r.scoreBreakdown) expect(x.value).toBeLessThanOrEqual(x.max)
    expect(SCORE_DISCLAIMER).toContain('euristica')
  })
})
