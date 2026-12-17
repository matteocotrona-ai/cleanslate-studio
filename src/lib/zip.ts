import { zipSync } from 'fflate'
import type { Zippable } from 'fflate'

export type ZipEntry = { name: string; data: Uint8Array }

/** Makes every name unique ("foto-clean.jpg", "foto-clean-2.jpg", ...), keeping the extension. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>()
  return names.map((raw) => {
    const name = raw.replace(/[\\/]/g, '_') || 'file'
    if (!seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase())
      return name
    }
    const dot = name.lastIndexOf('.')
    const base = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : ''
    for (let i = 2; ; i++) {
      const candidate = `${base}-${i}${ext}`
      if (!seen.has(candidate.toLowerCase())) {
        seen.add(candidate.toLowerCase())
        return candidate
      }
    }
  })
}

/**
 * Builds a ZIP archive. Images are already compressed, so entries are STORED (level 0):
 * no CPU wasted and the bytes inside the archive are exactly the cleaned files.
 */
export function buildZip(entries: ZipEntry[]): Uint8Array {
  const names = uniqueNames(entries.map((e) => e.name))
  const z: Zippable = {}
  entries.forEach((e, i) => {
    z[names[i]] = [e.data, { level: 0 }]
  })
  // Fixed timestamp: no capture/edit time leaks through the archive headers.
  return zipSync(z, { mtime: new Date(1980, 0, 1, 12, 0, 0) })
}
