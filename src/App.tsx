import { Component, useState } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import Header from './components/Header'
import type { Tab } from './components/Header'
import { CloseIcon } from './components/Icons'
import ImageStudio from './components/ImageStudio'
import TextStudio from './components/TextStudio'
import { SessionProvider, useSession } from './state/session'

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('CleanSlate Studio:', error, info.componentStack)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="crash" role="alert">
        <h1>Qualcosa si è rotto</h1>
        <p>
          L'app ha incontrato un errore imprevisto. Nessun dato è stato inviato altrove: ricarica la pagina per
          ricominciare. Le foto e i testi non salvati andranno persi.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
          Ricarica la pagina
        </button>
      </main>
    )
  }
}

function Toasts() {
  const { toasts, dismiss } = useSession()
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span>{t.text}</span>
          <button type="button" className="toast-close" onClick={() => dismiss(t.id)} aria-label="Chiudi avviso">
            <CloseIcon />
          </button>
        </div>
      ))}
    </div>
  )
}

function Shell() {
  const { resetKey } = useSession()
  const [tab, setTab] = useState<Tab>('foto')
  return (
    <>
      <Header tab={tab} onTab={setTab} />
      <main className="app-main">
        <h1 className="sr-only">CleanSlate Studio: pulisci foto e testi prima di condividerli</h1>
        <div id="panel-foto" role="tabpanel" aria-labelledby="tab-foto" hidden={tab !== 'foto'}>
          <ImageStudio key={`img-${resetKey}`} active={tab === 'foto'} />
        </div>
        <div id="panel-testo" role="tabpanel" aria-labelledby="tab-testo" hidden={tab !== 'testo'}>
          <TextStudio key={`txt-${resetKey}`} active={tab === 'testo'} />
        </div>
      </main>
      <Toasts />
    </>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <SessionProvider>
        <Shell />
      </SessionProvider>
    </ErrorBoundary>
  )
}
