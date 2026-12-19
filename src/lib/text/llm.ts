import { analyze } from './analyze'

export type LlmConfig = {
  enabled: boolean
  kind: 'ollama' | 'openai-compatible'
  endpoint: string
  model: string
  apiKey?: string
  temperature: number
}

export const DEFAULT_LLM_CONFIG: LlmConfig = {
  enabled: false,
  kind: 'ollama',
  endpoint: 'http://localhost:11434',
  model: 'llama3.1',
  temperature: 0.7,
}

export type RewriteRegister = 'natural' | 'casual' | 'direct'
export type RewriteLevel = 'conservative' | 'moderate' | 'strong'
export type PromptLang = 'it' | 'en' | 'mixed' | 'unknown'

const REGISTER_IT: Record<RewriteRegister, string> = {
  natural: 'naturale e scorrevole',
  casual: 'colloquiale e informale',
  direct: 'diretto e asciutto, senza giri di parole',
}
const REGISTER_EN: Record<RewriteRegister, string> = {
  natural: 'natural and fluent',
  casual: 'casual and informal',
  direct: 'direct and concise, with no hedging',
}
const LEVEL_IT: Record<RewriteLevel, string> = {
  conservative: 'Cambia poco: mantieni la struttura e modifica solo ciò che suona artificiale.',
  moderate: 'Riformula con moderazione le frasi che suonano artificiali.',
  strong: 'Riformula in profondità, anche cambiando l’ordine e la struttura delle frasi.',
}
const LEVEL_EN: Record<RewriteLevel, string> = {
  conservative: 'Change little: keep the structure and only fix what sounds artificial.',
  moderate: 'Moderately rephrase the sentences that sound artificial.',
  strong: 'Rephrase deeply, including changing sentence order and structure.',
}

/** Rewrite instructions + text, written in the language of the text. */
export function buildRewritePrompt(text: string, register: RewriteRegister, level: RewriteLevel, lang: PromptLang): string {
  if (lang === 'en') {
    return [
      `Rewrite the following text in a ${REGISTER_EN[register]} register so that it reads as written by a person.`,
      LEVEL_EN[level],
      'Keep the meaning, the facts and any placeholders such as [EMAIL] exactly as they are. Vary sentence length and rhythm. Avoid stock phrases and clichés, and do not use em dashes.',
      'Output only the rewritten text, with no comments or preamble.',
      '',
      'Text:',
      text,
    ].join('\n')
  }
  return [
    `Riscrivi il testo seguente con un registro ${REGISTER_IT[register]}, in modo che sembri scritto da una persona.`,
    LEVEL_IT[level],
    'Mantieni il significato, i fatti e i segnaposto come [EMAIL] esattamente come sono. Varia la lunghezza e il ritmo delle frasi. Evita formule fatte e cliché e non usare il trattino lungo.',
    'Restituisci solo il testo riscritto, senza commenti né introduzioni.',
    '',
    'Testo:',
    text,
  ].join('\n')
}

export async function llmRewrite(
  text: string,
  cfg: LlmConfig,
  opts: { register: RewriteRegister; level: RewriteLevel; lang?: PromptLang },
  fetchImpl: typeof fetch = (...a) => fetch(...a),
): Promise<string> {
  if (!cfg.enabled) throw new Error('Hook LLM disattivato')
  const lang = opts.lang ?? analyze(text).lang
  const prompt = buildRewritePrompt(text, opts.register, opts.level, lang)
  const base = cfg.endpoint.replace(/\/+$/, '')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  let url: string
  let body: unknown
  if (cfg.kind === 'ollama') {
    url = `${base}/api/chat`
    body = { model: cfg.model, messages: [{ role: 'user', content: prompt }], stream: false, options: { temperature: cfg.temperature } }
  } else {
    url = `${base}/chat/completions`
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`
    body = { model: cfg.model, messages: [{ role: 'user', content: prompt }], temperature: cfg.temperature }
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 60_000)
  try {
    let res: Response
    try {
      res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal })
    } catch (e) {
      if (ctrl.signal.aborted) throw new Error('Il modello LLM non ha risposto entro 60 secondi')
      throw new Error(`Impossibile contattare il modello LLM: ${e instanceof Error ? e.message : String(e)}`)
    }
    if (!res.ok) throw new Error(`Errore dal server LLM (HTTP ${res.status})`)
    const data = (await res.json()) as {
      message?: { content?: string }
      choices?: { message?: { content?: string } }[]
    }
    const out = cfg.kind === 'ollama' ? data.message?.content : data.choices?.[0]?.message?.content
    if (typeof out !== 'string' || !out.trim()) throw new Error('Risposta LLM vuota o in formato non riconosciuto')
    return out.trim()
  } finally {
    clearTimeout(timer)
  }
}
