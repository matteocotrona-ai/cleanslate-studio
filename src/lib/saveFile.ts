/**
 * Saving files in two worlds:
 * - inside the claude.ai artifact sandbox, `<a download>` is blocked and the platform
 *   "downloads" capability must be used (window.claude.use('downloads'));
 * - everywhere else (npm run dev / preview / static hosting) a classic `<a download>` works.
 */

export type SaveData = Blob | Uint8Array | string
export type SaveOutcome = 'saved' | 'declined' | 'fallback'

type Downloads = { save: (a: { filename: string; data: SaveData }) => Promise<unknown> }
type ClaudeHost = { use?: (cap: string) => Promise<unknown> | unknown }

export class SaveError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'SaveError'
    this.code = code
  }
}

const CAPABILITY_TIMEOUT_MS = 4000
let cached: Promise<Downloads | null> | null = null

function host(): ClaudeHost | undefined {
  return typeof window !== 'undefined' ? ((window as unknown as { claude?: ClaudeHost }).claude ?? undefined) : undefined
}

/** True when running inside the claude.ai artifact sandbox. */
export function isArtifactHost(): boolean {
  return !!host()
}

type Resolved = { dl: Downloads | null; timedOut: boolean }

function resolveDownloads(): Promise<Resolved> {
  const h = host()
  if (!h || typeof h.use !== 'function') return Promise.resolve({ dl: null, timedOut: false })
  if (cached) return cached.then((dl) => ({ dl, timedOut: false }))
  const attempt = new Promise<Resolved>((resolve) => {
    const timer = setTimeout(() => resolve({ dl: null, timedOut: true }), CAPABILITY_TIMEOUT_MS)
    Promise.resolve()
      .then(() => h.use!('downloads'))
      .then(
        (dl) => {
          clearTimeout(timer)
          const ok = !!dl && typeof (dl as Downloads).save === 'function'
          resolve({ dl: ok ? (dl as Downloads) : null, timedOut: false })
        },
        () => {
          clearTimeout(timer)
          resolve({ dl: null, timedOut: false })
        },
      )
  })
  // Cache only a success: a timeout may simply mean the host was still starting up.
  return attempt.then((r) => {
    if (r.dl) cached = Promise.resolve(r.dl)
    return r
  })
}

function mimeFor(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop() ?? ''
  return (
    {
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
      txt: 'text/plain;charset=utf-8', md: 'text/markdown;charset=utf-8', zip: 'application/zip',
    } as Record<string, string>
  )[ext] ?? 'application/octet-stream'
}

function anchorDownload(filename: string, data: SaveData): void {
  const blob =
    data instanceof Blob
      ? data
      : new Blob([typeof data === 'string' ? data : (data as Uint8Array<ArrayBuffer>)], { type: mimeFor(filename) })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Give the browser time to start reading the blob before releasing it.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const MESSAGES: Record<string, string> = {
  rate_limited: 'Troppi salvataggi ravvicinati. Attendi e riprova.',
  rejected_extension: 'Questo tipo di file non può essere salvato qui.',
}

/**
 * Saves a file. Resolves 'saved' (platform capability), 'declined' (user said no: stay silent)
 * or 'fallback' (classic browser download). Rejects with SaveError carrying an Italian message.
 */
export async function saveFile(filename: string, data: SaveData): Promise<SaveOutcome> {
  const { dl, timedOut } = await resolveDownloads()
  if (!dl) {
    // Inside the artifact sandbox <a download> is blocked: falling back would fail silently.
    if (timedOut && isArtifactHost()) {
      throw new SaveError('unavailable', 'Salvataggio non ancora pronto: riprova tra qualche secondo.')
    }
    anchorDownload(filename, data)
    return 'fallback'
  }
  try {
    await dl.save({ filename, data })
    return 'saved'
  } catch (e) {
    const code = (e as { code?: string })?.code ?? 'unknown'
    if (code === 'declined') return 'declined'
    const detail = (e as { message?: string })?.message
    throw new SaveError(code, MESSAGES[code] ?? `Salvataggio non riuscito${detail ? `: ${detail}` : ''}.`)
  }
}

/** Test hook: forget the cached capability. */
export function _resetSaveFileCache(): void {
  cached = null
}
