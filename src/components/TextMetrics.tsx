import { SCORE_DISCLAIMER } from '../lib/text/analyze'
import type { TextReport } from '../lib/text/analyze'
import Collapsible from './Collapsible'

const n2 = (n: number) => n.toLocaleString('it-IT', { maximumFractionDigits: 2 })

type Row = { label: string; get: (r: TextReport) => number; fmt?: (n: number) => string; testId?: string; lowerIsBetter?: boolean }

const ROWS: Row[] = [
  { label: 'Parole', get: (r) => r.words },
  { label: 'Frasi', get: (r) => r.sentences },
  { label: 'Burstiness (variazione del ritmo)', get: (r) => r.burstiness, fmt: n2 },
  { label: 'Deviazione standard lunghezza frasi', get: (r) => r.stdSentenceLen, fmt: n2 },
  { label: 'Caratteri nascosti', get: (r) => r.hiddenTotal, testId: 'hidden', lowerIsBetter: true },
  { label: 'Cliché', get: (r) => r.clicheHits, lowerIsBetter: true },
  { label: 'Indice AI', get: (r) => r.aiScore, testId: 'ai', lowerIsBetter: true },
]

/** Short labels for the compact row; the full ones stay in the detailed table. */
const COMPACT: { label: string; row: Row }[] = [
  { label: 'Parole', row: ROWS[0] },
  { label: 'Caratteri nascosti', row: ROWS[4] },
  { label: 'Cliché', row: ROWS[5] },
  { label: 'Indice AI', row: ROWS[6] },
]

/** Compact before/after row shown above the two text columns. */
export default function TextMetrics({ before, after }: { before: TextReport; after: TextReport | null }) {
  return (
    <section className="metrics" aria-labelledby="metrics-title">
      <h2 id="metrics-title" className="sr-only">Analisi</h2>
      <dl className="metrics-row">
        {COMPACT.map(({ label, row }) => {
          const b = row.get(before)
          const a = after ? row.get(after) : null
          const f = row.fmt ?? String
          const better = a !== null && row.lowerIsBetter && a < b
          return (
            <div key={label} className="stat">
              <dt>{label}</dt>
              <dd>
                <span className="stat-pair">
                  <span className="stat-cap">Prima</span>
                  <span className="stat-num num" data-testid={row.testId ? `${row.testId}-before` : undefined}>{f(b)}</span>
                </span>
                <span className="stat-pair">
                  <span className="stat-cap">Dopo</span>
                  <span className={`stat-num num ${better ? 'proof' : ''}`} data-testid={row.testId ? `${row.testId}-after` : undefined}>
                    {a === null ? '—' : f(a)}
                  </span>
                </span>
              </dd>
            </div>
          )
        })}
      </dl>
      <p className="disclaimer">{SCORE_DISCLAIMER}</p>
    </section>
  )
}

/** Full analysis: index breakdown, every measure, hidden characters and recurring phrases. */
export function TextMetricsDetails({ before, after }: { before: TextReport; after: TextReport | null }) {
  const main = after ?? before
  return (
    <Collapsible id="text-analysis" title="Analisi dettagliata" level={2} className="metrics-details">
      <div className="metrics-grid">
        <div className="ai-index">
          <p className="ai-label">Indice AI {after ? 'del risultato' : "dell'originale"}</p>
          <p className="ai-number">
            <span data-testid="ai-score">{main.aiScore}</span>
            <span className="ai-max">/100</span>
          </p>
          {after && <p className="muted">Originale: {before.aiScore}/100</p>}
          {main.scoreBreakdown.length > 0 && (
            <ul className="breakdown" aria-label="Composizione dell'indice">
              {main.scoreBreakdown.map((s) => (
                <li key={s.id}>
                  <details>
                    <summary>
                      <span className="bd-label">{s.label}</span>
                      <span className="bd-value num">
                        {n2(s.value)}/{s.max}
                      </span>
                      <span className="bar" aria-hidden="true">
                        <span style={{ width: `${s.max ? Math.min(100, (s.value / s.max) * 100) : 0}%` }} />
                      </span>
                    </summary>
                    <p className="help">{s.explanation}</p>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="metrics-side">
          <div className="table-wrap">
            <table className="ba-table">
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">Misura</span></th>
                  <th scope="col">Prima</th>
                  <th scope="col">Dopo</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((row) => {
                  const b = row.get(before)
                  const a = after ? row.get(after) : null
                  const f = row.fmt ?? String
                  const better = a !== null && row.lowerIsBetter && a < b
                  return (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td className="num">{f(b)}</td>
                      <td className={`num ${better ? 'proof' : ''}`}>{a === null ? '—' : f(a)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {before.hidden.length > 0 && (
            <div className="finding">
              <h3>Caratteri nascosti nell'originale</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Carattere</th>
                      <th scope="col">Codice</th>
                      <th scope="col">Quanti</th>
                    </tr>
                  </thead>
                  <tbody>
                    {before.hidden.map((h) => (
                      <tr key={h.id}>
                        <td>{h.name}</td>
                        <td className="mono">{h.code}</td>
                        <td className="num leak">{h.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {before.cliches.length > 0 && (
            <div className="finding">
              <h3>Formule ricorrenti nell'originale</h3>
              <ul className="cliche-list">
                {before.cliches.map((c) => (
                  <li key={c.phrase}>
                    <span className="cliche">{c.phrase}</span>
                    {c.count > 1 && <span className="muted"> ×{c.count}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {before.dashes.em > 0 && (
            <p className="muted">
              Trattini lunghi: {before.dashes.em} ({n2(before.dashes.per1000Words)} ogni 1000 parole)
              {after ? `, dopo: ${after.dashes.em}` : ''}.
            </p>
          )}
        </div>
      </div>
    </Collapsible>
  )
}
