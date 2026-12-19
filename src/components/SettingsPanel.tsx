import { useId } from 'react'
import type { ReactNode } from 'react'
import { PRESETS } from '../lib/image/presets'
import type { PixelOptions, PresetId } from '../lib/image/presets'
import type { ImageSettings } from '../state/imageSettings'

type Props = { value: ImageSettings; onChange: (s: ImageSettings) => void }

const PRESET_ORDER: { id: PresetId; label: string; title: string }[] = [
  { id: 'metadata', label: 'Solo metadati', title: 'Ricodifica senza altre trasformazioni' },
  { id: 'light', label: 'Leggero', title: 'Modifiche minime, invisibili a occhio' },
  { id: 'balanced', label: 'Bilanciato', title: 'Compromesso consigliato' },
  { id: 'max', label: 'Massimo', title: 'Trasformazioni più forti, sempre discrete' },
]

const fmt = (n: number, digits = 1) => n.toLocaleString('it-IT', { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** "Pixel intatti" switch with its explanation; lives outside the collapsible settings. */
export function PixelSwitch({ value, onChange }: Props) {
  const helpId = useId()
  return (
    <div className={`pixel-switch ${value.pixelIntact ? 'is-on' : ''}`}>
      <button
        type="button"
        role="switch"
        aria-checked={value.pixelIntact}
        aria-describedby={helpId}
        className="switch"
        onClick={() => onChange({ ...value, pixelIntact: !value.pixelIntact })}
      >
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
        <span className="switch-label">Pixel intatti</span>
      </button>
      <p id={helpId} className="help">
        {value.pixelIntact
          ? 'Rimuove solo i metadati. I pixel restano identici bit per bit, nessuna ricompressione.'
          : "Ricodifica l'immagine e applica le trasformazioni anti-riconoscimento scelte."}
      </p>
    </div>
  )
}

export default function SettingsPanel({ value, onChange }: Props) {
  const set = (patch: Partial<ImageSettings>) => onChange({ ...value, ...patch })
  const setPixel = (patch: Partial<PixelOptions>) => set({ preset: 'custom', pixel: { ...value.pixel, ...patch } })
  const p = value.pixel

  return (
    <div className="settings">
      <div className="settings-checks">
        {value.pixelIntact && (
          <Check
            label="Mantieni l'orientamento"
            help="Conserva solo il tag di rotazione delle foto JPEG, così la foto non appare girata. Non contiene dati personali."
            checked={value.keepOrientation}
            onChange={(v) => set({ keepOrientation: v })}
          />
        )}
        <Check
          label="Mantieni il profilo colore (ICC)"
          help="Senza profilo colore, le foto Display P3 (es. iPhone) possono apparire leggermente meno sature. Il profilo può indicare il modello di dispositivo."
          checked={value.keepICC}
          onChange={(v) => set({ keepICC: v })}
        />
        <Check
          label="Nome file neutro"
          help="Salva come foto-pulita-1.jpg, foto-pulita-2.jpg… invece del nome originale, che spesso contiene data e ora dello scatto (es. IMG_20240512_143522)."
          checked={value.neutralName}
          onChange={(v) => set({ neutralName: v })}
        />
      </div>

      {!value.pixelIntact && (
        <div className="anti">
          <fieldset className="segmented-field">
            <legend>Modalità anti-riconoscimento</legend>
            <div className="segmented" role="radiogroup" aria-label="Preset">
              {PRESET_ORDER.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={value.preset === o.id}
                  title={o.title}
                  className="seg"
                  onClick={() => set({ preset: o.id, pixel: { ...PRESETS[o.id], format: value.pixel.format } })}
                >
                  {o.label}
                </button>
              ))}
            </div>
            {value.preset === 'custom' && <p className="help">Impostazioni personalizzate.</p>}
          </fieldset>

          <Group
            label="Ricampionamento"
            help="Riduce e riporta la foto alla sua dimensione: altera la griglia dei pixel."
            enabled={p.resample.enabled}
            onToggle={(v) => setPixel({ resample: { ...p.resample, enabled: v } })}
          >
            <Slider
              label="Scala intermedia"
              min={0.9}
              max={1}
              step={0.01}
              value={p.resample.scale}
              display={`${Math.round(p.resample.scale * 100)}%`}
              onChange={(v) => setPixel({ resample: { ...p.resample, scale: v } })}
            />
          </Group>

          <Group
            label="Micro-rumore"
            help="Rumore quasi invisibile, più forte sui bordi che sulle zone uniformi."
            enabled={p.noise.enabled}
            onToggle={(v) => setPixel({ noise: { ...p.noise, enabled: v } })}
          >
            <Slider
              label="Intensità"
              min={0.5}
              max={4}
              step={0.5}
              value={p.noise.strength}
              display={`${fmt(p.noise.strength)} livelli su 255`}
              onChange={(v) => setPixel({ noise: { ...p.noise, strength: v } })}
            />
            <Check small label="Anche sul colore" checked={p.noise.chroma} onChange={(v) => setPixel({ noise: { ...p.noise, chroma: v } })} />
            <Check small label="Adattivo ai bordi" checked={p.noise.edgeAware} onChange={(v) => setPixel({ noise: { ...p.noise, edgeAware: v } })} />
          </Group>

          <Group
            label="Micro-ritaglio e rotazione"
            help="Sposta di poco l'allineamento spaziale dell'immagine."
            enabled={p.geometry.enabled}
            onToggle={(v) => setPixel({ geometry: { ...p.geometry, enabled: v } })}
          >
            <Slider
              label="Ritaglio per lato"
              min={0.2}
              max={2}
              step={0.1}
              value={p.geometry.cropPct}
              display={`${fmt(p.geometry.cropPct)}%`}
              onChange={(v) => setPixel({ geometry: { ...p.geometry, cropPct: v } })}
            />
            <Slider
              label="Rotazione"
              min={-0.8}
              max={0.8}
              step={0.1}
              value={p.geometry.rotateDeg}
              display={`${fmt(p.geometry.rotateDeg)}°`}
              onChange={(v) => setPixel({ geometry: { ...p.geometry, rotateDeg: v } })}
            />
          </Group>

          <Group
            label="Jitter frequenziale"
            help="Disturba le medie e alte frequenze su cui si basano gli hash percettivi."
            enabled={p.jitter.enabled}
            onToggle={(v) => setPixel({ jitter: { ...p.jitter, enabled: v } })}
          >
            <Slider
              label="Quantità"
              min={0}
              max={1}
              step={0.05}
              value={p.jitter.amount}
              display={`${Math.round(p.jitter.amount * 100)}%`}
              onChange={(v) => setPixel({ jitter: { ...p.jitter, amount: v } })}
            />
          </Group>

          <div className="field">
            <Slider
              label="Qualità JPEG/WebP"
              min={0.75}
              max={0.98}
              step={0.01}
              value={p.quality}
              disabled={p.format === 'png'}
              display={p.format === 'png' ? 'PNG senza perdita' : String(Math.round(p.quality * 100))}
              onChange={(v) => set({ pixel: { ...p, quality: v } })}
            />
          </div>

          <SelectFormat value={p.format} onChange={(f) => set({ pixel: { ...p, format: f } })} />
        </div>
      )}

      <p className="help note">Le foto HEIC vengono sempre convertite in JPEG: in quel caso i pixel vengono ricodificati.</p>
    </div>
  )
}

