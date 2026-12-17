import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

export type Theme = 'dark' | 'light'
export type ToastKind = 'info' | 'ok' | 'error'
export type Toast = { id: number; text: string; kind: ToastKind }

type SessionValue = {
  photosDone: number
  textsDone: number
  /** Counts a photo once per item id, however many times it is cleaned again. */
  markPhoto: (id: string) => void
  markText: () => void
  /** Registers an object URL so "Svuota memoria" can revoke it. Returns the same URL. */
  trackUrl: (url: string) => string
  releaseUrl: (url: string | undefined) => void
  /** Bumped by clearAll(): studios are keyed on it, so every buffer and state is dropped. */
  resetKey: number
  clearAll: () => void
  toasts: Toast[]
  notify: (text: string, kind?: ToastKind) => void
  dismiss: (id: number) => void
  theme: Theme
  toggleTheme: () => void
}

const SessionContext = createContext<SessionValue | null>(null)

const THEME_KEY = 'cleanslate.theme'

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable (sandbox, private mode): settings stay for this visit only */
  }
}

function initialTheme(): Theme {
  const stored = readStored(THEME_KEY)
  if (stored === 'light' || stored === 'dark') return stored
  const fromHost = document.documentElement.getAttribute('data-theme')
  return fromHost === 'light' ? 'light' : 'dark'
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [photoIds, setPhotoIds] = useState<ReadonlySet<string>>(() => new Set())
  const [textsDone, setTextsDone] = useState(0)
  const [resetKey, setResetKey] = useState(0)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const urls = useRef(new Set<string>())
  const toastSeq = useRef(0)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  // Revoke everything if the whole app unmounts.
  useEffect(() => {
    const set = urls.current
    return () => {
      for (const u of set) URL.revokeObjectURL(u)
      set.clear()
    }
  }, [])

  const markPhoto = useCallback((id: string) => {
    setPhotoIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
  }, [])
  const markText = useCallback(() => setTextsDone((n) => n + 1), [])

  const trackUrl = useCallback((url: string) => {
    urls.current.add(url)
    return url
  }, [])
  const releaseUrl = useCallback((url: string | undefined) => {
    if (!url) return
    URL.revokeObjectURL(url)
    urls.current.delete(url)
  }, [])

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  const notify = useCallback(
    (text: string, kind: ToastKind = 'info') => {
      const id = ++toastSeq.current
      setToasts((t) => [...t.slice(-3), { id, text, kind }])
      window.setTimeout(() => dismiss(id), kind === 'error' ? 8000 : 4500)
    },
    [dismiss],
  )

  const clearAll = useCallback(() => {
    for (const u of urls.current) URL.revokeObjectURL(u)
    urls.current.clear()
    setPhotoIds(new Set())
    setTextsDone(0)
    setResetKey((k) => k + 1)
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next: Theme = t === 'dark' ? 'light' : 'dark'
      writeStored(THEME_KEY, next)
      return next
    })
  }, [])

  const value = useMemo<SessionValue>(
    () => ({
      photosDone: photoIds.size,
      textsDone,
      markPhoto,
      markText,
      trackUrl,
      releaseUrl,
      resetKey,
      clearAll,
      toasts,
      notify,
      dismiss,
      theme,
      toggleTheme,
    }),
    [photoIds, textsDone, markPhoto, markText, trackUrl, releaseUrl, resetKey, clearAll, toasts, notify, dismiss, theme, toggleTheme],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const v = useContext(SessionContext)
  if (!v) throw new Error('useSession fuori da SessionProvider')
  return v
}
