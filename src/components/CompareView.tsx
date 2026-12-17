import { useCallback, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

type Props = {
  beforeUrl?: string
  afterUrl?: string
  name: string
  /** > 0 after a clean: mounts the one-shot wipe band. */
  wipeKey: number
}

type Mode = 'slider' | 'side'
const ZOOMS = [1, 2, 4] as const

export default function CompareView({ beforeUrl, afterUrl, name, wipeKey }: Props) {
  const [mode, setMode] = useState<Mode>('slider')
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(1)
  const [pos, setPos] = useState(50)
  const [aspect, setAspect] = useState(1.5)
  const [broken, setBroken] = useState(false)
  const canvasRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const left = useRef<HTMLDivElement>(null)
  const right = useRef<HTMLDivElement>(null)

  const setFromX = useCallback((clientX: number) => {
    const r = canvasRef.current?.getBoundingClientRect()
    if (!r || r.width === 0) return
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)))
  }, [])

  const onHandleKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2
    let next: number | null = null
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = pos - step
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = pos + step
    else if (e.key === 'PageDown') next = pos - 10
    else if (e.key === 'PageUp') next = pos + 10
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = 100
    if (next !== null) {
      e.preventDefault()
      setPos(Math.min(100, Math.max(0, next)))
    }
  }

  // Copy the scroll position to the other pane; equal positions stop the ping-pong.
  const sync = (from: 'l' | 'r') => {
    const a = from === 'l' ? left.current : right.current
    const b = from === 'l' ? right.current : left.current
    if (!a || !b) return
    if (b.scrollLeft !== a.scrollLeft) b.scrollLeft = a.scrollLeft
    if (b.scrollTop !== a.scrollTop) b.scrollTop = a.scrollTop
  }

  if (!beforeUrl) {
    return (
      <div className="compare compare-empty">
        <p>Anteprima non disponibile per questo file.</p>
      </div>
    )
  }

  const canvasStyle = { '--zoom': zoom, '--aspect': aspect } as CSSProperties
  const onImgLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget
    if (w && h) setAspect(w / h)
  }
  const wipe = wipeKey > 0 ? <span key={wipeKey} className="wipe-band" aria-hidden="true" /> : null
  // HEIC originals cannot be shown by most browsers: then only the converted result is shown.
  const hasAfter = !!afterUrl && !broken
  const single = broken ? afterUrl : beforeUrl
  const placeholder = broken && !afterUrl && (
    <div className="compare-placeholder">Il browser non sa mostrare questo formato (HEIC): l'anteprima comparirà dopo la conversione.</div>
  )

  return (
    <div className="compare">
      <div className="compare-tools">
        <div className="segmented segmented-small" role="radiogroup" aria-label="Modalità di confronto" hidden={!hasAfter}>
          {(['slider', 'side'] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} className="seg" onClick={() => setMode(m)}>
              {m === 'slider' ? 'Slider' : 'Affiancate'}
            </button>
          ))}
        </div>
        <div className="segmented segmented-small" role="radiogroup" aria-label="Zoom">
          {ZOOMS.map((z) => (
            <button key={z} type="button" role="radio" aria-checked={zoom === z} className="seg" onClick={() => setZoom(z)}>
              {z * 100}%
            </button>
          ))}
        </div>
      </div>

      {(!hasAfter || mode === 'slider') && (
        <div className="compare-stage">
          {placeholder}
          <div className="compare-canvas" style={canvasStyle} ref={canvasRef} onClick={(e) => hasAfter && setFromX(e.clientX)}>
            {single && (
              <img
                key={single}
                src={single}
                alt={broken ? `${name}, versione pulita` : `${name}, originale`}
                onLoad={onImgLoad}
                onError={() => !broken && setBroken(true)}
                draggable={false}
              />
            )}
            {hasAfter && (
              <>
                <img
                  className="compare-after"
                  src={afterUrl}
                  alt={`${name}, versione pulita`}
                  style={{ clipPath: `inset(0 0 0 ${pos}%)` }}
                  draggable={false}
                />
                <span className="compare-tag compare-tag-before" aria-hidden="true">Prima</span>
                <span className="compare-tag compare-tag-after" aria-hidden="true">Dopo</span>
                <div
                  className="compare-handle"
                  style={{ left: `${pos}%` }}
                  role="slider"
                  tabIndex={0}
                  aria-label="Confronto prima e dopo"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(pos)}
                  aria-valuetext={`${Math.round(pos)}% originale a sinistra, resto versione pulita`}
                  onKeyDown={onHandleKey}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => {
                    dragging.current = true
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => dragging.current && setFromX(e.clientX)}
                  onPointerUp={(e) => {
                    dragging.current = false
                    e.currentTarget.releasePointerCapture(e.pointerId)
                  }}
                  onPointerCancel={() => (dragging.current = false)}
                >
                  <span className="compare-grip" aria-hidden="true" />
                </div>
              </>
            )}
            {wipe}
          </div>
        </div>
      )}

      {hasAfter && mode === 'side' && (
        <div className="compare-side">
          <figure>
            <figcaption>Prima</figcaption>
            <div className="compare-stage" ref={left} onScroll={() => sync('l')}>
              <div className="compare-canvas" style={canvasStyle}>
                <img src={beforeUrl} alt={`${name}, originale`} onLoad={onImgLoad} onError={() => setBroken(true)} draggable={false} />
              </div>
            </div>
          </figure>
          <figure>
            <figcaption>Dopo</figcaption>
            <div className="compare-stage" ref={right} onScroll={() => sync('r')}>
              <div className="compare-canvas" style={canvasStyle}>
                <img src={afterUrl} alt={`${name}, versione pulita`} draggable={false} />
                {wipe}
              </div>
            </div>
          </figure>
        </div>
      )}
    </div>
  )
}
