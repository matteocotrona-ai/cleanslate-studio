import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { buildZip, uniqueNames } from '../src/lib/zip'

const load = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)))

describe('zip', () => {
  it('round-trips the exact bytes of every entry', () => {
    const a = load('gps.jpg')
    const b = load('ai.png')
    const zip = buildZip([
      { name: 'gps-clean.jpg', data: a },
      { name: 'ai-clean.png', data: b },
    ])
    const out = unzipSync(zip)
    expect(Object.keys(out).sort()).toEqual(['ai-clean.png', 'gps-clean.jpg'])
    expect(out['gps-clean.jpg']).toEqual(a)
    expect(out['ai-clean.png']).toEqual(b)
  })

  it('stores entries without compression', () => {
    const data = new Uint8Array(4096) // highly compressible
    const zip = buildZip([{ name: 'z.bin', data }])
    expect(zip.length).toBeGreaterThan(4096)
  })

  it('deduplicates names, keeping the extension', () => {
    expect(uniqueNames(['a-clean.jpg', 'a-clean.jpg', 'A-clean.jpg', 'b.png'])).toEqual([
      'a-clean.jpg',
      'a-clean-2.jpg',
      'A-clean-3.jpg',
      'b.png',
    ])
    const out = unzipSync(buildZip([
      { name: 'x.jpg', data: new Uint8Array([1]) },
      { name: 'x.jpg', data: new Uint8Array([2]) },
    ]))
    expect(out['x.jpg']).toEqual(new Uint8Array([1]))
    expect(out['x-2.jpg']).toEqual(new Uint8Array([2]))
  })

  it('replaces path separators so entries cannot escape the folder', () => {
    expect(uniqueNames(['../evil.jpg'])).toEqual(['.._evil.jpg'])
  })
})
