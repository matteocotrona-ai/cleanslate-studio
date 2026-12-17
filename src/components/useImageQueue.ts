import { useCallback, useEffect, useRef, useState } from 'react'
import {
  analyzeImage, cleanFileName, cleanLossless, finishEncoded, LARGE_PIXELS, MAX_INPUT_BYTES, MIME_BY_FORMAT,
  TOO_LARGE_MESSAGE, UNSUPPORTED_MESSAGE,
} from '../lib/image/pipeline'
import type { CleanOutput, ImageAnalysis } from '../lib/image/pipeline'
import { detectFormat } from '../lib/image/inspect'
import { renderClean } from '../lib/image/render'
import { settingsKey } from '../state/imageSettings'
import type { ImageSettings } from '../state/imageSettings'
import { useSession } from '../state/session'

export type ItemStatus = 'reading' | 'ready' | 'cleaning' | 'clean' | 'error'

export type ImageResult = CleanOutput & {
  blob: Blob
  url: string
  mime: string
  fileName: string
  mode: 'lossless' | 'render'
  notes: string[]
  /** settingsKey() of the settings that produced this file. */
  settingsKey: string
}

export type ImageItem = {
  id: string
  name: string
  size: number
  status: ItemStatus
  error?: string
  notes: string[]
  bytes?: Uint8Array
  analysis?: ImageAnalysis
  srcUrl?: string
  result?: ImageResult
  /** Increments on each successful clean: re-triggers the wipe animation. */
  wipeKey: number
}

export const ORIENTATION_NOTE =
  "L'orientamento EXIF è stato rimosso: la foto potrebbe apparire ruotata. Usa la modalità anti-riconoscimento per raddrizzarla nei pixel."
const HEIC_NOTE = 'Foto HEIC convertita in JPEG: i pixel sono stati ricodificati.'
const LARGE_NOTE = 'Foto oltre 40 megapixel: in modalità anti-riconoscimento verrà ridimensionata.'

let seq = 0
const newId = () => `img-${Date.now().toString(36)}-${(++seq).toString(36)}`

function readError(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === 'UnsupportedFormatError') return UNSUPPORTED_MESSAGE
    if (e.name === 'CorruptFileError') return `File danneggiato: ${e.message}`
    return e.message || 'Errore sconosciuto'
  }
  return 'Errore sconosciuto'
}

