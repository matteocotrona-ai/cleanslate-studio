import { describe, it, expect } from 'vitest'
import { textRunKey, textStaleness } from '../src/lib/text/runState'
import type { TextRunOptions } from '../src/lib/text/runState'
import { DEFAULT_CLEAN_OPTIONS } from '../src/lib/text/clean'
import { DEFAULT_PII_TOGGLES } from '../src/lib/text/pii'

const base: TextRunOptions = {
  cleanOn: true, cleanOpts: DEFAULT_CLEAN_OPTIONS, piiOn: false, pii: DEFAULT_PII_TOGGLES,
  humOn: true, register: 'natural', level: 'conservative', seed: 1, llmEnabled: false,
}
const run = (o: TextRunOptions, input = 'testo') => ({ input, key: textRunKey(o) })

describe('text result staleness', () => {
  it('same input and options → fresh', () => {
    expect(textStaleness(run(base), { input: 'testo', options: { ...base } })).toBe('fresh')
    expect(textStaleness(null, { input: 'x', options: base })).toBe('fresh')
  })
  it('turning PII on after a run → settings changed (output may still contain e-mails)', () => {
    expect(textStaleness(run(base), { input: 'testo', options: { ...base, piiOn: true } })).toBe('settings')
  })
  it.each([
    ['cleanOn', { cleanOn: false }],
    ['cleanOpts', { cleanOpts: { ...DEFAULT_CLEAN_OPTIONS, removeEmoji: !DEFAULT_CLEAN_OPTIONS.removeEmoji } }],
    ['humOn', { humOn: false }],
    ['register', { register: 'direct' }],
    ['level', { level: 'strong' }],
    ['seed', { seed: 2 }],
    ['llm', { llmEnabled: true }],
  ] as [string, Partial<TextRunOptions>][])('%s change → settings', (_n, patch) => {
    expect(textStaleness(run(base), { input: 'testo', options: { ...base, ...patch } })).toBe('settings')
  })
  it('PII sub-toggles count only while PII is on', () => {
    const on = { ...base, piiOn: true }
    expect(textStaleness(run(on), { input: 'testo', options: { ...on, pii: { ...on.pii, name: true } } })).toBe('settings')
    expect(textStaleness(run(base), { input: 'testo', options: { ...base, pii: { ...base.pii, name: true } } })).toBe('fresh')
  })
  it('input change wins', () => {
    expect(textStaleness(run(base), { input: 'altro', options: { ...base, piiOn: true } })).toBe('input')
  })
})
