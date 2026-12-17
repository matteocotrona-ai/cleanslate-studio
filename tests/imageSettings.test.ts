import { describe, expect, it } from 'vitest'
import { DEFAULT_IMAGE_SETTINGS, settingsKey } from '../src/state/imageSettings'
import { PRESETS } from '../src/lib/image/presets'

const base = DEFAULT_IMAGE_SETTINGS

describe('image settings', () => {
  it('defaults: Pixel intatti on, light preset at quality 0.92', () => {
    expect(base.pixelIntact).toBe(true)
    expect(base.preset).toBe('light')
    expect(base.pixel.quality).toBe(0.92)
  })

  it('settingsKey changes when the mode or an applied option changes', () => {
    const k = settingsKey(base, 'jpeg')
    expect(settingsKey({ ...base }, 'jpeg')).toBe(k)
    expect(settingsKey({ ...base, pixelIntact: false }, 'jpeg')).not.toBe(k)
    expect(settingsKey({ ...base, keepICC: true }, 'jpeg')).not.toBe(k)
    expect(settingsKey({ ...base, keepOrientation: false }, 'jpeg')).not.toBe(k)
    const off = { ...base, pixelIntact: false }
    expect(settingsKey({ ...off, pixel: PRESETS.max }, 'jpeg')).not.toBe(settingsKey(off, 'jpeg'))
  })

  it('ignores options that do not apply to the mode', () => {
    // Anti-recognition options are irrelevant while Pixel intatti is on...
    expect(settingsKey({ ...base, pixel: PRESETS.max, preset: 'max' }, 'png')).toBe(settingsKey(base, 'png'))
    // ...and orientation is irrelevant once pixels are redrawn upright.
    const off = { ...base, pixelIntact: false }
    expect(settingsKey({ ...off, keepOrientation: false }, 'jpeg')).toBe(settingsKey(off, 'jpeg'))
    // HEIC is always converted: keepOrientation does not apply.
    expect(settingsKey({ ...base, keepOrientation: false }, 'heic')).toBe(settingsKey(base, 'heic'))
  })

  it('"Nome file neutro" is off by default and does not mark results as out of date', () => {
    expect(base.neutralName).toBe(false)
    expect(settingsKey({ ...base, neutralName: true }, 'jpeg')).toBe(settingsKey(base, 'jpeg'))
  })
})
