# CleanSlate Studio — Restyle nero/viola (design breve)

## Intento
L'utente vuole una grafica "pulita e professionale", nero e viola, con i pulsanti riorganizzati. Nessun pulsante specifico è un problema: l'obiettivo è meno rumore visivo e azioni sempre nello stesso posto. Funzionalità, testi e logica restano invariati.

## Obiettivi
- Palette: sfondo `#0a0a0c`, pannelli `#141418`, bordi `#26262e`, testo `#f4f4f6` / secondario `#a1a1aa`, viola `#8b5cf6` (hover `#7c3aed`, testo su viola bianco), rischio `#f87171` tenue, verificato viola chiaro `#c4b5fd`. Tema chiaro: bianco `#ffffff`, pannelli `#f6f6f8`, testo `#18181b`, viola `#6d28d9` (contrasto AA). Nessuna sfumatura, nessuna ombra pesante.
- Tipografia: Inter (Google Fonts), pesi 400/600; titoli piccoli (20–28px). Mono (JetBrains Mono) solo per offset/codici.
- Layout Foto: header minimale (nome, schede Foto/Testo, a destra stato "Locale" + icona Svuota memoria + icona tema); area di caricamento centrata; sotto, riga con interruttore "Pixel intatti" + pulsante "Impostazioni" che apre un pannello a scomparsa; anteprima grande con slider; riga di stato (GPS rimosso · C2PA rimosso · Verificato); sezioni richiudibili (Metadati trovati, Blocchi del file, Come funziona e limiti); coda foto come striscia di miniature orizzontale sopra l'anteprima.
- Barra azioni fissa in basso (sticky, full width, sfondo pannello, bordo superiore): Foto → conteggio + "Pulisci tutte" (primario viola) + "Scarica" + "Scarica ZIP"; Testo → "Pulisci testo" (primario) + "Copia" + ".txt" + ".md". Su mobile la barra resta in basso, pulsanti a icona+etichetta corta.
- Layout Testo: due colonne Originale | Risultato (una su mobile), riga metriche compatta sopra, moduli (Pulizia, Dati sensibili, Umanizzazione, LLM) in un pannello a scomparsa "Opzioni".
- Rimuovere il concetto "lavagna/gesso" e l'animazione di cancellatura; transizioni discrete (150 ms) solo su apertura pannelli; nulla sotto prefers-reduced-motion.

## Non-obiettivi
Nessuna modifica a src/lib/**, alla pipeline, ai testi italiani esistenti (salvo etichette dei nuovi contenitori), alle funzioni.

## Anti-obiettivi
Perdita di funzioni o controlli; contrasto sotto AA; scroll orizzontale a 360px; test e2e/smoke che smettono di passare.

## Approcci
1. Solo nuovi colori sui token esistenti — rapido ma non cambia la disposizione richiesta.
2. Restyle completo di styles.css + riorganizzazione dei componenti (scelto): barra azioni fissa, pannelli a scomparsa, coda a striscia.
3. Libreria UI (es. shadcn/Tailwind) — dipendenze e riscrittura sproporzionate.

## Lasciato al builder
Spaziature esatte, icone (SVG inline semplici), dettagli di stato hover/focus (focus ring viola 2px).