async function heicToJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  try {
    const { default: heic2any } = await import('heic2any')
    const out = await heic2any({ blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/heic' }), toType: 'image/jpeg', quality: 0.95 })
    const blob = Array.isArray(out) ? out[0] : out
    return new Uint8Array(await blob.arrayBuffer())
  } catch {
    throw new Error('Conversione HEIC non riuscita: il file potrebbe essere danneggiato o usare una variante non supportata. Esportalo in JPEG dal telefono e riprova.')
  }
}

export function useImageQueue() {
  const session = useSession()
  const [items, setItems] = useState<ImageItem[]>([])
  const itemsRef = useRef(items)
  itemsRef.current = items
  // False once this studio unmounts ("Svuota memoria"): work still in flight must drop its results.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      itemsRef.current = []
    }
  }, [])

  const update = useCallback((id: string, patch: Partial<ImageItem> | ((it: ImageItem) => Partial<ImageItem>)) => {
    setItems((list) => list.map((it) => (it.id === id ? { ...it, ...(typeof patch === 'function' ? patch(it) : patch) } : it)))
  }, [])

  const addFiles = useCallback(
    (files: File[]): string[] => {
      const fresh: ImageItem[] = files.map((f) => ({
        id: newId(),
        name: f.name || 'foto-incollata',
        size: f.size,
        status: f.size > MAX_INPUT_BYTES ? 'error' : 'reading',
        error: f.size > MAX_INPUT_BYTES ? TOO_LARGE_MESSAGE : undefined,
        notes: [],
        wipeKey: 0,
      }))
      setItems((list) => [...list, ...fresh])
      fresh.forEach((item, i) => {
        if (item.status === 'error') return
        const file = files[i]
        void (async () => {
          try {
            const bytes = new Uint8Array(await file.arrayBuffer())
            if (!alive.current) return
            const format = detectFormat(bytes)
            if (!format) throw new Error(UNSUPPORTED_MESSAGE)
            const analysis = await analyzeImage(bytes)
            const notes: string[] = []
            const { width, height } = analysis.meta
            if (width && height && width * height > LARGE_PIXELS) notes.push(LARGE_NOTE)
            if (analysis.truncated) notes.push("Il file sembra troncato: manca la fine dell'immagine.")
            notes.push(...analysis.meta.warnings)
            if (!alive.current) return
            const srcUrl = session.trackUrl(
              URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME_BY_FORMAT[format] })),
            )
            // The item may have been removed while reading.
            if (!itemsRef.current.some((x) => x.id === item.id)) {
              session.releaseUrl(srcUrl)
              return
            }
            update(item.id, { status: 'ready', bytes, analysis, srcUrl, notes })
          } catch (e) {
            if (alive.current) update(item.id, { status: 'error', error: readError(e) })
          }
        })()
      })
      return fresh.map((x) => x.id)
    },
    [session, update],
  )

  const clean = useCallback(
    async (id: string, settings: ImageSettings) => {
      const item = itemsRef.current.find((x) => x.id === id)
      if (!item?.bytes || !item.analysis || item.status === 'cleaning' || item.status === 'reading') return
      const { bytes, analysis } = item
      update(id, { status: 'cleaning', error: undefined })
      const stripOpts = { keepOrientation: settings.keepOrientation, keepICC: settings.keepICC }
      try {
        const notes: string[] = []
        let out: CleanOutput
        let mode: ImageResult['mode']
        if (analysis.format === 'heic') {
          const jpeg = await heicToJpeg(bytes)
          notes.push(HEIC_NOTE)
          if (settings.pixelIntact) {
            out = await finishEncoded(jpeg, stripOpts)
          } else {
            const r = await renderClean(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), settings.pixel, { mime: 'image/jpeg' })
            notes.push(...r.warnings)
            out = await finishEncoded(new Uint8Array(await r.blob.arrayBuffer()), stripOpts)
          }
          mode = 'render'
        } else if (settings.pixelIntact) {
          out = await cleanLossless(bytes, stripOpts)
          mode = 'lossless'
          const o = analysis.meta.orientation
          const orientationLost =
            !!o && o !== 1 && (analysis.format !== 'jpeg' || !settings.keepOrientation)
          if (orientationLost) notes.push(ORIENTATION_NOTE)
        } else {
          const r = await renderClean(
            new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME_BY_FORMAT[analysis.format] }),
            settings.pixel,
            { orientation: analysis.meta.orientation, mime: MIME_BY_FORMAT[analysis.format] },
          )
          notes.push(...r.warnings)
          const encoded = new Uint8Array(await r.blob.arrayBuffer())
          if (!detectFormat(encoded)) throw new Error('Il browser ha prodotto un formato di uscita non riconosciuto.')
          out = await finishEncoded(encoded, stripOpts)
          mode = 'render'
        }
        if (!alive.current) return
        const mime = MIME_BY_FORMAT[out.format]
        const blob = new Blob([out.bytes as Uint8Array<ArrayBuffer>], { type: mime })
        const url = session.trackUrl(URL.createObjectURL(blob))
        const still = itemsRef.current.find((x) => x.id === id)
        if (!still) {
          session.releaseUrl(url)
          return
        }
        session.releaseUrl(still.result?.url)
        update(id, (it) => ({
          status: 'clean',
          result: {
            ...out, blob, url, mime, fileName: cleanFileName(item.name, mime), mode, notes,
            settingsKey: settingsKey(settings, analysis.format),
          },
          wipeKey: it.wipeKey + 1,
        }))
        session.markPhoto(id)
      } catch (e) {
        if (alive.current) update(id, { status: 'error', error: readError(e) })
      }
    },
    [session, update],
  )

  const cleanAll = useCallback(
    async (settings: ImageSettings) => {
      // Sequential on purpose: one decoded image in memory at a time.
      for (const it of itemsRef.current) {
        if (!alive.current) break
        if (it.status === 'ready' || it.status === 'clean') await clean(it.id, settings)
      }
    },
    [clean],
  )

  const remove = useCallback(
    (id: string) => {
      const it = itemsRef.current.find((x) => x.id === id)
      if (it) {
        session.releaseUrl(it.srcUrl)
        session.releaseUrl(it.result?.url)
      }
      setItems((list) => list.filter((x) => x.id !== id))
    },
    [session],
  )

  return { items, addFiles, clean, cleanAll, remove }
}
