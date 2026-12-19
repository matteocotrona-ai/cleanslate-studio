import type { CleanOptions } from './clean'
import type { PiiToggles } from './pii'
import type { HumanizeLevel, HumanizeRegister } from './humanize'

/** Pipeline settings that change the text result. */
export type TextRunOptions = {
  cleanOn: boolean
  cleanOpts: CleanOptions
  piiOn: boolean
  pii: PiiToggles
  humOn: boolean
  register: HumanizeRegister
  level: HumanizeLevel
  seed: number
  llmEnabled: boolean
}

/**
 * Stable key of the options of a run. Sub-options of a step that is off are left out, so changing
 * them does not mark the result as out of date.
 */
export function textRunKey(o: TextRunOptions): string {
  const sorted = <T extends object>(x: T) => Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
  return JSON.stringify({
    clean: o.cleanOn ? sorted(o.cleanOpts) : false,
    pii: o.piiOn ? sorted(o.pii) : false,
    hum: o.humOn ? { register: o.register, level: o.level, seed: o.seed } : false,
    llm: o.llmEnabled,
  })
}

export type TextStaleness = 'fresh' | 'input' | 'settings'

/**
 * Whether the shown result still matches what would be produced now. 'input' wins over
 * 'settings' when both changed.
 */
export function textStaleness(
  run: { input: string; key: string } | null,
  now: { input: string; options: TextRunOptions },
): TextStaleness {
  if (!run) return 'fresh'
  if (run.input !== now.input) return 'input'
  if (run.key !== textRunKey(now.options)) return 'settings'
  return 'fresh'
}