function SelectFormat({ value, onChange }: { value: PixelOptions['format']; onChange: (f: PixelOptions['format']) => void }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">Formato di uscita</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value as PixelOptions['format'])}>
        <option value="keep">Come l'originale</option>
        <option value="jpeg">JPEG</option>
        <option value="png">PNG</option>
        <option value="webp">WebP</option>
      </select>
    </div>
  )
}

function Check({
  label, help, checked, onChange, small,
}: { label: string; help?: string; checked: boolean; onChange: (v: boolean) => void; small?: boolean }) {
  const id = useId()
  return (
    <div className={`check ${small ? 'check-small' : ''}`}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={help ? `${id}-h` : undefined} />
      <label htmlFor={id}>{label}</label>
      {help && <p id={`${id}-h`} className="help">{help}</p>}
    </div>
  )
}

function Group({
  label, help, enabled, onToggle, children,
}: { label: string; help: string; enabled: boolean; onToggle: (v: boolean) => void; children: ReactNode }) {
  const id = useId()
  return (
    <div className={`group ${enabled ? '' : 'is-off'}`}>
      <div className="check">
        <input id={id} type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} aria-describedby={`${id}-h`} />
        <label htmlFor={id}>{label}</label>
        <p id={`${id}-h`} className="help">{help}</p>
      </div>
      {enabled && <div className="group-body">{children}</div>}
    </div>
  )
}

export function Slider({
  label, min, max, step, value, display, onChange, disabled,
}: {
  label: string
  min: number
  max: number
  step: number
  value: number
  display: string
  onChange: (v: number) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className={`slider-field ${disabled ? 'is-disabled' : ''}`}>
      <div className="slider-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id} className="slider-value">{display}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={display}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  )
}
