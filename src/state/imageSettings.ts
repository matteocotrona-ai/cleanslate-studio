import { clampOptions, PRESETS } from '../lib/image/presets'
import type { PixelOptions, PresetId } from '../lib/image/presets'
import { readStored, writeStored } from './storage'

export type ImageSettings = {
  /** Lossless metadata removal only (default). Off = canvas re-encode with anti-recognition options. */
  pixelIntact: boolean
  keepOrientation: boolean
  keepICC: boolean
  /** Download as foto-pulita-<n>.<ext> instead of the original base name (which often holds the date). */
  neutralName: boolean
  preset: PresetId | 'custom'
  pixel: PixelOptions
}

export const DEFAULT_IMAGE_SETTINGS: ImageSettings = {
  pixelIntact: true,
  keepOrientation: true,
  keepICC: false,
  neutralName: false,
  // When Pixel intatti is turned off, start gently: 'light' keeps the default quality 0.92.
  preset: 'light',
  pixel: PRESETS.light,
}

const KEY = 'cleanslate.imageSettings.v1'
const FORMATS = new Set(['keep', 'jpeg', 'png', 'webp'])
const PRESET_IDS = new Set(['metadata', 'light', 'balanced', 'max', 'custom'])

/** Reads persisted settings, ignoring anything malformed. */
export function loadImageSettings(): ImageSettings {
  const raw = readStored(KEY)
  if (!raw) return DEFAULT_IMAGE_SETTINGS
  try {
    const p = JSON.parse(raw) as Partial<ImageSettings>
    const d = DEFAULT_IMAGE_SETTINGS
    const px = (p.pixel ?? {}) as Partial<PixelOptions>
    const pixel = clampOptions({
      resample: { ...d.pixel.resample, ...px.resample },
      noise: { ...d.pixel.noise, ...px.noise },
      geometry: { ...d.pixel.geometry, ...px.geometry },
      jitter: { ...d.pixel.jitter, ...px.jitter },
      quality: typeof px.quality === 'number' ? px.quality : d.pixel.quality,
      format: FORMATS.has(px.format as string) ? (px.format as PixelOptions['format']) : d.pixel.format,
    })
    return {
      pixelIntact: typeof p.pixelIntact === 'boolean' ? p.pixelIntact : d.pixelIntact,
      keepOrientation: typeof p.keepOrientation === 'boolean' ? p.keepOrientation : d.keepOrientation,
      keepICC: typeof p.keepICC === 'boolean' ? p.keepICC : d.keepICC,
      neutralName: typeof p.neutralName === 'boolean' ? p.neutralName : d.neutralName,
      preset: PRESET_IDS.has(p.preset as string) ? (p.preset as ImageSettings['preset']) : d.preset,
      pixel,
    }
  } catch {
    return DEFAULT_IMAGE_SETTINGS
  }
}

export function saveImageSettings(s: ImageSettings): void {
  writeStored(KEY, JSON.stringify(s))
}

/**
 * Identifies the settings that change the output file. Options that do not apply in a mode are
 * left out, so toggling them does not mark a result as out of date. The file name (neutralName) is
 * applied when downloading, so it is not part of the key either.
 */
export function settingsKey(s: ImageSettings, format?: string): string {
  const lossless = s.pixelIntact && format !== 'heic'
  if (lossless) return JSON.stringify({ m: 'lossless', o: s.keepOrientation, icc: s.keepICC })
  if (s.pixelIntact) return JSON.stringify({ m: 'heic', icc: s.keepICC })
  return JSON.stringify({ m: 'render', icc: s.keepICC, p: s.pixel })
}
