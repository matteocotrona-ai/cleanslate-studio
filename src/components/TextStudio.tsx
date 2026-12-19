import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { analyze, MAX_ANALYZED_CHARS } from '../lib/text/analyze'
import { cleanInvisible, DEFAULT_CLEAN_OPTIONS } from '../lib/text/clean'
import type { CleanOptions } from '../lib/text/clean'
import { DEFAULT_PII_TOGGLES, redactPII } from '../lib/text/pii'
import type { PiiToggles } from '../lib/text/pii'
import { humanize } from '../lib/text/humanize'
import type { HumanizeLevel, HumanizeRegister } from '../lib/text/humanize'
import { DEFAULT_LLM_CONFIG, llmRewrite } from '../lib/text/llm'
import type { LlmConfig } from '../lib/text/llm'
import { textRunKey, textStaleness } from '../lib/text/runState'
import type { TextRunOptions } from '../lib/text/runState'
import { saveFile } from '../lib/saveFile'
import { useSession } from '../state/session'
import ActionBar, { BarLabel } from './ActionBar'
import Collapsible from './Collapsible'
import DiffView from './DiffView'
import { CopyIcon, DownloadIcon, FileIcon, SparkIcon } from './Icons'
import LlmPanel from './LlmPanel'
import TextMetrics, { TextMetricsDetails } from './TextMetrics'

const MAX_FILE_BYTES = 2 * 1024 * 1024

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(t)
  }, [value, ms])
  return v
}

const countWords = (t: string) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length
const fmtInt = (n: number) => n.toLocaleString('it-IT')

const PII_LABELS: [keyof PiiToggles, string][] = [
  ['email', 'Email'],
  ['phone', 'Numeri di telefono'],
  ['url', 'Link'],
  ['ip', 'Indirizzi IP'],
  ['date', 'Date'],
  ['idCodes', 'Codice fiscale, IBAN, partita IVA'],
  ['card', 'Carte di pagamento'],
  ['name', 'Nomi di persona (sperimentale)'],
]

const REGISTERS: [HumanizeRegister, string][] = [
  ['natural', 'Naturale'],
  ['casual', 'Colloquiale'],
  ['direct', 'Diretto'],
]
const LEVELS: [HumanizeLevel, string][] = [
  ['conservative', 'Conservativo'],
  ['moderate', 'Moderato'],
  ['strong', 'Marcato'],
]

type Summary = { invisible: number | null; pii: number | null; humanize: number | null; llm: boolean }

