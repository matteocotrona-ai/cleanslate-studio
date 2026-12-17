import type { PixelOptions } from './presets';
import { clampOptions } from './presets';

type Matrix = [number, number, number, number, number, number];

/** Canvas setTransform values that draw the raw decoded image upright for EXIF orientation 1..8. */
export function orientationTransform(
  o: number,
  w: number,
  h: number,
): { width: number; height: number; matrix: Matrix } {
  switch (o) {
    case 2: return { width: w, height: h, matrix: [-1, 0, 0, 1, w, 0] };
    case 3: return { width: w, height: h, matrix: [-1, 0, 0, -1, w, h] };
    case 4: return { width: w, height: h, matrix: [1, 0, 0, -1, 0, h] };
    case 5: return { width: h, height: w, matrix: [0, 1, 1, 0, 0, 0] };
    case 6: return { width: h, height: w, matrix: [0, 1, -1, 0, h, 0] };
    case 7: return { width: h, height: w, matrix: [0, -1, -1, 0, h, w] };
    case 8: return { width: h, height: w, matrix: [0, -1, 1, 0, 0, w] };
    default: return { width: w, height: h, matrix: [1, 0, 0, 1, 0, 0] };
  }
}

const MAX_SIDE = 16384;

export function safeCanvasSize(
  w: number,
  h: number,
  maxPixels = 40_000_000,
): { width: number; height: number; scale: number; limited: boolean } {
  let scale = 1;
  if (w * h > maxPixels) scale = Math.min(scale, Math.sqrt(maxPixels / (w * h)));
  if (w > MAX_SIDE) scale = Math.min(scale, MAX_SIDE / w);
  if (h > MAX_SIDE) scale = Math.min(scale, MAX_SIDE / h);
  if (scale >= 1) return { width: w, height: h, scale: 1, limited: false };
  let width = Math.max(1, Math.floor(w * scale));
  let height = Math.max(1, Math.floor(h * scale));
  while (width * height > maxPixels) { // guard against rounding
    scale *= 0.999;
    width = Math.max(1, Math.floor(w * scale));
    height = Math.max(1, Math.floor(h * scale));
  }
  return { width, height, scale, limited: true };
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rnd: () => number): number {
  const u = Math.max(rnd(), 1e-12);
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function applyNoise(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  strength: number,
  opts: { chroma: boolean; edgeAware: boolean; seed: number },
): void {
  const rnd = mulberry32(opts.seed);
  const limit = Math.ceil(3 * strength);
  const clampD = (d: number) => Math.max(-limit, Math.min(limit, d));
  let luma: Float32Array | null = null;
  if (opts.edgeAware) {
    luma = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      luma[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let amp = 1;
      if (luma) {
        const x0 = Math.max(0, x - 1), x1 = Math.min(w - 1, x + 1);
        const y0 = Math.max(0, y - 1), y1 = Math.min(h - 1, y + 1);
        const gx = luma[y * w + x1] - luma[y * w + x0];
        const gy = luma[y1 * w + x] - luma[y0 * w + x];
        const g = Math.min(1, Math.hypot(gx, gy) / 64);
        amp = 0.35 + 0.65 * g;
      }
      const i = (y * w + x) * 4;
      if (opts.chroma) {
        for (let c = 0; c < 3; c++) {
          data[i + c] = Math.round(data[i + c] + clampD(gaussian(rnd) * strength * amp));
        }
      } else {
        const d = Math.round(clampD(gaussian(rnd) * strength * amp));
        data[i] += d; data[i + 1] += d; data[i + 2] += d;
      }
    }
  }
}

export function applyJitter(data: Uint8ClampedArray, w: number, h: number, amount: number, seed: number): void {
  const rnd = mulberry32(seed);
  const B = 8;
  const amp = 1.5 * amount;
  for (let by = 0; by < h; by += B) {
    for (let bx = 0; bx < w; bx += B) {
      const fx = 0.3 + rnd() * 1.2, fy = 0.3 + rnd() * 1.2;
      const px = rnd() * 2 * Math.PI, py = rnd() * 2 * Math.PI;
      for (let y = by; y < Math.min(h, by + B); y++) {
        for (let x = bx; x < Math.min(w, bx + B); x++) {
          const d = Math.round(amp * 0.5 * (Math.sin(fx * (x - bx) + px) + Math.sin(fy * (y - by) + py)));
          if (d === 0) continue;
          const i = (y * w + x) * 4;
          data[i] += d; data[i + 1] += d; data[i + 2] += d;
        }
      }
    }
  }
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function ctxOf(c: AnyCanvas): Ctx2D {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as Ctx2D | null;
  if (!ctx) throw new Error('Impossibile creare il contesto canvas.');
  return ctx;
}

export function effectiveOrientation(exif: number | undefined, autoOriented: boolean): number {
  return autoOriented ? 1 : exif ?? 1;
}

/**
 * Orientation still to apply to one decoded image. For 5–8 the decoded size tells whether the browser
 * already rotated it (width/height swapped against the file header); otherwise (2–4, square images,
 * unknown header size) fall back to what the browser does for this file type (`typeAutoOriented`).
 */
export function resolveOrientation(
  exif: number | undefined,
  decoded: { width: number; height: number },
  header: { width?: number; height?: number },
  typeAutoOriented: boolean,
): number {
  const o = exif ?? 1;
  if (o < 2 || o > 8) return 1;
  const hw = header.width, hh = header.height;
  if (o >= 5 && hw && hh && hw !== hh) {
    if (decoded.width === hw && decoded.height === hh) return o;
    if (decoded.width === hh && decoded.height === hw) return 1;
  }
  return effectiveOrientation(o, typeAutoOriented);
}

/** 2x1 images with EXIF orientation 6: they decode 2 wide if the tag is ignored, 1 wide if applied. */
const ORIENTATION_PROBES: Record<string, string> = {
  'image/jpeg':
    '/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDwKiiivzI/uM//2Q==',
  'image/png':
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAGmVYSWZNTQAqAAAACAABARIAAwAAAAEABgAAAAAAANZnS2kAAAAPSURBVHicY/zPwMDAwAAABggBActHdnUAAAAASUVORK5CYII=',
  'image/webp':
    'UklGRlAAAABXRUJQVlA4WAoAAAAIAAAAAQAAAAAAVlA4TA8AAAAvAQAAAAcQ/Y/+ByKi/wEARVhJRhoAAABNTQAqAAAACAABARIAAwAAAAEABgAAAAAAAA==',
};

const autoOrientedByType = new Map<string, Promise<boolean>>();
/**
 * Whether this browser applies the EXIF rotation of `mime` files even with imageOrientation:'none'
 * (current Chromium does for JPEG and PNG, not for WebP). Probed once per type, so the orientation
 * is applied exactly once.
 */
function probeTypeAutoOriented(mime: string): Promise<boolean> {
  const b64 = ORIENTATION_PROBES[mime];
  if (!b64) return Promise.resolve(false);
  let p = autoOrientedByType.get(mime);
  if (!p) {
    p = (async () => {
      try {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: mime }), { imageOrientation: 'none' });
        const applied = bmp.width === 1;
        bmp.close();
        return applied;
      } catch {
        return false;
      }
    })();
    autoOrientedByType.set(mime, p);
  }
  return p;
}

