import { describe, it, expect } from 'vitest';
import { orientationTransform, effectiveOrientation, resolveOrientation, safeCanvasSize, maxCanvasPixels, MOBILE_MAX_PIXELS, DESKTOP_MAX_PIXELS, coverScale, applyNoise, applyJitter } from '../src/lib/image/render';
import { PRESETS, clampOptions } from '../src/lib/image/presets';

const W = 40, H = 24;
const map = (m: number[], x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

describe('orientationTransform', () => {
  for (let o = 1; o <= 8; o++) {
    it(`orientation ${o}: dims and corners`, () => {
      const t = orientationTransform(o, W, H);
      const swap = o >= 5;
      expect(t.width).toBe(swap ? H : W);
      expect(t.height).toBe(swap ? W : H);
      const outCorners = new Set(['0,0', `${t.width},0`, `0,${t.height}`, `${t.width},${t.height}`]);
      const mapped = new Set(
        [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => map(t.matrix, x, y).map((v) => Math.abs(v) + 0).join(',')),
      );
      expect(mapped).toEqual(outCorners);
    });
  }
  it('orientation 6 maps top-left to top-right', () => {
    const t = orientationTransform(6, W, H);
    expect(map(t.matrix, 0, 0)).toEqual([t.width, 0]);
  });
  it('invalid → identity', () => {
    expect(orientationTransform(99, W, H).matrix).toEqual([1, 0, 0, 1, 0, 0]);
  });
});

describe('safeCanvasSize', () => {
  it('limits huge', () => {
    const r = safeCanvasSize(10000, 10000);
    expect(r.width * r.height).toBeLessThanOrEqual(40e6);
    expect(Math.abs(r.width - r.height)).toBeLessThanOrEqual(1);
    expect(r.limited).toBe(true);
  });
  it('unchanged', () => {
    expect(safeCanvasSize(4000, 3000)).toEqual({ width: 4000, height: 3000, scale: 1, limited: false });
  });
  it('caps side', () => {
    const r = safeCanvasSize(30000, 100);
    expect(r.width).toBeLessThanOrEqual(16384);
    expect(r.limited).toBe(true);
  });
});

function img(w: number, h: number, fn: (x: number, y: number) => number) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const v = fn(x, y);
    d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 200;
  }
  return d;
}

describe('applyNoise', () => {
  const w = 64, h = 32;
  const base = () => img(w, h, (x, y) => (x < 32 ? 128 : ((x + y) % 2 ? 40 : 215)));
  it('deterministic, bounded, alpha intact', () => {
    const a = base(), b = base(), orig = base();
    applyNoise(a, w, h, 2, { chroma: true, edgeAware: true, seed: 7 });
    applyNoise(b, w, h, 2, { chroma: true, edgeAware: true, seed: 7 });
    expect(a).toEqual(b);
    for (let i = 0; i < a.length; i++) {
      if (i % 4 === 3) expect(a[i]).toBe(200);
      else expect(Math.abs(a[i] - orig[i])).toBeLessThanOrEqual(Math.ceil(6));
    }
  });
  it('edgeAware: flat half less noisy', () => {
    const a = base(), orig = base();
    applyNoise(a, w, h, 3, { chroma: false, edgeAware: true, seed: 1 });
    let flat = 0, nf = 0, edge = 0, ne = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const d = Math.abs(a[i] - orig[i]);
      if (x < 30) { flat += d; nf++; } else if (x > 34) { edge += d; ne++; }
    }
    expect(flat / nf).toBeLessThan(edge / ne);
  });
  it('chroma=false → equal deltas', () => {
    const a = img(16, 16, () => 100), orig = img(16, 16, () => 100);
    applyNoise(a, 16, 16, 3, { chroma: false, edgeAware: false, seed: 3 });
    for (let i = 0; i < a.length; i += 4) {
      expect(a[i] - orig[i]).toBe(a[i + 1] - orig[i + 1]);
      expect(a[i] - orig[i]).toBe(a[i + 2] - orig[i + 2]);
    }
  });
});

describe('applyJitter', () => {
  it('bounded, alpha intact', () => {
    const a = img(32, 32, (x) => x * 5), orig = img(32, 32, (x) => x * 5);
    applyJitter(a, 32, 32, 1, 9);
    let changed = 0;
    for (let i = 0; i < a.length; i++) {
      if (i % 4 === 3) expect(a[i]).toBe(200);
      else { expect(Math.abs(a[i] - orig[i])).toBeLessThanOrEqual(2); if (a[i] !== orig[i]) changed++; }
    }
    expect(changed).toBeGreaterThan(0);
  });
});

