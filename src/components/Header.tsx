import { useRef } from 'react'
import { useSession } from '../state/session'
import { LockIcon, MoonIcon, ShieldIcon, SunIcon, TrashIcon } from './Icons'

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
      <div className="header-inner">
        <div className="brand">
          <ShieldIcon />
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
          <span className="status-local" title="Zero upload: nessun file o testo lascia il tuo dispositivo">
            <LockIcon />
            Locale
          </span>
          <span className="session-count" aria-live="polite">
            <span className="count">{s.photosDone} foto</span>{' '}
            <span className="count-sep">·</span>{' '}
            <span className="count">
              {s.textsDone} {s.textsDone === 1 ? 'testo' : 'testi'}
            </span>
          </span>
        </div>

        <div className="header-actions">
          <button type="button" className="icon-btn" onClick={openConfirm} aria-label="Svuota memoria" title="Svuota memoria">
            <TrashIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={s.toggleTheme}
            aria-label={s.theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
            title={s.theme === 'dark' ? 'Tema chiaro' : 'Tema scuro'}
          >
            {s.theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
      </div>

      <dialog ref={dialog} className="confirm" aria-labelledby="confirm-title" aria-describedby="confirm-desc">
        <h2 id="confirm-title">Svuotare la memoria?</h2>
        <p id="confirm-desc">
          Elimina da questa pagina tutte le foto caricate, le versioni pulite, le anteprime e i testi, e azzera i
          contatori. Le foto già scaricate restano sul tuo dispositivo.
        </p>
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={closeConfirm} autoFocus>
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
