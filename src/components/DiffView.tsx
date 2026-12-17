import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { diffWordsWithSpace } from 'diff'

const INVISIBLE = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu

/** Shows invisible characters as visible code points, so their removal can be seen. */
function reveal(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(INVISIBLE)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    const cp = m[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')
    out.push(
      <span key={m.index} className="cp-mark mono" title="Carattere invisibile">
        U+{cp}
      </span>,
    )
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export default function DiffView({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffWordsWithSpace(before, after, { timeout: 2000 }), [before, after])
  if (!parts) {
    return <p className="muted">Testo troppo lungo per il confronto evidenziato. Usa la vista affiancata.</p>
  }
  return (
    <div className="diff text-box" aria-label="Differenze tra originale e risultato" tabIndex={0}>
      {parts.map((p, i) =>
        p.added ? (
          <ins key={i}>{p.value}</ins>
        ) : p.removed ? (
          <del key={i}>{reveal(p.value)}</del>
        ) : (
          <span key={i}>{p.value}</span>
        ),
      )}
    </div>
  )
}
