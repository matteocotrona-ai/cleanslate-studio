import type { ReactNode } from 'react'

/** Fixed bottom bar with the actions of the active tab: summary on the left, buttons on the right. */
export default function ActionBar({ children, summary }: { children: ReactNode; summary?: ReactNode }) {
  return (
    <footer className="action-bar" role="toolbar" aria-label="Azioni">
      <div className="action-bar-inner">
        {summary !== undefined && <div className="action-summary">{summary}</div>}
        <div className="action-buttons">{children}</div>
      </div>
    </footer>
  )
}

/** Button label that shortens on narrow screens; pass the full name as aria-label on the button. */
export function BarLabel({ full, short }: { full: string; short: string }) {
  return (
    <>
      <span className="label-full" aria-hidden="true">{full}</span>
      <span className="label-short" aria-hidden="true">{short}</span>
    </>
  )
}
