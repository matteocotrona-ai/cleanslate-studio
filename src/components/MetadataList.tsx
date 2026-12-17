import type { Block, Category } from '../lib/image/inspect'
import type { MetaReport } from '../lib/image/metadata'
import { formatBytes } from '../lib/image/metadata'
import { fieldGone } from '../lib/image/pipeline'

export const CATEGORY_IT: Record<Category, string> = {
  image: 'Dati immagine',
  structure: 'Struttura',
  exif: 'EXIF',
  xmp: 'XMP',
  iptc: 'IPTC',
  icc: 'Profilo ICC',
  c2pa: 'C2PA',
  text: 'Testo',
  comment: 'Commento',
  other: 'Altro',
}

type Props = { meta: MetaReport; after?: MetaReport }

/** Readable metadata, grouped. After cleaning, removed rows are struck through. */
export function MetadataGroups({ meta, after }: Props) {
  if (meta.groups.length === 0) return <p className="muted">Nessun metadato leggibile.</p>
  return (
    <div className="meta-groups">
      {meta.groups.map((g) => (
        <section key={g.id} className={`meta-group meta-${g.id}`} aria-labelledby={`mg-${g.id}`}>
          <h4 id={`mg-${g.id}`}>{g.title}</h4>
          <dl>
            {g.fields.map((f, i) => {
              const gone = g.id !== 'structure' && fieldGone(f.key, f.value, after)
              return (
                <div
                  key={`${f.key}-${i}`}
                  className={`meta-row ${f.sensitive ? 'is-sensitive' : ''} ${gone ? 'is-gone' : ''}`}
                  style={{ '--i': i } as React.CSSProperties}
                >
                  <dt>{f.label}</dt>
                  <dd>
                    <span className="meta-value">{f.value}</span>
                    {gone && <span className="sr-only"> (rimosso)</span>}
                  </dd>
                </div>
              )
            })}
          </dl>
        </section>
      ))}
    </div>
  )
}

const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(6, '0')}`

/** The file's raw blocks, with byte offsets; after cleaning, which ones were removed. */
export function BlockTable({ blocks, removed, reencoded }: { blocks: Block[]; removed?: Block[]; reencoded?: boolean }) {
  // Lossless: `removed` lists blocks of this very file. Re-encoded: the output is a new file,
  // so every original block is gone (the image data was redrawn, not copied).
  const removedAt = new Set(removed?.map((b) => b.offset))
  const outcome = (b: Block): { gone: boolean; text: string } => {
    if (reencoded) return b.category === 'image' ? { gone: false, text: 'Ricodificato' } : { gone: true, text: 'Rimosso (ricodificata)' }
    return removedAt.has(b.offset) ? { gone: true, text: 'Rimosso' } : { gone: false, text: 'Mantenuto' }
  }
  return (
    <details className="blocks">
      <summary>Blocchi del file ({blocks.length})</summary>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Blocco</th>
              <th scope="col">Tipo</th>
              <th scope="col">Offset</th>
              <th scope="col">Dimensione</th>
              {removed && <th scope="col">Esito</th>}
            </tr>
          </thead>
          <tbody>
            {blocks.map((b) => {
              const { gone, text } = outcome(b)
              return (
                <tr key={b.offset} className={gone ? 'is-gone' : ''}>
                  <td>
                    {b.label}
                    {b.crcOk === false && <span className="tag tag-leak">CRC errato</span>}
                  </td>
                  <td>{CATEGORY_IT[b.category]}</td>
                  <td className="mono">{hex(b.offset)}</td>
                  <td className="num">{formatBytes(b.length)}</td>
                  {removed && <td>{text}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </details>
  )
}
