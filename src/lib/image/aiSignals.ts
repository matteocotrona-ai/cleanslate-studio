import type { Block } from './inspect'
import type { MetaReport } from './metadata'
import { readXmpTexts, readPngTexts } from './metadata'

export type AiSignal = { id: string; label: string; detail?: string; severity: 'high' | 'medium' }

// Unicode-aware word boundaries: "Influx" or "Leonardo Bianchi" must not match.
const B = '(?<![\\p{L}\\p{N}])'
const E = '(?![\\p{L}\\p{N}])'
const w = (src: string) => new RegExp(B + '(?:' + src + ')' + E, 'iu')

/**
 * Known generators. Only software-type fields are searched (EXIF Software, xmp:CreatorTool,
 * stEvt:softwareAgent, PNG generator chunks), never author/copyright/caption text. Names that are
 * also ordinary words or names need a qualifier.
 */
const AI_TOOLS: { name: string; re: RegExp; needs?: RegExp }[] = [
  { name: 'Midjourney', re: w('midjourney') },
  { name: 'DALL·E', re: w('dall[·\\-\\s.]e(?:[\\s-]?[23])?|dalle[\\s-]?[23]') },
  { name: 'Adobe Firefly', re: w('(?:adobe\\s+)?firefly') },
  { name: 'Stable Diffusion', re: w('stable[\\s_-]?diffusion|sdxl|sd[\\s_-]?xl') },
  { name: 'ComfyUI', re: w('comfyui') },
  { name: 'AUTOMATIC1111', re: w('automatic1111|a1111') },
  { name: 'InvokeAI', re: w('invokeai') },
  { name: 'NovelAI', re: w('novelai') },
  { name: 'Leonardo.Ai', re: w('leonardo(?:\\.ai|[\\s_-]ai)') },
  { name: 'Ideogram', re: w('ideogram') },
  { name: 'Google Imagen', re: w('(?:google[\\s_-]+)?imagen[\\s_-]?[1-9]|google[\\s_-]+imagen') },
  { name: 'Google Gemini', re: w('gemini'), needs: /google|imagen/i },
  { name: 'ChatGPT / OpenAI', re: w('chatgpt|openai|gpt[\\s-]?4o|gpt[\\s-]?image(?:[\\s-]?1)?') },
  { name: 'FLUX', re: w('flux\\.1|flux1|black\\s+forest\\s+labs') },
  { name: 'Runway', re: w('runway(?:ml)?') },
  { name: 'Sora', re: w('sora') },
  { name: 'Bing Image Creator', re: w('bing\\s+image\\s+creator') },
  { name: 'Copilot Designer', re: w('copilot\\s+designer') },
]

/** Names of AI generators found in one software-type field value. */
export function aiToolNames(value: string): string[] {
  const out: string[] = []
  for (const t of AI_TOOLS) if (t.re.test(value) && (!t.needs || t.needs.test(value))) out.push(t.name)
  return out
}

/** Every value of an XMP property, element form (<x:Tag>..</x:Tag>, rdf:li) or attribute form (x:Tag="..."). */
function xmpValues(xmp: string, tag: string): string[] {
  const out: string[] = []
  const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const m of xmp.matchAll(new RegExp(`<${esc}(?:\\s[^>]*)?>([\\s\\S]*?)</${esc}>`, 'g'))) {
    out.push(m[1].replace(/<[^>]+>/g, ' ').trim())
  }
  for (const m of xmp.matchAll(new RegExp(`${esc}="([^"]*)"`, 'g'))) out.push(m[1])
  return out.filter(Boolean)
}

/** PNG text chunks that hold generator/software information (not free text like Author or Comment). */
const PNG_SOFTWARE_KEYS = /^(software|generator|creator ?tool|source|model)$/i
const SD_KEYS = /^(parameters|prompt|workflow|dream|sd-metadata|invokeai_metadata|comfy)/i
const DST = /(compositeWithTrainedAlgorithmicMedia|trainedAlgorithmicMedia|algorithmicMedia)/

export function detectAiSignals(buf: Uint8Array, blocks: Block[], meta: MetaReport): AiSignal[] {
  const out = new Map<string, AiSignal>()
  const put = (s: AiSignal) => { if (!out.has(s.id)) out.set(s.id, s) }

  if (blocks.some(b => b.category === 'c2pa')) {
    put({ id: 'c2pa', label: 'Content Credentials (C2PA) presenti', severity: 'high' })
  }

  const xmps = readXmpTexts(buf, blocks)
  const software: string[] = []
  for (const x of xmps) {
    const m = x.match(DST)
    if (m) put({ id: 'iptc-digital-source', label: 'Sorgente digitale dichiarata: contenuto generato da AI', detail: m[1], severity: 'high' })
    if (/c2pa|contentauth|jumbf/i.test(x)) put({ id: 'ai-xmp-other', label: 'Riferimenti a provenienza/Content Credentials nell’XMP', severity: 'medium' })
    for (const tag of ['xmp:CreatorTool', 'stEvt:softwareAgent']) software.push(...xmpValues(x, tag))
  }
  for (const g of meta.groups) for (const fl of g.fields) {
    if (fl.key.endsWith('DigitalSourceType') || fl.key === 'iptc.DigitalSourceType') {
      const m = fl.value.match(DST)
      if (m) put({ id: 'iptc-digital-source', label: 'Sorgente digitale dichiarata: contenuto generato da AI', detail: m[1], severity: 'high' })
    }
    // EXIF IFD0 Software and the XMP software fields: never author, copyright or captions.
    if (fl.key === 'Software' || fl.key === 'xmp.CreatorTool' || fl.key === 'xmp.softwareAgent') software.push(fl.value)
  }

  for (const t of readPngTexts(buf, blocks)) {
    if (PNG_SOFTWARE_KEYS.test(t.keyword)) software.push(t.text)
    if (SD_KEYS.test(t.keyword)) {
      software.push(t.keyword, t.text)
      let guess = 'Generatore AI'
      if (/^(workflow|prompt)$/i.test(t.keyword) && /class_type|comfy/i.test(t.text)) guess = 'ComfyUI'
      else if (/comfy/i.test(t.keyword)) guess = 'ComfyUI'
      else if (/^invokeai/i.test(t.keyword)) guess = 'InvokeAI'
      else if (/^dream$|novelai/i.test(t.keyword)) guess = 'Stable Diffusion / Dream'
      else if (/^sd-metadata$/i.test(t.keyword)) guess = 'Stable Diffusion'
      else if (/^parameters$/i.test(t.keyword) && /Steps:|Sampler:|Seed:/i.test(t.text)) guess = 'Stable Diffusion / A1111'
      else if (/^parameters$/i.test(t.keyword)) guess = 'Stable Diffusion / A1111'
      else if (/^prompt$/i.test(t.keyword)) guess = 'ComfyUI'
      put({ id: 'sd-parameters', label: 'Parametri di generazione AI nei metadati PNG', detail: guess, severity: 'high' })
    }
  }

  const names = new Set<string>()
  for (const t of software) for (const n of aiToolNames(t)) names.add(n)
  if (names.size) put({ id: 'ai-software', label: 'Software di generazione AI rilevato', detail: [...names].join(', '), severity: 'medium' })

  return [...out.values()]
}
