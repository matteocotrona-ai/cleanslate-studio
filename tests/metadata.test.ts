import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { inspect } from '../src/lib/image/inspect'
import { strip, DEFAULT_STRIP_OPTIONS } from '../src/lib/image/strip'
import { readMetadata } from '../src/lib/image/metadata'
import type { MetaReport } from '../src/lib/image/metadata'
import { detectAiSignals } from '../src/lib/image/aiSignals'

const load = (n: string) => new Uint8Array(readFileSync(`tests/fixtures/${n}`))
const group = (r: MetaReport, id: string) => r.groups.find(g => g.id === id)
const text = (r: MetaReport, id: string) => (group(r, id)?.fields ?? []).map(f => `${f.label}: ${f.value}`).join('\n')
const ids = (s: { id: string }[]) => s.map(x => x.id)

describe('readMetadata gps.jpg', async () => {
  const buf = load('gps.jpg')
  const r = await readMetadata(buf)
  const { blocks } = inspect(buf)
  const sig = detectAiSignals(buf, blocks, r)

  it('gps + orientation', () => {
    expect(r.gps!.lat).toBeCloseTo(45.4642, 3)
    expect(r.gps!.lon).toBeCloseTo(9.19, 3)
    expect(r.gps!.alt).toBeCloseTo(120.5, 1)
    expect(r.orientation).toBe(6)
    expect(group(r, 'location')!.title).toBe('Posizione')
    expect(r.byteSize).toBe(buf.length)
  })
  it('groups', () => {
    expect(text(r, 'device')).toContain('TestCam')
    expect(text(r, 'author')).toContain('Mario Rossi')
    expect(text(r, 'author')).toContain('secret comment')
    expect(text(r, 'structure')).toContain('Ruotata 90° in senso orario')
    expect(text(r, 'time')).toContain('2024')
  })
  it('dimensions', () => {
    expect(r.width).toBeGreaterThan(0)
    expect(r.height).toBeGreaterThan(0)
    expect(text(r, 'structure')).toContain(`${r.width} × ${r.height}`)
  })
  it('ai signals', () => {
    expect(ids(sig)).toEqual(expect.arrayContaining(['c2pa', 'iptc-digital-source', 'ai-software']))
    const sw = sig.find(s => s.id === 'ai-software')!
    expect(sw.detail).toMatch(/Midjourney/)
    expect(sw.detail).toMatch(/Firefly/)
    expect(new Set(ids(sig)).size).toBe(sig.length)
  })
})

describe('other fixtures', () => {
  it('ai.png', async () => {
    const buf = load('ai.png')
    const r = await readMetadata(buf)
    const sig = detectAiSignals(buf, inspect(buf).blocks, r)
    expect(ids(sig)).toEqual(expect.arrayContaining(['sd-parameters', 'c2pa']))
    expect(sig.find(s => s.id === 'sd-parameters')!.detail).toMatch(/Stable Diffusion/)
    expect(text(r, 'software')).toContain('masterpiece, a cat')
    expect(r.width).toBe(32)
  })
  it('plain.png', async () => {
    const buf = load('plain.png')
    const r = await readMetadata(buf)
    expect(detectAiSignals(buf, inspect(buf).blocks, r)).toEqual([])
    expect(r.gps).toBeUndefined()
    expect(r.fieldCount).toBeLessThan(10)
  })
  it('meta.webp and orient6.jpg do not throw', async () => {
    const w = await readMetadata(load('meta.webp'))
    expect(w.width).toBeGreaterThan(0)
    expect(text(w, 'device')).toContain('TestCam')
    expect(w.warnings).toEqual([])
    expect((await readMetadata(load('orient6.jpg'))).orientation).toBe(6)
  })
  it('stripped gps.jpg is clean, keeps orientation', async () => {
    const out = strip(load('gps.jpg'), DEFAULT_STRIP_OPTIONS).bytes
    const r = await readMetadata(out)
    expect(r.gps).toBeUndefined()
    expect(r.orientation).toBe(6)
    expect(detectAiSignals(out, inspect(out).blocks, r)).toEqual([])
  })
  it('corrupt EXIF resolves with warnings', async () => {
    const buf = load('gps.jpg').slice()
    const ex = inspect(buf).blocks.find(b => b.category === 'exif')!
    buf.fill(0, ex.offset + 10, ex.offset + ex.length)
    const r = await readMetadata(buf)
    expect(r.byteSize).toBe(buf.length)
    expect(r.warnings.length).toBeGreaterThan(0)
    expect(r.gps).toBeUndefined()
  })
  it('garbage input does not throw', async () => {
    const r = await readMetadata(new Uint8Array([1, 2, 3]))
    expect(r.warnings.length).toBeGreaterThan(0)
  })
})
