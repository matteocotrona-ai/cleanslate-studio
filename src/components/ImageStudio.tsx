import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { buildZip } from '../lib/zip'
import { outputFileName } from '../lib/image/pipeline'
import { saveFile } from '../lib/saveFile'
import { loadImageSettings, saveImageSettings } from '../state/imageSettings'
import { settingsKey } from '../state/imageSettings'
import type { ImageSettings } from '../state/imageSettings'
import { useSession } from '../state/session'
import ActionBar, { BarLabel } from './ActionBar'
import Collapsible from './Collapsible'
import { ArchiveIcon, DownloadIcon, LayersIcon, SparkIcon, UploadIcon } from './Icons'
import ImageCard from './ImageCard'
import SettingsPanel, { PixelSwitch } from './SettingsPanel'
import TransparencyPanel from './TransparencyPanel'
import { useImageQueue } from './useImageQueue'
import type { ImageItem } from './useImageQueue'

const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif'

export default function ImageStudio({ active }: { active: boolean }) {
  const session = useSession()
  const { items, addFiles, clean, cleanAll, remove } = useImageQueue()
  const [settings, setSettings] = useState<ImageSettings>(loadImageSettings)
  const [selected, setSelected] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [zipping, setZipping] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const workbenchRef = useRef<HTMLElement>(null)
  const dropHelp = useId()

  useEffect(() => saveImageSettings(settings), [settings])

  const add = useCallback(
    (files: File[]) => {
      if (files.length === 0) return
      const ids = addFiles(files)
      setSelected(ids[0])
      // Stacked layout: bring the report into view instead of leaving it below the settings.
      if (window.matchMedia?.('(max-width: 900px)').matches) {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        requestAnimationFrame(() =>
          workbenchRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }),
        )
      }
      session.notify(files.length === 1 ? `Foto aggiunta: ${files[0].name || 'immagine incollata'}` : `${files.length} foto aggiunte`)
    },
    [addFiles, session],
  )

  // Ctrl/Cmd+V anywhere on the Foto tab.
  useEffect(() => {
    if (!active) return
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))
      if (files.length) {
        e.preventDefault()
        add(files)
      }
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [active, add])

  const current = items.find((x) => x.id === selected) ?? items[items.length - 1]
  const cleaned = items.filter((x) => x.result)
  const cleanable = items.filter((x) => x.bytes && x.analysis && x.status !== 'cleaning')

  /** Download name: neutral "foto-pulita-<n>" (n = position in the queue) or the original base name. */
  const fileNameFor = (it: ImageItem) =>
    outputFileName(it.name, it.result!.mime, {
      neutral: settings.neutralName,
      index: items.findIndex((x) => x.id === it.id) + 1,
    })

  const download = async (it: ImageItem) => {
    if (!it.result) return
    try {
      await saveFile(fileNameFor(it), it.result.blob)
    } catch (e) {
      session.notify((e as Error).message, 'error')
    }
  }

  const downloadZip = async () => {
    setZipping(true)
    try {
      const zip = buildZip(cleaned.map((x) => ({ name: fileNameFor(x), data: x.result!.bytes })))
      await saveFile('cleanslate-foto-pulite.zip', zip)
    } catch (e) {
      session.notify((e as Error).message || 'Impossibile creare lo ZIP.', 'error')
    } finally {
      setZipping(false)
    }
  }

  const onRemove = (id: string) => {
    remove(id)
    if (selected === id) setSelected(null)
  }

  const busy = !!current && (current.status === 'cleaning' || current.status === 'reading')
  const cleanLabel = current?.status === 'cleaning' ? 'Pulizia in corso…' : current?.result ? 'Pulisci di nuovo' : 'Pulisci foto'
  const multi = cleanable.length >= 2
  const zipLabel = zipping ? 'Creazione ZIP…' : 'Scarica tutte (ZIP)'

  return (
    <div
      className={`studio image-studio ${dragOver ? 'is-dragover' : ''}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        add([...e.dataTransfer.files])
      }}
    >
      <div className="dropzone" aria-describedby={dropHelp}>
        <span className="dropzone-icon" aria-hidden="true">
          <UploadIcon />
        </span>
        <div className="dropzone-text">
          <p className="drop-title">Trascina le foto qui</p>
          <p id={dropHelp} className="help">
            Oppure incollale con Ctrl+V. JPEG, PNG, WebP e HEIC, fino a 80 MB l'una. Restano sul tuo dispositivo.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => inputRef.current?.click()}>
          Scegli file
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          className="visually-hidden-input"
          aria-label="Scegli foto da pulire"
          data-testid="image-input"
          onChange={(e) => {
            add([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
      </div>

      <Collapsible
        id="image-settings"
        title="Impostazioni"
        level={2}
        className="settings-panel"
        lead={<PixelSwitch value={settings} onChange={setSettings} />}
      >
        <SettingsPanel value={settings} onChange={setSettings} />
      </Collapsible>

      {items.length > 0 && (
        <section className="queue" aria-labelledby="queue-title">
          <h2 id="queue-title" className="section-title">Foto in lavorazione ({items.length})</h2>
          <ul className="queue-list">
            {items.map((it) => (
              <li key={it.id}>
                <button
                  type="button"
                  className={`queue-item ${current?.id === it.id ? 'is-current' : ''}`}
                  aria-current={current?.id === it.id ? 'true' : undefined}
                  onClick={() => setSelected(it.id)}
                >
                  <span className="thumb" aria-hidden="true">
                    {(it.result?.url ?? it.srcUrl) && <img src={it.result?.url ?? it.srcUrl} alt="" />}
                  </span>
                  <span className="queue-name" title={it.name}>{it.name}</span>
                  {it.result && it.status === 'clean' && it.result.settingsKey !== settingsKey(settings, it.analysis?.format) ? (
                    <span className="chip chip-ready">Da aggiornare</span>
                  ) : (
                    <span className={`chip chip-${it.status}`}>{QUEUE_STATUS[it.status]}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="workbench" aria-label="Foto selezionata" ref={workbenchRef}>
        {current ? (
          <ImageCard
            key={current.id}
            item={current}
            currentKey={settingsKey(settings, current.analysis?.format)}
            fileName={current.result ? fileNameFor(current) : undefined}
            onRemove={() => onRemove(current.id)}
          />
        ) : (
          <div className="empty">
            <p className="empty-title">Nessuna foto.</p>
            <p>Trascinane una qui o incollala con Ctrl+V. Vedrai cosa contiene prima di pulirla.</p>
          </div>
        )}
      </section>

      <TransparencyPanel />

      {active && (
        <ActionBar
          summary={
            <>
              <span className="summary-main">{items.length} foto in coda</span>
              {cleaned.length > 0 && <span className="summary-sub">{cleaned.length} {cleaned.length === 1 ? 'pulita' : 'pulite'}</span>}
            </>
          }
        >
          <div className="action-group">
            <button
              type="button"
              className={`btn ${multi ? 'btn-ghost' : 'btn-primary'}`}
              onClick={() => current && void clean(current.id, settings)}
              disabled={!current?.analysis || busy}
              aria-label={cleanLabel}
            >
              <SparkIcon />
              <BarLabel full={cleanLabel} short={current?.status === 'cleaning' ? 'In corso…' : 'Pulisci'} />
            </button>
            <button
              type="button"
              className={`btn ${multi ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => void cleanAll(settings)}
              disabled={!multi}
              aria-label="Pulisci tutte"
            >
              <LayersIcon />
              <BarLabel full="Pulisci tutte" short="Tutte" />
            </button>
          </div>
          <div className="action-group">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => current && void download(current)}
              disabled={!current?.result}
              aria-label="Scarica foto pulita"
            >
              <DownloadIcon />
              <BarLabel full="Scarica foto pulita" short="Scarica" />
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void downloadZip()}
              disabled={cleaned.length < 2 || zipping}
              aria-label={zipLabel}
            >
              <ArchiveIcon />
              <BarLabel full={zipLabel} short="ZIP" />
            </button>
          </div>
        </ActionBar>
      )}
    </div>
  )
}

const QUEUE_STATUS = {
  reading: 'Lettura',
  ready: 'Da pulire',
  cleaning: 'In corso',
  clean: 'Pulita',
  error: 'Errore',
} as const