describe('presets', () => {
  it('metadata all disabled', () => {
    const m = PRESETS.metadata;
    expect(m.resample.enabled || m.noise.enabled || m.geometry.enabled || m.jitter.enabled).toBe(false);
  });
  it('clampOptions', () => {
    const c = clampOptions({
      resample: { enabled: true, scale: 0.1 },
      noise: { enabled: true, strength: 99, chroma: true, edgeAware: true },
      geometry: { enabled: true, cropPct: 50, rotateDeg: -9 },
      jitter: { enabled: true, amount: 5 },
      quality: 2, format: 'keep',
    });
    expect(c.resample.scale).toBe(0.9);
    expect(c.noise.strength).toBe(4);
    expect(c.geometry.cropPct).toBe(2);
    expect(c.geometry.rotateDeg).toBe(-0.8);
    expect(c.jitter.amount).toBe(1);
    expect(c.quality).toBe(0.98);
  });
});

describe('effectiveOrientation', () => {
  it('uses exif unless already auto-oriented', () => {
    expect(effectiveOrientation(6, false)).toBe(6);
    expect(effectiveOrientation(6, true)).toBe(1);
    expect(effectiveOrientation(undefined, false)).toBe(1);
  });
});

describe('resolveOrientation (per decoded image)', () => {
  const header = { width: 64, height: 40 };
  it('WebP-like: browser did not rotate (decoded = header) → apply EXIF 6 even if JPEG probe says auto', () => {
    expect(resolveOrientation(6, { width: 64, height: 40 }, header, true)).toBe(6);
  });
  it('JPEG/PNG-like: browser already rotated (decoded size swapped) → nothing left to do', () => {
    expect(resolveOrientation(6, { width: 40, height: 64 }, header, false)).toBe(1);
    expect(resolveOrientation(8, { width: 40, height: 64 }, header, false)).toBe(1);
  });
  it('2–4 (no size swap) and square images fall back to the per-type probe', () => {
    expect(resolveOrientation(3, { width: 64, height: 40 }, header, true)).toBe(1);
    expect(resolveOrientation(3, { width: 64, height: 40 }, header, false)).toBe(3);
    expect(resolveOrientation(6, { width: 50, height: 50 }, { width: 50, height: 50 }, false)).toBe(6);
    expect(resolveOrientation(6, { width: 50, height: 50 }, { width: 50, height: 50 }, true)).toBe(1);
  });
  it('unknown header size or unexpected decode size → per-type probe', () => {
    expect(resolveOrientation(6, { width: 64, height: 40 }, {}, false)).toBe(6);
    expect(resolveOrientation(6, { width: 32, height: 20 }, header, true)).toBe(1);
  });
  it('no/invalid orientation → 1', () => {
    expect(resolveOrientation(undefined, { width: 64, height: 40 }, header, false)).toBe(1);
    expect(resolveOrientation(1, { width: 64, height: 40 }, header, false)).toBe(1);
    expect(resolveOrientation(42, { width: 64, height: 40 }, header, false)).toBe(1);
  });
});

describe('maxCanvasPixels', () => {
  it('caps phones/tablets at 16.7 MP, desktops at 40 MP', () => {
    expect(maxCanvasPixels({ maxTouchPoints: 5, screenWidth: 390, screenHeight: 844 })).toBe(MOBILE_MAX_PIXELS);
    expect(maxCanvasPixels({ maxTouchPoints: 5, screenWidth: 1024, screenHeight: 1366 })).toBe(MOBILE_MAX_PIXELS);
    expect(maxCanvasPixels({ maxTouchPoints: 0, screenWidth: 390, screenHeight: 844 })).toBe(DESKTOP_MAX_PIXELS);
    expect(maxCanvasPixels({ maxTouchPoints: 10, screenWidth: 2560, screenHeight: 1440 })).toBe(DESKTOP_MAX_PIXELS);
    expect(maxCanvasPixels({})).toBe(DESKTOP_MAX_PIXELS);
  });
  it('a 48 MP phone photo is reduced under the mobile budget', () => {
    const r = safeCanvasSize(8000, 6000, MOBILE_MAX_PIXELS);
    expect(r.limited).toBe(true);
    expect(r.width * r.height).toBeLessThanOrEqual(16_700_000);
  });
});

describe('coverScale', () => {
  it('no rotation → only the safety margin', () => {
    expect(coverScale(100, 80, 0)).toBeCloseTo(1.002, 6);
  });
  it('rotated frame covers the canvas with margin', () => {
    const rad = (1 * Math.PI) / 180;
    const c = coverScale(100, 80, rad);
    const cos = Math.cos(rad), sin = Math.sin(rad);
    expect(c).toBeGreaterThan(Math.max((100 * cos + 80 * sin) / 100, (100 * sin + 80 * cos) / 80));
  });
});
