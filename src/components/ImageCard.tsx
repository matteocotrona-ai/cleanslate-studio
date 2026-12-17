import { formatBytes } from '../lib/image/metadata'
import { countByCategory, formatGps, osmUrl, privateFieldCount } from '../lib/image/pipeline'
import CompareView from './CompareView'
import { BlockTable, CATEGORY_IT, MetadataGroups } from './MetadataList'
import type { ImageItem } from './useImageQueue'

type Props = {
  item: ImageItem
  onClean: () => void
  onDownload: () => void
  onRemove: () => void
}

const STATUS_IT = {
  reading: 'Lettura in corso',
  ready: 'Da pulire',
  cleaning: 'Pulizia in corso',
  clean: 'Pulita',
  error: 'Errore',
} as const

export default function ImageCard({ item, onClean, onDownload, onRemove }: Props) {
  const a = item.analysis
  const r = item.result
  const busy = item.status === 'cleaning' || item.status === 'reading'

  return (
    <article className="image-card" aria-labelledby={`${item.id}-title`} aria-busy={busy}>
      <header className="card-head">
        <div className="card-title">
          <h2 id={`${item.id}-title`} title={item.name}>{item.name}</h2>
          <span className={`chip chip-${item.status}`}>{STATUS_IT[item.status]}</span>
        </div>
        <button type="button" className="btn btn-quiet" onClick={onRemove}>Rimuovi</button>
      </header>

      {item.error && (
        <div className="alert alert-leak" role="alert">
          <strong>Non è stato possibile completare l'operazione.</strong> {item.error}
        </div>
      )}

      {item.status === 'reading' && <p className="muted" role="status">Lettura dei metadati…</p>}

      {(item.srcUrl || r) && (
        <CompareView key={item.id} beforeUrl={item.srcUrl} afterUrl={r?.url} name={item.name} wipeKey={item.wipeKey} />
      )}

      {a && (
        <>
          <RiskStrip item={item} />

          <div className="card-actions">
            <button type="button" className="btn btn-primary" onClick={onClean} disabled={busy}>
              {item.status === 'cleaning' ? 'Pulizia in corso…' : r ? 'Pulisci di nuovo' : 'Pulisci foto'}
            </button>
            {r && (
              <button type="button" className="btn btn-proof" onClick={onDownload}>
                Scarica foto pulita
              </button>
            )}
            {r && <span className="muted file-out mono-name">{r.fileName}</span>}
          </div>

          {[...item.notes, ...(r?.notes ?? [])].length > 0 && (
            <ul className="notes">
              {[...item.notes, ...(r?.notes ?? [])].map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}

          <BeforeAfter item={item} />

          <section className="meta-section" aria-labelledby={`${item.id}-meta`}>
            <h3 id={`${item.id}-meta`}>Metadati trovati</h3>
            <MetadataGroups meta={a.meta} after={r?.metaAfter} />
          </section>

          <BlockTable blocks={a.blocks} removed={r?.removed} />
        </>
      )}
    </article>
  )
}

function RiskStrip({ item }: { item: ImageItem }) {
  const a = item.analysis!
  const gps = a.meta.gps
  const sensitive = a.meta.groups.flatMap((g) => g.fields).filter((f) => f.sensitive && !f.key.startsWith('gps.'))
  const cleaned = !!item.result
  if (!gps && a.signals.length === 0 && sensitive.length === 0) {
    return <p className="risk-none">Nessun dato di posizione, firma AI o dato personale evidente trovato.</p>
  }
  return (
    <ul className={`risk-strip ${cleaned ? 'is-cleaned' : ''}`} aria-label="Dati sensibili trovati">
      {gps && <GpsRow lat={gps.lat} lon={gps.lon} alt={gps.alt} cleaned={cleaned && !item.result!.metaAfter.gps} />}
      {a.signals.map((s) => (
        <li key={s.id} className={`risk risk-${s.severity}`}>
          <span className="risk-label">{s.label}</span>
          {s.detail && <span className="risk-detail">{s.detail}</span>}
        </li>
      ))}
      {sensitive.length > 0 && (
        <li className="risk risk-medium">
          <span className="risk-label">Dati personali nei metadati</span>
          <span className="risk-detail">{[...new Set(sensitive.map((f) => f.label))].slice(0, 5).join(', ')}</span>
        </li>
      )}
    </ul>
  )
}

function GpsRow({ lat, lon, alt, cleaned }: { lat: number; lon: number; alt?: number; cleaned: boolean }) {
  const f = formatGps(lat, lon)
  return (
    <li className="risk risk-high risk-gps" data-testid="gps-row">
      <span className="risk-label">Posizione GPS</span>
      <span className="risk-detail">
        <span className="coords">{f.decimal}</span>
        <span className="coords-dms">{f.dms}</span>
        {alt !== undefined && <span>Altitudine {alt} m</span>}
      </span>
      <a className="link" href={osmUrl(lat, lon)} target="_blank" rel="noreferrer">
        Apri su OpenStreetMap
      </a>
      {cleaned && <span className="tag tag-proof">Rimossa</span>}
    </li>
  )
}

function BeforeAfter({ item }: { item: ImageItem }) {
  const a = item.analysis!
  const r = item.result
  const before = countByCategory(a.blocks)
  const after = r ? countByCategory(r.blocksAfter) : null
  const privBefore = privateFieldCount(a.meta)
  const privAfter = r ? privateFieldCount(r.metaAfter) : null
  const cats = ['exif', 'xmp', 'iptc', 'c2pa'] as const
  const keptOrientation = !!r && r.verify.ok && (after?.exif ?? 0) > 0

  return (
    <section className="report" aria-labelledby={`${item.id}-report`}>
      <div className="report-head">
        <h3 id={`${item.id}-report`}>Prima e dopo</h3>
        {r && r.verify.ok && (
          <span className="verify verify-ok" role="status" data-testid="verify-badge">
            Verificato: 0 metadati
          </span>
        )}
      </div>
      {r && !r.verify.ok && (
        <div className="alert alert-leak" role="alert">
          <strong>Verifica non superata:</strong> sono rimasti questi blocchi:{' '}
          {r.verify.residual.map((b) => `${b.label} (${CATEGORY_IT[b.category]})`).join(', ')}.
        </div>
      )}
      <div className="table-wrap">
        <table className="ba-table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Voce</span></th>
              <th scope="col">Prima</th>
              <th scope="col">Dopo</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Dimensione file</th>
              <td className="num">{formatBytes(a.meta.byteSize)}</td>
              <td className="num">{r ? formatBytes(r.bytes.length) : '—'}</td>
            </tr>
            <tr>
              <th scope="row">Metadati personali</th>
              <td className="num">{privBefore} campi</td>
              <td className="num">
                {privAfter === null ? '—' : `${privAfter} campi`}
                {privAfter !== null && privBefore - privAfter > 0 && (
                  <span className="sub"> ({privBefore - privAfter} rimossi)</span>
                )}
              </td>
            </tr>
            <tr>
              <th scope="row">Posizione GPS</th>
              <td className={a.meta.gps ? 'leak' : ''}>{a.meta.gps ? 'Presente' : 'Assente'}</td>
              <td className={r ? (r.metaAfter.gps ? 'leak' : 'proof') : ''}>
                {!r ? '—' : r.metaAfter.gps ? 'Ancora presente' : a.meta.gps ? 'Rimosso' : 'Assente'}
              </td>
            </tr>
            {cats.map((c) => (
              <tr key={c}>
                <th scope="row">Blocchi {CATEGORY_IT[c]}</th>
                <td className="num">{before[c]}</td>
                <td className="num">
                  {after ? after[c] : '—'}
                  {c === 'exif' && keptOrientation && <span className="sub"> (solo orientamento)</span>}
                </td>
              </tr>
            ))}
            <tr>
              <th scope="row">Pixel</th>
              <td>Originali</td>
              <td className={r?.pixelsIdentical ? 'proof' : ''}>
                {!r ? '—' : r.pixelsIdentical === true ? 'Pixel identici: sì' : r.pixelsIdentical === false ? 'Pixel identici: no' : 'Ricodificati'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}
