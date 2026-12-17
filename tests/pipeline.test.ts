import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  analyzeImage, cleanFileName, cleanLossless, countByCategory, fieldGone, finishEncoded,
  formatGps, osmUrl, privateFieldCount, UNSUPPORTED_MESSAGE,
} from '../src/lib/image/pipeline'
import { DEFAULT_STRIP_OPTIONS } from '../src/lib/image/strip'

const load = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)))

describe('image pipeline', () => {
  it('analyses gps.jpg: GPS and C2PA signal', async () => {
    const a = await analyzeImage(load('gps.jpg'))
    expect(a.format).toBe('jpeg')
    expect(a.meta.gps).toBeDefined()
    expect(a.signals.map((s) => s.id)).toContain('c2pa')
  })

  it('rejects unknown bytes with the Italian message', async () => {
    await expect(analyzeImage(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).rejects.toThrow(UNSUPPORTED_MESSAGE)
  })

  for (const f of ['gps.jpg', 'ai.png', 'meta.webp', 'orient6.jpg']) {
    it(`cleans ${f} losslessly and verifies it`, async () => {
      const src = load(f)
      const before = await analyzeImage(src)
      const out = await cleanLossless(src, DEFAULT_STRIP_OPTIONS)
      expect(out.verify.ok).toBe(true)
      expect(out.pixelsIdentical).toBe(true)
      expect(out.signalsAfter).toEqual([])
      expect(out.metaAfter.gps).toBeUndefined()
      expect(privateFieldCount(out.metaAfter)).toBeLessThan(privateFieldCount(before.meta) || 1)
      const c = countByCategory(out.blocksAfter)
      expect(c.xmp + c.iptc + c.c2pa + c.text + c.comment).toBe(0)
    })
  }

  it('keeps only the orientation for orient6.jpg', async () => {
    const out = await cleanLossless(load('orient6.jpg'), DEFAULT_STRIP_OPTIONS)
    expect(out.metaAfter.orientation).toBe(6)
  })

  it('finishEncoded never keeps orientation and reports re-encoded pixels', async () => {
    const out = await finishEncoded(load('orient6.jpg'), DEFAULT_STRIP_OPTIONS)
    expect(out.pixelsIdentical).toBeNull()
    expect(countByCategory(out.blocksAfter).exif).toBe(0)
  })

  it('marks removed fields', async () => {
    const src = load('gps.jpg')
    const before = await analyzeImage(src)
    const out = await cleanLossless(src, DEFAULT_STRIP_OPTIONS)
    const lat = before.meta.groups.flatMap((g) => g.fields).find((f) => f.key === 'gps.lat')!
    expect(fieldGone(lat.key, lat.value, out.metaAfter)).toBe(true)
    expect(fieldGone(lat.key, lat.value, undefined)).toBe(false)
  })
})

describe('names and coordinates', () => {
  it('builds clean file names', () => {
    expect(cleanFileName('IMG_1234.JPG', 'image/jpeg')).toBe('IMG_1234-clean.JPG')
    expect(cleanFileName('a.jpeg', 'image/jpeg')).toBe('a-clean.jpeg')
    expect(cleanFileName('foto.heic', 'image/jpeg')).toBe('foto-clean.jpg')
    expect(cleanFileName('x.png', 'image/webp')).toBe('x-clean.webp')
    expect(cleanFileName('noext', 'image/png')).toBe('noext-clean.png')
    expect(cleanFileName('.hidden', 'image/png')).toBe('.hidden-clean.png')
  })

  it('formats GPS as decimal and DMS', () => {
    const g = formatGps(45.4642, -9.19)
    expect(g.decimal).toBe('45.464200, -9.190000')
    expect(g.dms).toBe('45°27′51.1″ N, 9°11′24.0″ O')
    expect(osmUrl(45.4642, 9.19)).toBe(
      'https://www.openstreetmap.org/?mlat=45.464200&mlon=9.190000#map=16/45.464200/9.190000',
    )
  })
})
