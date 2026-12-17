import type { Block } from './inspect'
import type { MetaReport } from './metadata'
import { readXmpTexts, readPngTexts } from './metadata'

export type AiSignal = { id: string; label: string; detail?: string; severity: 'high' | 'medium' }

const AI_NAMES = /midjourney|dall[·\-\s]?e|firefly|stable ?diffusion|comfyui|automatic1111|novelai|leonardo|ideogram|imagen|gemini|chatgpt|openai|flux|runway|sora|bing image creator|copilot designer/gi
const SD_KEYS = /^(parameters|prompt|workflow|dream|sd-metadata|invokeai_metadata|comfy)/i
const DST = /(compositeWithTrainedAlgorithmicMedia|trainedAlgorithmicMedia|algorithmicMedia)/

export function detectAiSignals(buf: Uint8Array, blocks: Block[], meta: MetaReport): AiSignal[] {
  const out = new Map<string, AiSignal>()
  const put = (s: AiSignal) => { if (!out.has(s.id)) out.set(s.id, s) }

  if (blocks.some(b => b.category === 'c2pa')) {
    put({ id: 'c2pa', label: 'Content Credentials (C2PA) presenti', severity: 'high' })
  }

  const xmps = readXmpTexts(buf, blocks)
  const texts: string[] = [...xmps]
  for (const x of xmps) {
    const m = x.match(DST)
    if (m) put({ id: 'iptc-digital-source', label: 'Sorgente digitale dichiarata: contenuto generato da AI', detail: m[1], severity: 'high' })
    if (/c2pa|contentauth|jumbf/i.test(x)) put({ id: 'ai-xmp-other', label: 'Riferimenti a provenienza/Content Credentials nell’XMP', severity: 'medium' })
  }
  for (const g of meta.groups) for (const fl of g.fields) {
    if (fl.key.endsWith('DigitalSourceType') || fl.key === 'iptc.DigitalSourceType') {
      const m = fl.value.match(DST)
      if (m) put({ id: 'iptc-digital-source', label: 'Sorgente digitale dichiarata: contenuto generato da AI', detail: m[1], severity: 'high' })
    }
    if (g.id === 'software' || g.id === 'author' || g.id === 'other') texts.push(fl.value)
  }

  for (const t of readPngTexts(buf, blocks)) {
    texts.push(t.keyword, t.text)
    if (SD_KEYS.test(t.keyword)) {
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
  for (const t of texts) for (const m of t.matchAll(AI_NAMES)) names.add(m[0].toLowerCase() === 'firefly' ? 'Firefly' : titleCase(m[0]))
  if (names.size) put({ id: 'ai-software', label: 'Software di generazione AI rilevato', detail: [...names].join(', '), severity: 'medium' })

  return [...out.values()]
}

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
