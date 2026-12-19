import { afterEach, describe, expect, it, vi } from 'vitest'
import { _resetSaveFileCache, saveFile, SaveError } from '../src/lib/saveFile'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  _resetSaveFileCache()
})

describe('saveFile with the platform downloads capability', () => {
  it('saves through claude.use("downloads")', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const use = vi.fn().mockResolvedValue({ save })
    vi.stubGlobal('window', { claude: { use } })
    expect(await saveFile('a-clean.jpg', new Uint8Array([1, 2]))).toBe('saved')
    expect(use).toHaveBeenCalledWith('downloads')
    expect(save).toHaveBeenCalledWith({ filename: 'a-clean.jpg', data: new Uint8Array([1, 2]) })
    await saveFile('b.txt', 'x')
    expect(use).toHaveBeenCalledTimes(1) // cached
  })

  it('maps rejection codes', async () => {
    const save = vi.fn()
      .mockRejectedValueOnce({ code: 'declined', message: 'no' })
      .mockRejectedValueOnce({ code: 'rate_limited', message: 'slow down' })
      .mockRejectedValueOnce({ code: 'rejected_extension', message: 'nope' })
    vi.stubGlobal('window', { claude: { use: () => Promise.resolve({ save }) } })
    expect(await saveFile('a.txt', 'x')).toBe('declined')
    await expect(saveFile('a.txt', 'x')).rejects.toThrow(/Attendi e riprova/)
    await expect(saveFile('a.heic', 'x')).rejects.toBeInstanceOf(SaveError)
  })
})

describe('saveFile fallback', () => {
  it('uses an <a download> when window.claude is absent', async () => {
    const click = vi.fn()
    const a: Record<string, unknown> = { click, remove: vi.fn(), style: {} }
    vi.stubGlobal('window', {})
    vi.stubGlobal('document', { createElement: () => a, body: { appendChild: vi.fn() } })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    expect(await saveFile('notes.md', '# hi')).toBe('fallback')
    expect(a.download).toBe('notes.md')
    expect(click).toHaveBeenCalled()
  })

  it('falls back when claude.use resolves null', async () => {
    const a: Record<string, unknown> = { click: vi.fn(), remove: vi.fn(), style: {} }
    vi.stubGlobal('window', { claude: { use: () => Promise.resolve(null) } })
    vi.stubGlobal('document', { createElement: () => a, body: { appendChild: vi.fn() } })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:y')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    expect(await saveFile('x.zip', new Uint8Array([0]))).toBe('fallback')
  })
})

describe('saveFile capability timeout', () => {
  it('throws "unavailable" inside the artifact instead of a blocked <a download>', async () => {
    vi.useFakeTimers()
    try {
      const createElement = vi.fn()
      vi.stubGlobal('window', { claude: { use: () => new Promise(() => {}) } })
      vi.stubGlobal('document', { createElement, body: { appendChild: vi.fn() } })
      const p = saveFile('a-clean.jpg', new Uint8Array([1]))
      const assertion = expect(p).rejects.toMatchObject({ code: 'unavailable', message: expect.stringMatching(/riprova/) })
      await vi.advanceTimersByTimeAsync(4000)
      await assertion
      expect(createElement).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('retries the capability after a timeout', async () => {
    vi.useFakeTimers()
    try {
      const save = vi.fn().mockResolvedValue(undefined)
      const use = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockResolvedValue({ save })
      vi.stubGlobal('window', { claude: { use } })
      const first = saveFile('a.txt', 'x').catch((e) => e)
      await vi.advanceTimersByTimeAsync(4000)
      expect(await first).toBeInstanceOf(SaveError)
      expect(await saveFile('a.txt', 'x')).toBe('saved')
      expect(use).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})
