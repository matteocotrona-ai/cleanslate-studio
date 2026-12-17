import { useId } from 'react'
import type { LlmConfig } from '../lib/text/llm'
import { isArtifactHost } from '../lib/saveFile'
import { ChevronIcon } from './Icons'
import { Slider } from './SettingsPanel'

type Props = { value: LlmConfig; onChange: (c: LlmConfig) => void }

/** Optional rewrite through a local or OpenAI-compatible model. Off by default; the key lives only in memory. */
export default function LlmPanel({ value, onChange }: Props) {
  const id = useId()
  const set = (patch: Partial<LlmConfig>) => onChange({ ...value, ...patch })
  const artifact = isArtifactHost()

  return (
    <details className="llm">
      <summary>
        <span className="llm-title">
          <span className="module-num" aria-hidden="true">4</span> Riscrittura con LLM (facoltativa)
        </span>
        <span className={`chip ${value.enabled ? 'chip-on' : ''}`}>{value.enabled ? 'Attiva' : 'Spenta'}</span>
        <ChevronIcon />
      </summary>
      <div className="llm-body">
        <p className="help">
          Invia il testo, già pulito dai passi precedenti, al modello che indichi tu: è l'unico punto in cui un testo
          esce da questa pagina. Funziona con Ollama sul tuo computer o con un servizio compatibile con le API OpenAI.
        </p>
        {artifact && (
          <p className="alert alert-info">
            In questa versione pubblicata il browser blocca le connessioni verso altri indirizzi: la riscrittura con LLM
            funziona solo nella versione locale (npm run dev).
          </p>
        )}
        <div className="check">
          <input id={`${id}-on`} type="checkbox" checked={value.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <label htmlFor={`${id}-on`}>Usa il modello LLM dopo l'umanizzazione</label>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-kind`}>Tipo di servizio</label>
          <select
            id={`${id}-kind`}
            className="select"
            value={value.kind}
            onChange={(e) => {
              const kind = e.target.value as LlmConfig['kind']
              set({ kind, endpoint: kind === 'ollama' ? 'http://localhost:11434' : 'http://localhost:1234/v1' })
            }}
          >
            <option value="ollama">Ollama</option>
            <option value="openai-compatible">Compatibile OpenAI</option>
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-ep`}>Indirizzo</label>
          <input id={`${id}-ep`} className="input" type="url" inputMode="url" spellCheck={false} value={value.endpoint} onChange={(e) => set({ endpoint: e.target.value })} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-model`}>Modello</label>
          <input id={`${id}-model`} className="input" type="text" spellCheck={false} value={value.model} onChange={(e) => set({ model: e.target.value })} />
        </div>
        {value.kind === 'openai-compatible' && (
          <div className="field">
            <label className="field-label" htmlFor={`${id}-key`}>Chiave API</label>
            <input
              id={`${id}-key`}
              className="input"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={value.apiKey ?? ''}
              onChange={(e) => set({ apiKey: e.target.value || undefined })}
              aria-describedby={`${id}-key-h`}
            />
            <p id={`${id}-key-h`} className="help">Resta solo in memoria: non viene salvata e sparisce chiudendo la pagina.</p>
          </div>
        )}
        <Slider
          label="Temperatura"
          min={0}
          max={1.5}
          step={0.1}
          value={value.temperature}
          display={value.temperature.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
          onChange={(v) => set({ temperature: v })}
        />
      </div>
    </details>
  )
}
