import { useRef } from 'react'
import { useSession } from '../state/session'

export type Tab = 'foto' | 'testo'

type Props = { tab: Tab; onTab: (t: Tab) => void }

export default function Header({ tab, onTab }: Props) {
  const s = useSession()
  const dialog = useRef<HTMLDialogElement>(null)

  const openConfirm = () => {
    const d = dialog.current
    if (!d) return
    if (typeof d.showModal === 'function') d.showModal()
    else d.setAttribute('open', '')
  }
  const closeConfirm = () => {
    const d = dialog.current
    if (!d) return
    if (typeof d.close === 'function') d.close()
    else d.removeAttribute('open')
  }
  const confirmClear = () => {
    closeConfirm()
    s.clearAll()
    s.notify('Memoria svuotata: foto, testi e anteprime sono stati eliminati da questa pagina.', 'ok')
  }

  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const next: Tab = tab === 'foto' ? 'testo' : 'foto'
      onTab(next)
      document.getElementById(`tab-${next}`)?.focus()
    }
  }

  return (
    <header className="app-header">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true" />
        <span className="brand-name">CleanSlate Studio</span>
      </div>

      <div className="tabs" role="tablist" aria-label="Sezioni" onKeyDown={onTabKey}>
        {(['foto', 'testo'] as const).map((t) => (
          <button
            key={t}
            id={`tab-${t}`}
            role="tab"
            type="button"
            aria-selected={tab === t}
            aria-controls={`panel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            className="tab"
            onClick={() => onTab(t)}
          >
            {t === 'foto' ? 'Foto' : 'Testo'}
          </button>
        ))}
      </div>

      <div className="header-status">
        <span className="privacy-badge" title="Nessun file o testo lascia il tuo dispositivo">
          <span className="live-dot" aria-hidden="true" />
          Zero upload · elaborazione locale
        </span>
        <span className="session-count" aria-live="polite">
          {s.photosDone} foto · {s.textsDone} {s.textsDone === 1 ? 'testo' : 'testi'}
        </span>
      </div>

      <div className="header-actions">
        <button type="button" className="btn btn-quiet" onClick={openConfirm}>
          Svuota memoria
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={s.toggleTheme}
          aria-label={s.theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
          title={s.theme === 'dark' ? 'Tema chiaro' : 'Tema scuro'}
        >
          {s.theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
      </div>

      <dialog ref={dialog} className="confirm" aria-labelledby="confirm-title" aria-describedby="confirm-desc">
        <h2 id="confirm-title">Svuotare la memoria?</h2>
        <p id="confirm-desc">
          Elimina da questa pagina tutte le foto caricate, le versioni pulite, le anteprime e i testi, e azzera i
          contatori. Le foto già scaricate restano sul tuo dispositivo.
        </p>
        <div className="confirm-actions">
          <button type="button" className="btn btn-quiet" onClick={closeConfirm} autoFocus>
            Annulla
          </button>
          <button type="button" className="btn btn-danger" onClick={confirmClear}>
            Svuota memoria
          </button>
        </div>
      </dialog>
    </header>
  )
}

function SunIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
    </svg>
  )
}