async function decode(
  source: Blob,
  mime: string,
): Promise<{ img: CanvasImageSource; width: number; height: number; autoOriented: boolean; close: () => void }> {
  let first: unknown;
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(source, { imageOrientation: 'none' });
      return { img: bmp, width: bmp.width, height: bmp.height, autoOriented: await probeTypeAutoOriented(mime), close: () => bmp.close() };
    } catch (e) {
      first = e;
    }
  }
  const url = URL.createObjectURL(source);
  try {
    const el = new Image();
    await new Promise<void>((res, rej) => {
      el.onload = () => res();
      el.onerror = () => rej(new Error('Errore di caricamento immagine.'));
      el.src = url;
    });
    // Detached images cannot be told 'none'; modern engines apply EXIF by default (from-image).
    const autoOriented =
      typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('image-orientation', 'from-image');
    return {
      img: el, width: el.naturalWidth, height: el.naturalHeight, autoOriented,
      close: () => { el.removeAttribute('src'); },
    };
  } catch (e) {
    const err = new Error("Impossibile decodificare l'immagine: file corrotto o formato non supportato dal browser");
    (err as Error & { cause?: unknown }).cause = first ?? e;
    throw err;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Pixel budget for the canvas: phones and small tablets get less memory per tab. */
export const MOBILE_MAX_PIXELS = 16_700_000;
export const DESKTOP_MAX_PIXELS = 40_000_000;
export function maxCanvasPixels(env: { maxTouchPoints?: number; screenWidth?: number; screenHeight?: number }): number {
  const touch = (env.maxTouchPoints ?? 0) > 0;
  const short = Math.min(env.screenWidth ?? Infinity, env.screenHeight ?? Infinity);
  return touch && short <= 1024 ? MOBILE_MAX_PIXELS : DESKTOP_MAX_PIXELS;
}

function currentMaxPixels(): number {
  if (typeof navigator === 'undefined' || typeof screen === 'undefined') return DESKTOP_MAX_PIXELS;
  return maxCanvasPixels({ maxTouchPoints: navigator.maxTouchPoints, screenWidth: screen.width, screenHeight: screen.height });
}

/** Frees the backing store of a canvas that is no longer needed (browsers keep it until GC otherwise). */
function release(c: AnyCanvas | null | undefined): void {
  if (!c) return;
  try {
    c.width = 0;
    c.height = 0;
  } catch { /* ignore */ }
}

const MAY_HAVE_ALPHA = (mime: string) => mime !== 'image/jpeg';

/** Scale that makes a rotated, cropped frame cover the whole canvas (with a small safety margin). */
export function coverScale(sw: number, sh: number, rad: number): number {
  const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
  return Math.max((sw * cos + sh * sin) / sw, (sw * sin + sh * cos) / sh) * 1.002;
}

function toBlob(c: AnyCanvas, mime: string, quality: number): Promise<Blob | null> {
  if ('convertToBlob' in c) return c.convertToBlob({ type: mime, quality }).catch(() => null);
  return new Promise((res) => (c as HTMLCanvasElement).toBlob(res, mime, quality));
}

export async function renderClean(
  source: Blob,
  options: PixelOptions,
  info: { orientation?: number; mime: string; width?: number; height?: number },
): Promise<{ blob: Blob; width: number; height: number; warnings: string[] }> {
  const opts = clampOptions(options);
  const warnings: string[] = [];
  let mime: string;
  if (opts.format === 'keep') {
    mime = ['image/jpeg', 'image/png', 'image/webp'].includes(info.mime) ? info.mime : 'image/jpeg';
  } else {
    mime = `image/${opts.format}`;
  }
  // JPEG has no alpha: transparent areas would turn black, so paint them white first.
  const flatten = mime === 'image/jpeg' && MAY_HAVE_ALPHA(info.mime);
  const dec = await decode(source, info.mime);
  let work: AnyCanvas | null = null;
  try {
    const orientation = resolveOrientation(
      info.orientation, { width: dec.width, height: dec.height }, { width: info.width, height: info.height }, dec.autoOriented,
    );
    const ot = orientationTransform(orientation, dec.width, dec.height);
    const size = safeCanvasSize(ot.width, ot.height, currentMaxPixels());
    if (size.limited) {
      warnings.push(`Immagine molto grande: ridimensionata a ${size.width}×${size.height} px per sicurezza.`);
    }
    const { width, height } = size;

    // 1) upright image at target size
    work = makeCanvas(width, height);
    let ctx = ctxOf(work);
    if (flatten) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.imageSmoothingQuality = 'high';
    const s = size.scale;
    const m = ot.matrix;
    ctx.setTransform(m[0] * s, m[1] * s, m[2] * s, m[3] * s, m[4] * s, m[5] * s);
    ctx.drawImage(dec.img, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    dec.close(); // the decoded bitmap is no longer needed

    // 2) geometry: crop from each edge + rotate around centre, scaled to avoid empty corners
    if (opts.geometry.enabled) {
      const crop = opts.geometry.cropPct / 100;
      const rad = (opts.geometry.rotateDeg * Math.PI) / 180;
      const sw = width * (1 - 2 * crop), sh = height * (1 - 2 * crop);
      const cover = coverScale(sw, sh, rad);
      const next = makeCanvas(width, height);
      const c2 = ctxOf(next);
      if (flatten) {
        c2.fillStyle = '#ffffff';
        c2.fillRect(0, 0, width, height);
      }
      c2.imageSmoothingQuality = 'high';
      c2.translate(width / 2, height / 2);
      c2.rotate(rad);
      c2.scale((width / sw) * cover, (height / sh) * cover);
      c2.drawImage(work as CanvasImageSource, -width / 2, -height / 2);
      release(work);
      work = next;
      ctx = c2;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    // 3) resample down and back up
    if (opts.resample.enabled && opts.resample.scale < 1) {
      const sw = Math.max(1, Math.round(width * opts.resample.scale));
      const sh = Math.max(1, Math.round(height * opts.resample.scale));
      const small = makeCanvas(sw, sh);
      const sc = ctxOf(small);
      sc.imageSmoothingQuality = 'high';
      sc.drawImage(work as CanvasImageSource, 0, 0, sw, sh);
      release(work);
      const back = makeCanvas(width, height);
      const bc = ctxOf(back);
      bc.imageSmoothingQuality = 'high';
      bc.drawImage(small as CanvasImageSource, 0, 0, width, height);
      release(small);
      work = back;
      ctx = bc;
    }

    // 4) pixel-level noise / jitter
    if (opts.noise.enabled || opts.jitter.enabled) {
      const id = ctx.getImageData(0, 0, width, height);
      const seed = (Math.random() * 0xffffffff) >>> 0;
      if (opts.noise.enabled) {
        applyNoise(id.data, width, height, opts.noise.strength, {
          chroma: opts.noise.chroma, edgeAware: opts.noise.edgeAware, seed,
        });
      }
      if (opts.jitter.enabled) applyJitter(id.data, width, height, opts.jitter.amount, seed ^ 0x9e3779b9);
      ctx.putImageData(id, 0, 0);
    }

    // 5) encode
    const blob = await toBlob(work, mime, opts.quality);
    if (!blob) throw new Error('Impossibile codificare l\'immagine in uscita (formato non supportato dal browser).');
    if (blob.type && blob.type !== mime) warnings.push(`Il browser ha prodotto ${blob.type} invece di ${mime}.`);
    return { blob, width, height, warnings };
  } finally {
    dec.close();
    release(work);
  }
}
