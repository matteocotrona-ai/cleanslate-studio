import { formatBytes } from '../lib/image/metadata'
import { countByCategory, formatGps, osmUrl, privateFieldCount, verifyBadge } from '../lib/image/pipeline'
import Collapsible from './Collapsible'
import CompareView from './CompareView'
import { CheckIcon, FileIcon } from './Icons'
import { BlockTable, CATEGORY_IT, MetadataGroups } from './MetadataList'
import type { ImageItem } from './useImageQueue'

type Props = {
  item: ImageItem
  /** settingsKey() of the current settings for this item: differs from the result's when it is out of date. */
  currentKey: string
  /** Name the cleaned file will be saved with. */
  fileName?: string
  onRemove: () => void
}

const STATUS_IT = {
  reading: 'Lettura in corso',
  ready: 'Da pulire',
  cleaning: 'Pulizia in corso',
  clean: 'Pulita',
  error: 'Errore',
} as const

export default function ImageCard({ item, currentKey, fileName, onRemove }: Props) {
  const a = item.analysis
  const r = item.result
  const busy = item.status === 'cleaning' || item.status === 'reading'
  const stale = !!r && item.status !== 'cleaning' && r.settingsKey !== currentKey

  return (
    <article className="image-card" aria-labelledby={`${item.id}-title`} aria-busy={busy}>
      <header className="card-head">
        <div className="card-title">
          <h2 id={`${item.id}-title`} title={item.name}>{item.name}</h2>
          <span className={`chip chip-${item.status}`}>{STATUS_IT[item.status]}</span>
        </div>
        <button type="button" className="btn btn-ghost btn-small" onClick={onRemove}>Rimuovi</button>
      </header>

      {item.error && (
        <div className="alert alert-leak" role="alert">
          <strong>Non è stato possibile completare l'operazione.</strong> {item.error}
        </div>
      )}

      {item.status === 'reading' && <p className="muted" role="status">Lettura dei metadati…</p>}

      {(item.srcUrl || r) && <CompareView key={item.id} beforeUrl={item.srcUrl} afterUrl={r?.url} name={item.name} />}

      {a && (
        <>
          <StatusRow item={item} fileName={r ? fileName ?? r.fileName : undefined} />

          {[...item.notes, ...(r?.notes ?? [])].length > 0 && (
            <ul className="notes">
              {[...item.notes, ...(r?.notes ?? [])].map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}

          {stale && (
            <p className="alert alert-info stale-note" role="status" data-testid="stale-note">
              Impostazioni cambiate dopo la pulizia: premi «Pulisci di nuovo» per applicarle. Il file da scaricare
              è ancora quello pulito con le impostazioni precedenti.
            </p>
          )}

          <RiskStrip item={item} />

          <BeforeAfter item={item} />

          <Collapsible id={`${item.id}-meta`} title="Metadati trovati" className="meta-section">
            <MetadataGroups meta={a.meta} after={r?.metaAfter} />
          </Collapsible>

          <Collapsible id={`${item.id}-blocks`} title={`Blocchi del file (${a.blocks.length})`}>
            <BlockTable blocks={a.blocks} removed={r?.removed} reencoded={r?.mode === 'render'} />
          </Collapsible>
        </>
      )}
    </article>
  )
}

/** One small chip per outcome: GPS, C2PA, verification. */
function StatusRow({ item, fileName }: { item: ImageItem; fileName?: string }) {
  const a = item.analysis!
  const r = item.result
  const badge = r ? verifyBadge(r) : null
  const hasC2pa = a.signals.some((s) => s.id === 'c2pa')
  const c2paLeft = !!r && r.signalsAfter.some((s) => s.id === 'c2pa')
  const gps: [string, 'risk' | 'done' | 'none'] = !a.meta.gps
    ? ['Nessun GPS', 'none']
    : !r
      ? ['GPS presente', 'risk']
      : r.metaAfter.gps
        ? ['GPS ancora presente', 'risk']
        : ['GPS rimosso', 'done']
  const c2pa: [string, 'risk' | 'done' | 'none'] = !hasC2pa
    ? ['Nessun C2PA', 'none']
    : !r
      ? ['C2PA presente', 'risk']
      : c2paLeft
        ? ['C2PA ancora presente', 'risk']
        : ['C2PA rimosso', 'done']
  return (
    <div className="status-row">
      <ul className="status-chips" aria-label="Stato della foto">
        {[gps, c2pa].map(([label, kind]) => (
          <li key={label}>
            <span className={`status-chip is-${kind}`}>
              {kind === 'done' && <CheckIcon />}
              {label}
            </span>
          </li>
        ))}
        {badge && (
          <li>
            <span className="status-chip is-verified" role="status" data-testid="verify-badge">
              <CheckIcon />
              {badge}
            </span>
          </li>
        )}
      </ul>
      {fileName && (
        <span className="out-name" data-testid="out-name" title="Nome del file pulito">
          <FileIcon size={14} />
          {fileName}
        </span>
      )}
    </div>
  )
}

function RiskStrip({ item }: { item: ImageItem }) {
  const a = item.analysis!
  const r = item.result
  const gps = a.meta.gps
  const isPersonal = (key: string, sensitive: boolean) => sensitive && !key.startsWith('gps.')
  const sensitive = a.meta.groups.flatMap((g) => g.fields).filter((f) => isPersonal(f.key, f.sensitive))
  if (!gps && a.signals.length === 0 && sensitive.length === 0) {
    return <p className="risk-none">Nessun dato di posizione, firma AI o dato personale evidente trovato.</p>
  }
  const signalLeft = new Set(r?.signalsAfter.map((s) => s.id))
  const personalLeft = !!r && r.metaAfter.groups.some((g) => g.fields.some((f) => isPersonal(f.key, f.sensitive)))
  return (
    <ul className="risk-strip" aria-label="Dati sensibili trovati">
      {gps && <GpsRow lat={gps.lat} lon={gps.lon} alt={gps.alt} state={!r ? 'found' : r.metaAfter.gps ? 'left' : 'removed'} />}
      {a.signals.map((s) => {
        const state = !r ? 'found' : signalLeft.has(s.id) ? 'left' : 'removed'
        return (
          <li key={s.id} className={`risk risk-${s.severity} is-${state}`}>
            <span className="risk-label">{s.label}</span>
            {s.detail && <span className="risk-detail">{s.detail}</span>}
            <StateTag state={state} />
          </li>
        )
      })}
      {sensitive.length > 0 && (
        <li className={`risk risk-medium is-${!r ? 'found' : personalLeft ? 'left' : 'removed'}`}>
          <span className="risk-label">Dati personali nei metadati</span>
          <span className="risk-detail">{[...new Set(sensitive.map((f) => f.label))].slice(0, 5).join(', ')}</span>
          <StateTag state={!r ? 'found' : personalLeft ? 'left' : 'removed'} plural />
        </li>
      )}
    </ul>
  )
}

type RiskState = 'found' | 'removed' | 'left'

function StateTag({ state, plural }: { state: RiskState; plural?: boolean }) {
  if (state === 'removed') return <span className="tag tag-proof">{plural ? 'Rimossi' : 'Rimosso'}</span>
  if (state === 'left') return <span className="tag tag-leak">Ancora presente</span>
  return null
}

function GpsRow({ lat, lon, alt, state }: { lat: number; lon: number; alt?: number; state: RiskState }) {
  const f = formatGps(lat, lon)
  return (
    <li className={`risk risk-high risk-gps is-${state}`} data-testid="gps-row">
      <span className="risk-label">Posizione GPS</span>
      <span className="risk-detail">
        <span className="coords">{f.decimal}</span>
        <span className="coords-dms">{f.dms}</span>
        {alt !== undefined && <span>Altitudine {alt} m</span>}
      </span>
      <a className="link" href={osmUrl(lat, lon)} target="_blank" rel="noreferrer">
        Apri su OpenStreetMap
      </a>
      <StateTag state={state} />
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
  const badge = r ? verifyBadge(r) : null
  const leftovers = r && r.verify.ok && !badge

  return (
    <section className="report" aria-labelledby={`${item.id}-report`}>
      <h3 id={`${item.id}-report`} className="section-title">Prima e dopo</h3>
      {leftovers && (
        <div className="alert alert-leak" role="alert" data-testid="verify-leftovers">
          <strong>Verifica non superata:</strong> nel file pulito si leggono ancora
          {[
            r.metaAfter.gps && ' la posizione GPS',
            r.signalsAfter.length > 0 && ` segnali AI/provenienza (${r.signalsAfter.map((s) => s.label).join(', ')})`,
            privateFieldCount(r.metaAfter) > 0 && ` ${privateFieldCount(r.metaAfter)} campi personali`,
          ].filter(Boolean).join(',')}.
        </div>
      )}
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
