import { describe, it, expect, vi } from 'vitest'
import {
  classifyHeicError, HeicError, HEIC_CORRUPT_MESSAGE, HEIC_ENVIRONMENT_MESSAGE, HEIC_TIMEOUT_MESSAGE, HEIC_TIMEOUT_MS,
  withTimeout, workerErrorKind,
} from '../src/lib/image/heic'

describe('HEIC conversion errors', () => {
  it('the timeout is 60 s and rejects with the timeout message', async () => {
    expect(HEIC_TIMEOUT_MS).toBe(60_000)
    vi.useFakeTimers()
    try {
      const p = withTimeout(new Promise(() => {}), HEIC_TIMEOUT_MS)
      const check = expect(p).rejects.toThrow(HEIC_TIMEOUT_MESSAGE)
      await vi.advanceTimersByTimeAsync(60_000)
      await check
    } finally {
      vi.useRealTimers()
    }
  })
  it('withTimeout passes values and errors through', async () => {
    await expect(withTimeout(Promise.resolve(7), 1000)).resolves.toBe(7)
    await expect(withTimeout(Promise.reject(new Error('x')), 1000)).rejects.toThrow('x')
  })
  it('libheif refusals are the file', () => {
    expect(classifyHeicError({ code: 2, message: 'ERR_LIBHEIF format not supported' })).toBe('corrupt')
    expect(classifyHeicError({ code: 0, message: 'abort(17) at Error' })).toBe('corrupt')
    expect(classifyHeicError('ERR_LIBHEIF format not supported')).toBe('corrupt')
  })
  it('blocked workers, CSP and failed module loads are the environment', () => {
    expect(classifyHeicError(Object.assign(new Error('blocked'), { name: 'SecurityError' }))).toBe('environment')
    expect(classifyHeicError(new Error("Failed to construct 'Worker': Access to the script at 'blob:x' is denied by the document's Content Security Policy."))).toBe('environment')
    expect(classifyHeicError(new TypeError('Failed to fetch dynamically imported module: /assets/heic2any.js'))).toBe('environment')
    expect(classifyHeicError({ code: 5, message: 'ERR_CANVAS Error on converting imagedata to blob' })).toBe('environment')
  })
  it('worker error events: bare event = start-up failure, message = crash while decoding', () => {
    expect(workerErrorKind({})).toBe('environment')
    expect(workerErrorKind({ message: '' })).toBe('environment')
    expect(workerErrorKind({ message: 'Uncaught RuntimeError: memory access out of bounds' })).toBe('corrupt')
  })
  it('three distinct Italian messages', () => {
    expect(new HeicError('timeout').message).toBe(HEIC_TIMEOUT_MESSAGE)
    expect(new HeicError('environment').message).toBe(HEIC_ENVIRONMENT_MESSAGE)
    expect(new HeicError('corrupt').message).toBe(HEIC_CORRUPT_MESSAGE)
    expect(new Set([HEIC_TIMEOUT_MESSAGE, HEIC_ENVIRONMENT_MESSAGE, HEIC_CORRUPT_MESSAGE]).size).toBe(3)
    expect(HEIC_TIMEOUT_MESSAGE).toMatch(/60 secondi/)
    expect(HEIC_ENVIRONMENT_MESSAGE).toMatch(/bloccato/)
    expect(HEIC_CORRUPT_MESSAGE).toMatch(/danneggiato/)
  })
})
