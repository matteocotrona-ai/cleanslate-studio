// HEIC → JPEG through heic2any (libheif compiled to JS, running in a blob: Web Worker).

export const HEIC_TIMEOUT_MS = 60_000

export const HEIC_TIMEOUT_MESSAGE =
  'Conversione HEIC interrotta: dopo 60 secondi non era ancora finita. La foto potrebbe essere troppo pesante per questo dispositivo. Esportala in JPEG dal telefono e riprova.'
export const HEIC_ENVIRONMENT_MESSAGE =
  'Conversione HEIC non disponibile in questa pagina: il browser ha bloccato il convertitore (Web Worker). Usa la versione locale (npm run dev) oppure esporta la foto in JPEG dal telefono.'
export const HEIC_CORRUPT_MESSAGE =
  'Conversione HEIC non riuscita: il file potrebbe essere danneggiato o usare una variante non supportata. Esportalo in JPEG dal telefono e riprova.'

export type HeicErrorKind = 'timeout' | 'environment' | 'corrupt'

export class HeicError extends Error {
  readonly kind: HeicErrorKind
  constructor(kind: HeicErrorKind, cause?: unknown) {
    super(kind === 'timeout' ? HEIC_TIMEOUT_MESSAGE : kind === 'environment' ? HEIC_ENVIRONMENT_MESSAGE : HEIC_CORRUPT_MESSAGE)
    this.name = 'HeicError'
    this.kind = kind
    ;(this as Error & { cause?: unknown }).cause = cause
  }
}

/** Rejects with HeicError('timeout') if `p` has not settled after `ms`. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new HeicError('timeout')), ms)
    p.then(
      (v) => { clearTimeout(t); resolve(v) },
      (e) => { clearTimeout(t); reject(e) },
    )
  })
}

/**
 * heic2any rejects with `{ code, message }` (1 USER, 2 LIBHEIF, 3 GIF, 4 DOM, 5 CANVAS, 0 unknown).
 * A worker or module that cannot start (CSP, blocked blob: URL, failed chunk load) is the environment;
 * a libheif refusal is the file.
 */
export function classifyHeicError(e: unknown): HeicErrorKind {
  if (e instanceof HeicError) return e.kind
  const msg = typeof e === 'string' ? e : String((e as { message?: unknown })?.message ?? '')
  const name = String((e as { name?: unknown })?.name ?? '')
  const code = (e as { code?: unknown })?.code
  if (name === 'SecurityError' || name === 'ChunkLoadError') return 'environment'
  if (/worker|content security policy|csp|failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i.test(msg)) {
    return 'environment'
  }
  if (code === 4 || code === 5 || /^ERR_(DOM|CANVAS)/.test(msg)) return 'environment'
  return 'corrupt'
}

/** 'error' event on the converter's Worker: start-up failure (environment) or a crash while decoding. */
export function workerErrorKind(ev: { message?: unknown } | Event): HeicErrorKind {
  const msg = (ev as { message?: unknown }).message
  return typeof msg === 'string' && msg.trim() !== '' ? 'corrupt' : 'environment'
}

type Heic2Any = (o: { blob: Blob; toType?: string; quality?: number }) => Promise<Blob | Blob[]>
type HeicWindow = Window & { __heic2any__worker?: Worker }

let lib: Promise<{ convert: Heic2Any; workerUrl?: string }> | undefined

/**
 * Loads heic2any once. Its module creates `window.__heic2any__worker` from a blob: URL while it is
 * evaluated; the URL is captured so a fresh worker can be made for each conversion (heic2any's single
 * worker fails every decode after certain files: "ERR_LIBHEIF format not supported").
 */
function loadHeic2any(): Promise<{ convert: Heic2Any; workerUrl?: string }> {
  lib ??= (async () => {
    const Native = window.Worker
    let workerUrl: string | undefined
    if (typeof Native === 'function') {
      ;(window as unknown as { Worker: typeof Worker }).Worker = class extends Native {
        constructor(url: string | URL, opts?: WorkerOptions) {
          super(url, opts)
          workerUrl = String(url)
        }
      }
    }
    try {
      const { default: convert } = await import('heic2any')
      return { convert: convert as unknown as Heic2Any, workerUrl }
    } finally {
      ;(window as unknown as { Worker: typeof Worker }).Worker = Native
    }
  })()
  lib.catch(() => { lib = undefined })
  return lib
}

export async function heicToJpeg(bytes: Uint8Array, timeoutMs = HEIC_TIMEOUT_MS): Promise<Uint8Array> {
  const w = window as HeicWindow
  let worker: Worker | undefined
  let fresh = false
  try {
    const run = async () => {
      const { convert, workerUrl } = await loadHeic2any()
      if (workerUrl) {
        w.__heic2any__worker?.terminate()
        w.__heic2any__worker = new Worker(workerUrl)
        fresh = true
      }
      worker = w.__heic2any__worker
      if (!worker) throw new HeicError('environment')
      // A worker that cannot start (e.g. blocked by the page's CSP) only fires a bare 'error' event;
      // an uncaught exception while decoding fires an ErrorEvent with a message.
      const failed = new Promise<never>((_, reject) => {
        worker!.addEventListener('error', (ev) => reject(new HeicError(workerErrorKind(ev), ev)), { once: true })
      })
      const out = await Promise.race([
        convert({ blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/heic' }), toType: 'image/jpeg', quality: 0.95 }),
        failed,
      ])
      const blob = Array.isArray(out) ? out[0] : out
      return new Uint8Array(await blob.arrayBuffer())
    }
    return await withTimeout(run(), timeoutMs)
  } catch (e) {
    throw e instanceof HeicError ? e : new HeicError(classifyHeicError(e), e)
  } finally {
    // The libheif worker holds the decoded image (and may be stuck after a timeout): let it go,
    // a new one is made for the next conversion.
    if (fresh && worker && w.__heic2any__worker === worker) {
      worker.terminate()
      w.__heic2any__worker = undefined
    }
  }
}
