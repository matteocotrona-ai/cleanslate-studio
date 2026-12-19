import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { aiToolNames, detectAiSignals } from '../src/lib/image/aiSignals'
import { inspect } from '../src/lib/image/inspect'
import { readMetadata } from '../src/lib/image/metadata'
import type { MetaReport, MetaGroupId } from '../src/lib/image/metadata'

const load = (n: string) => new Uint8Array(readFileSync(`tests/fixtures/${n}`))

function report(fields: [MetaGroupId, string, string][]): MetaReport {
  const groups = new Map<MetaGroupId, { key: string; label: string; value: string; sensitive: boolean }[]>()
  for (const [g, key, value] of fields) {
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g)!.push({ key, label: key, value, sensitive: false })
  }
  return {
    groups: [...groups].map(([id, f]) => ({ id, title: id, fields: f })),
    byteSize: 0, fieldCount: fields.length, warnings: [],
  }
}

describe('AI software names: no false positives on ordinary names', () => {
  it('Artist "Leonardo Bianchi", Copyright "Studio Gemini", Software "Influx Photo 2.1" → no ai-software', () => {
    const meta = report([
      ['author', 'Artist', 'Leonardo Bianchi'],
      ['author', 'Copyright', 'Studio Gemini'],
      ['software', 'Software', 'Influx Photo 2.1'],
    ])
    expect(detectAiSignals(new Uint8Array(0), [], meta).map(s => s.id)).not.toContain('ai-software')
  })
  it('the same values from a real JPEG (names.jpg) → no ai-software', async () => {
    const buf = load('names.jpg')
    const meta = await readMetadata(buf)
    const author = meta.groups.find(g => g.id === 'author')!.fields.map(f => f.value).join('|')
    expect(author).toContain('Leonardo Bianchi')
    expect(author).toContain('Studio Gemini')
    expect(detectAiSignals(buf, inspect(buf).blocks, meta)).toEqual([])
  })
  it('author/caption fields are never searched, even for unambiguous names', () => {
    const meta = report([['author', 'ImageDescription', 'Ispirato a Midjourney'], ['author', 'Copyright', 'OpenAI fan club']])
    expect(detectAiSignals(new Uint8Array(0), [], meta)).toEqual([])
  })
  it.each([
    'Influx Photo 2.1', 'Leonardo Bianchi', 'Studio Gemini', 'Gemini Camera', 'Runways Ltd', 'Sorano Foto',
    'Foto dalle vacanze', 'Imagenes Editor', 'Fluxus', 'Adobe Photoshop 25.0', 'GIMP 2.10',
  ])('"%s" → no AI name', (v) => {
    expect(aiToolNames(v)).toEqual([])
  })
})

describe('AI software names: positives', () => {
  it.each([
    ['Midjourney', 'Midjourney'],
    ['Adobe Firefly', 'Adobe Firefly'],
    ['DALL·E 3', 'DALL·E'],
    ['DALL-E 2', 'DALL·E'],
    ['Stable Diffusion', 'Stable Diffusion'],
    ['Stable Diffusion WebUI', 'Stable Diffusion'],
    ['Leonardo.Ai', 'Leonardo.Ai'],
    ['Leonardo AI', 'Leonardo.Ai'],
    ['FLUX.1-dev', 'FLUX'],
    ['flux.1 [schnell]', 'FLUX'],
    ['Black Forest Labs', 'FLUX'],
    ['Google Gemini', 'Google Gemini'],
    ['Imagen 3', 'Google Imagen'],
    ['ComfyUI', 'ComfyUI'],
    ['Runway Gen-3', 'Runway'],
    ['Sora', 'Sora'],
    ['ChatGPT', 'ChatGPT / OpenAI'],
  ])('"%s" → %s', (v, name) => {
    expect(aiToolNames(v)).toContain(name)
  })
  it('software fields from the report are searched (EXIF Software, xmp CreatorTool)', () => {
    const meta = report([['software', 'Software', 'FLUX.1-dev'], ['software', 'xmp.CreatorTool', 'Leonardo.Ai']])
    const s = detectAiSignals(new Uint8Array(0), [], meta).find(x => x.id === 'ai-software')!
    expect(s.detail).toContain('FLUX')
    expect(s.detail).toContain('Leonardo.Ai')
  })
  it('XMP stEvt:softwareAgent in the raw packet is searched', () => {
    const xmp = '<x:xmpmeta><rdf:RDF><rdf:Description><xmpMM:History><rdf:Seq><rdf:li stEvt:action="created" stEvt:softwareAgent="Adobe Firefly"/></rdf:Seq></xmpMM:History></rdf:Description></rdf:RDF></x:xmpmeta>'
    const bytes = new TextEncoder().encode(xmp)
    const blocks = [{ kind: 'XMP ', label: 'XMP', offset: 0, length: bytes.length, category: 'xmp' as const }]
    const s = detectAiSignals(bytes, blocks, report([])).find(x => x.id === 'ai-software')!
    expect(s.detail).toBe('Adobe Firefly')
  })
  it('fixtures still detected: gps.jpg (Midjourney + Firefly), ai.png (Stable Diffusion)', async () => {
    const g = load('gps.jpg')
    const sg = detectAiSignals(g, inspect(g).blocks, await readMetadata(g)).find(x => x.id === 'ai-software')!
    expect(sg.detail).toMatch(/Midjourney/)
    expect(sg.detail).toMatch(/Firefly/)
    const p = load('ai.png')
    const sp = detectAiSignals(p, inspect(p).blocks, await readMetadata(p)).find(x => x.id === 'ai-software')!
    expect(sp.detail).toMatch(/Stable Diffusion/)
  })
})
