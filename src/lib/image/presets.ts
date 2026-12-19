export type PixelOptions = {
  resample: { enabled: boolean; scale: number };
  noise: { enabled: boolean; strength: number; chroma: boolean; edgeAware: boolean };
  geometry: { enabled: boolean; cropPct: number; rotateDeg: number };
  jitter: { enabled: boolean; amount: number };
  quality: number;
  format: 'keep' | 'jpeg' | 'png' | 'webp';
};

export type PresetId = 'metadata' | 'light' | 'balanced' | 'max';

const off = {
  resample: { enabled: false, scale: 1 },
  noise: { enabled: false, strength: 0.5, chroma: false, edgeAware: false },
  geometry: { enabled: false, cropPct: 0.2, rotateDeg: 0 },
  jitter: { enabled: false, amount: 0 },
};

export const PRESETS: Record<PresetId, PixelOptions> = {
  metadata: { ...off, quality: 0.92, format: 'keep' },
  light: {
    resample: { enabled: true, scale: 0.98 },
    noise: { enabled: true, strength: 1, chroma: false, edgeAware: true },
    geometry: { enabled: true, cropPct: 0.3, rotateDeg: 0 },
    jitter: { enabled: false, amount: 0 },
    quality: 0.92,
    format: 'keep',
  },
  balanced: {
    resample: { enabled: true, scale: 0.97 },
    noise: { enabled: true, strength: 2, chroma: true, edgeAware: true },
    geometry: { enabled: true, cropPct: 0.8, rotateDeg: 0.3 },
    jitter: { enabled: true, amount: 0.35 },
    quality: 0.9,
    format: 'keep',
  },
  max: {
    resample: { enabled: true, scale: 0.95 },
    noise: { enabled: true, strength: 3.5, chroma: true, edgeAware: true },
    geometry: { enabled: true, cropPct: 1.6, rotateDeg: 0.7 },
    jitter: { enabled: true, amount: 0.7 },
    quality: 0.88,
    format: 'keep',
  },
};

export const PRESET_LABELS: Record<PresetId, string> = {
  metadata: 'Solo metadati (ricodifica)',
  light: 'Leggero',
  balanced: 'Bilanciato',
  max: 'Massimo',
};

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

export function clampOptions(o: PixelOptions): PixelOptions {
  return {
    resample: { ...o.resample, scale: clamp(o.resample.scale, 0.9, 1) },
    noise: { ...o.noise, strength: clamp(o.noise.strength, 0.5, 4) },
    geometry: {
      ...o.geometry,
      cropPct: clamp(o.geometry.cropPct, 0.2, 2),
      rotateDeg: clamp(o.geometry.rotateDeg, -0.8, 0.8),
    },
    jitter: { ...o.jitter, amount: clamp(o.jitter.amount, 0, 1) },
    quality: clamp(o.quality, 0.75, 0.98),
    format: o.format,
  };
}
