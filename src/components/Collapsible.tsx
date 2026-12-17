import { useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronIcon } from './Icons'

type Props = {
  title: ReactNode
  defaultOpen?: boolean
  children: ReactNode
  /** Id of the body; the toggle points at it with aria-controls. */
  id: string
  /** Heading level wrapping the toggle (default 3). */
  level?: 2 | 3
  /** Content shown at the start of the header row, outside the toggle (e.g. a switch). */
  lead?: ReactNode
  className?: string
}

/** Panel with a disclosure button; the body is removed from view with `hidden` while closed. */
export default function Collapsible({ title, defaultOpen = false, children, id, level = 3, lead, className = '' }: Props) {
  const [open, setOpen] = useState(defaultOpen)
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <section className={`collapsible ${open ? 'is-open' : ''} ${lead ? 'has-lead' : ''} ${className}`}>
      <div className="collapsible-head">
        {lead}
        <Heading className="collapsible-heading">
          <button
            type="button"
            className="collapsible-toggle"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen((o) => !o)}
          >
            <span className="collapsible-title">{title}</span>
            <ChevronIcon />
          </button>
        </Heading>
      </div>
      <div id={id} className="collapsible-body" hidden={!open}>
        {children}
      </div>
    </section>
  )
}