function describe(s: Summary): string {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`
  const parts = [
    s.invisible !== null && n(s.invisible, 'carattere o simbolo rimosso', 'caratteri o simboli rimossi'),
    s.pii !== null && n(s.pii, 'dato sensibile sostituito', 'dati sensibili sostituiti'),
    s.humanize !== null && n(s.humanize, 'ritocco di stile', 'ritocchi di stile'),
    s.llm && 'riscritto con il modello LLM',
  ].filter(Boolean) as string[]
  if (parts.length === 0) return 'Nessun passaggio attivo: il risultato è uguale all\'originale.'
  const text = parts.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1) + '.'
}

export default function TextStudio({ active }: { active: boolean }) {
  const session = useSession()
  const id = useId()
  const [input, setInput] = useState('')
  const [cleanOn, setCleanOn] = useState(true)
  const [cleanOpts, setCleanOpts] = useState<CleanOptions>(DEFAULT_CLEAN_OPTIONS)
  const [piiOn, setPiiOn] = useState(true)
  const [pii, setPii] = useState<PiiToggles>(DEFAULT_PII_TOGGLES)
  const [humOn, setHumOn] = useState(true)
  const [register, setRegister] = useState<HumanizeRegister>('natural')
  const [level, setLevel] = useState<HumanizeLevel>('conservative')
  const [seed, setSeed] = useState(0x5eed)
  const [llm, setLlm] = useState<LlmConfig>(DEFAULT_LLM_CONFIG)
  const [output, setOutput] = useState<string | null>(null)
  /** Input and options of the run that produced `output`. */
  const [lastRun, setLastRun] = useState<{ input: string; key: string } | null>(null)
  const outputFor = lastRun?.input ?? ''
  const [summary, setSummary] = useState<Summary | null>(null)
  const [view, setView] = useState<'side' | 'diff'>('side')
  const [busy, setBusy] = useState(false)
  const outRef = useRef<HTMLTextAreaElement>(null)
  // False after "Svuota memoria" unmounts this studio: a pending LLM reply must not count or render.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const debouncedInput = useDebounced(input, 250)
  const empty = input.trim().length === 0
  const runOptions = (seedValue: number): TextRunOptions => ({
    cleanOn, cleanOpts, piiOn, pii, humOn, register, level, seed: seedValue, llmEnabled: llm.enabled,
  })
  const staleness = output === null ? 'fresh' : textStaleness(lastRun, { input, options: runOptions(seed) })
  const stale = staleness !== 'fresh'
  // Right after a run, "Prima" is exactly the text that was cleaned (no debounce lag).
  const beforeText = output !== null && staleness !== 'input' ? outputFor : debouncedInput
  const before = useMemo(() => analyze(beforeText), [beforeText])
  const after = useMemo(() => (output === null ? null : analyze(output)), [output])

  const run = async (seedOverride?: number) => {
    if (empty || busy) return
    const src = input
    const key = textRunKey(runOptions(seedOverride ?? seed))
    let t = src
    const s: Summary = { invisible: null, pii: null, humanize: null, llm: false }
    if (cleanOn) {
      const r = cleanInvisible(t, cleanOpts)
      t = r.text
      s.invisible = Object.values(r.removed).reduce((a, b) => a + b, 0)
    }
    if (piiOn) {
      const r = redactPII(t, pii)
      t = r.text
      s.pii = Object.values(r.counts).reduce((a, b) => a + b, 0)
    }
    if (humOn) {
      const r = humanize(t, { register, level, seed: seedOverride ?? seed })
      t = r.text
      s.humanize = r.changes.length
    }
    if (llm.enabled) {
      setBusy(true)
      try {
        t = await llmRewrite(t, llm, { register, level })
        s.llm = true
      } catch (e) {
        if (!alive.current) return
        session.notify(`Riscrittura LLM non riuscita: ${(e as Error).message}. Mostro il risultato dei passi locali.`, 'error')
      } finally {
        if (alive.current) setBusy(false)
      }
    }
    if (!alive.current) return
    setOutput(t)
    setLastRun({ input: src, key })
    setSummary(s)
    session.markText()
  }

  const newVariant = () => {
    const next = (Math.random() * 0xffffffff) >>> 0
    setSeed(next)
    if (output !== null) void run(next)
  }

  const onFile = async (f: File | undefined) => {
    if (!f) return
    if (f.size > MAX_FILE_BYTES) {
      session.notify('File troppo grande: il limite per i testi è 2 MB.', 'error')
      return
    }
    if (!/\.(txt|md|markdown|csv)$/i.test(f.name) && f.type && !f.type.startsWith('text/')) {
      session.notify('Formato non supportato: usa un file .txt, .md o .csv.', 'error')
      return
    }
    try {
      setInput(await f.text())
      setOutput(null)
      setLastRun(null)
    } catch {
      session.notify('Impossibile leggere il file come testo UTF-8.', 'error')
    }
  }

  const copy = async () => {
    if (output === null) return
    try {
      await navigator.clipboard.writeText(output)
      session.notify('Testo copiato negli appunti.', 'ok')
    } catch {
      outRef.current?.focus()
      outRef.current?.select()
      session.notify('Copia automatica non consentita: il testo è selezionato, premi Ctrl+C.', 'info')
    }
  }

  const download = async (ext: 'txt' | 'md') => {
    if (output === null) return
    try {
      await saveFile(`testo-pulito.${ext}`, output)
    } catch (e) {
      session.notify((e as Error).message, 'error')
    }
  }

  const viewToggle = output !== null && (
    <div className="segmented segmented-small" role="radiogroup" aria-label="Vista">
      <button type="button" role="radio" aria-checked={view === 'side'} className="seg" onClick={() => setView('side')}>
        Affiancati
      </button>
      <button type="button" role="radio" aria-checked={view === 'diff'} className="seg" onClick={() => setView('diff')}>
        Differenze
      </button>
    </div>
  )
  const runLabel = busy ? 'Riscrittura in corso…' : 'Pulisci testo'

  return (
    <div className="studio text-studio">
      <Collapsible id="text-options" title="Opzioni" level={2} className="text-options">
        <p className="help options-intro">Passaggi applicati in ordine, solo quelli attivi.</p>
        <div className="modules">
          <fieldset className="module">
            <legend>
              <span className="module-num" aria-hidden="true">1</span> Invisibili e formattazione
            </legend>
            <Toggle label="Attivo" checked={cleanOn} onChange={setCleanOn} strong />
            <div className={cleanOn ? 'toggle-grid' : 'toggle-grid is-off'}>
              <Toggle label="Rimuovi caratteri invisibili" checked={cleanOpts.removeInvisible} onChange={(v) => setCleanOpts({ ...cleanOpts, removeInvisible: v })} disabled={!cleanOn} />
              <Toggle label="Normalizza spazi e a capo" checked={cleanOpts.normalizeSpaces} onChange={(v) => setCleanOpts({ ...cleanOpts, normalizeSpaces: v })} disabled={!cleanOn} />
              <Toggle label="Normalizza la punteggiatura" checked={cleanOpts.normalizePunctuation} onChange={(v) => setCleanOpts({ ...cleanOpts, normalizePunctuation: v })} disabled={!cleanOn} />
              <Toggle label="Rimuovi le emoji" checked={cleanOpts.removeEmoji} onChange={(v) => setCleanOpts({ ...cleanOpts, removeEmoji: v })} disabled={!cleanOn} />
              <Toggle label="Trasforma elenchi e grassetti in prosa" checked={cleanOpts.flattenMarkdown} onChange={(v) => setCleanOpts({ ...cleanOpts, flattenMarkdown: v })} disabled={!cleanOn} />
              <div className="field">
                <label className="field-label" htmlFor={`${id}-dash`}>Trattini lunghi (—)</label>
                <select id={`${id}-dash`} className="select" value={cleanOpts.dashes} disabled={!cleanOn} onChange={(e) => setCleanOpts({ ...cleanOpts, dashes: e.target.value as CleanOptions['dashes'] })}>
                  <option value="comma">Sostituisci con una virgola</option>
                  <option value="parentheses">Sostituisci con parentesi</option>
                  <option value="period">Sostituisci con un punto</option>
                  <option value="keep">Lasciali</option>
                </select>
              </div>
            </div>
          </fieldset>

          <fieldset className="module">
            <legend>
              <span className="module-num" aria-hidden="true">2</span> Dati sensibili
            </legend>
            <Toggle label="Attivo" checked={piiOn} onChange={setPiiOn} strong />
            <p className="help">Sostituisce i dati con segnaposto come [EMAIL].</p>
            <div className={piiOn ? 'toggle-grid' : 'toggle-grid is-off'}>
              {PII_LABELS.map(([k, label]) => (
                <Toggle key={k} label={label} checked={pii[k]} onChange={(v) => setPii({ ...pii, [k]: v })} disabled={!piiOn} />
              ))}
            </div>
          </fieldset>

          <fieldset className="module">
            <legend>
              <span className="module-num" aria-hidden="true">3</span> Umanizzazione
            </legend>
            <Toggle label="Attivo" checked={humOn} onChange={setHumOn} strong />
            <p className="help">Sostituisce formule fatte e varia il ritmo delle frasi, senza inventare contenuti.</p>
            <Segmented label="Registro" options={REGISTERS} value={register} onChange={setRegister} disabled={!humOn} />
            <Segmented label="Intensità" options={LEVELS} value={level} onChange={setLevel} disabled={!humOn} />
            <button type="button" className="btn btn-ghost btn-small" onClick={newVariant} disabled={!humOn || empty}>
              Nuova variante
            </button>
          </fieldset>
        </div>

        <LlmPanel value={llm} onChange={setLlm} />
      </Collapsible>

      {!empty && <TextMetrics before={before} after={stale ? null : after} />}

      <section className="text-work" aria-label="Testo">
        <div className={`text-cols ${view === 'diff' && output !== null ? 'is-diff' : ''}`}>
          <div className="text-col">
            <div className="col-head">
              <label htmlFor={`${id}-in`} className="col-title">Originale</label>
              <span className="counter" aria-live="polite">
                {fmtInt(input.length)} caratteri, {fmtInt(countWords(input))} parole
              </span>
            </div>
            <textarea
              id={`${id}-in`}
              className="text-box"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Incolla qui il testo da pulire."
              spellCheck={false}
              data-testid="text-input"
            />
            <div className="file-row">
              <label className="btn btn-ghost btn-small file-btn">
                <FileIcon size={16} />
                Apri file di testo
                <input type="file" accept=".txt,.md,.markdown,.csv,text/plain,text/markdown,text/csv" className="visually-hidden-input" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
              </label>
              <span className="help">.txt, .md o .csv, fino a 2 MB</span>
            </div>
            {input.length > MAX_ANALYZED_CHARS && (
              <p className="note">Il testo supera i {fmtInt(MAX_ANALYZED_CHARS)} caratteri: l'analisi considera solo l'inizio.</p>
            )}
          </div>

          {view === 'diff' && output !== null ? (
            <div className="text-col">
              <div className="col-head">
                <span className="col-title">Differenze</span>
                <span className="counter legend">
                  <del>rimosso</del> <ins>aggiunto</ins>
                </span>
                {viewToggle}
              </div>
              <DiffView before={outputFor} after={output} />
            </div>
          ) : (
            <div className="text-col">
              <div className="col-head">
                <label htmlFor={`${id}-out`} className="col-title">Risultato</label>
                {output !== null && (
                  <span className="counter">
                    {fmtInt(output.length)} caratteri, {fmtInt(countWords(output))} parole
                  </span>
                )}
                {viewToggle}
              </div>
              <textarea
                id={`${id}-out`}
                ref={outRef}
                className="text-box is-output"
                value={output ?? ''}
                readOnly
                placeholder={empty ? 'Il risultato comparirà qui.' : 'Premi "Pulisci testo" per vedere il risultato.'}
                data-testid="text-output"
              />
            </div>
          )}
        </div>

        {summary && (
          <p className="run-summary" role="status">
            {describe(summary)}
          </p>
        )}
        {output !== null && stale && (
          <p className="alert alert-info stale-note" role="status" data-testid="text-stale">
            {staleness === 'input'
              ? 'Il testo originale è cambiato: premi di nuovo «Pulisci testo».'
              : 'Impostazioni cambiate dopo la pulizia: il risultato non le applica ancora. Premi di nuovo «Pulisci testo» prima di copiarlo o scaricarlo.'}
          </p>
        )}
      </section>

      {!empty && <TextMetricsDetails before={before} after={stale ? null : after} />}

      {active && (
        <ActionBar
          summary={
            empty ? (
              <span>Incolla un testo o apri un file per iniziare.</span>
            ) : (
              <span className="summary-main">{fmtInt(countWords(input))} parole</span>
            )
          }
        >
          <div className="action-group">
            <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={empty || busy} aria-label={runLabel}>
              <SparkIcon />
              <BarLabel full={runLabel} short={busy ? 'In corso…' : 'Pulisci'} />
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void copy()} disabled={output === null} aria-label="Copia testo">
              <CopyIcon />
              <BarLabel full="Copia testo" short="Copia" />
            </button>
          </div>
          <div className="action-group">
            <button type="button" className="btn btn-ghost" onClick={() => void download('txt')} disabled={output === null} aria-label="Scarica .txt">
              <DownloadIcon />
              <BarLabel full="Scarica .txt" short=".txt" />
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void download('md')} disabled={output === null} aria-label="Scarica .md">
              <DownloadIcon />
              <BarLabel full="Scarica .md" short=".md" />
            </button>
          </div>
        </ActionBar>
      )}
    </div>
  )
}

function Toggle({
  label, checked, onChange, disabled, strong,
}: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; strong?: boolean }) {
  const id = useId()
  return (
    <div className={`check ${strong ? 'check-strong' : 'check-small'}`}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{label}</label>
    </div>
  )
}

function Segmented<T extends string>({
  label, options, value, onChange, disabled,
}: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="field">
      <span className="field-label" id={id}>{label}</span>
      <div className="segmented" role="radiogroup" aria-labelledby={id}>
        {options.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} className="seg" disabled={disabled} onClick={() => onChange(v)}>
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}
