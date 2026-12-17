# CleanSlate Studio

Strumento **privacy-first** che gira interamente nel browser: rimuove i metadati dalle foto (EXIF, GPS, XMP, IPTC, Content Credentials C2PA…) e ripulisce/analizza i testi (caratteri invisibili, formattazione, dati personali, segnali tipici dei testi generati da AI). Nessun server: i file non vengono caricati da nessuna parte.

## Funzionalità

**Foto** (JPEG, PNG, WebP; HEIC via conversione)
- **Ispezione dei metadati**: report con i dati sensibili trovati (posizione GPS con link a OpenStreetMap, dispositivo, autore, software…) e tabella dei blocchi del file.
- **Rimozione lossless «Pixel intatti»** (default): vengono tolti solo i blocchi di metadati; i dati immagine (scan JPEG, IDAT PNG, VP8/VP8L/ALPH WebP) restano identici byte per byte, senza ricompressione. Per i JPEG si può mantenere un APP1 minimale con il solo tag di orientamento, così la foto non appare ruotata.
- **Segnali AI / C2PA**: rileva Content Credentials, sorgente digitale IPTC «generato da AI», parametri di generatori (es. chunk di testo PNG di Stable Diffusion/ComfyUI) e nomi di strumenti noti.
- **Modalità anti-riconoscimento** (Pixel intatti spento): ricodifica via canvas con preset (Solo metadati, Leggero, Bilanciato, Massimo) e controlli manuali: ricampionamento, micro-rumore (anche sul colore, adattivo ai bordi), micro-ritaglio e micro-rotazione, jitter frequenziale, qualità e formato di uscita.
- **Confronto** prima/dopo con slider, verifica automatica del risultato, download singolo o **ZIP** di tutta la coda.

**Testo**
- **Diagnostica**: parole, frasi, burstiness (variazione del ritmo), caratteri nascosti con codice e conteggio, trattini lunghi, cliché.
- **Indice AI euristico 0–100**, sempre mostrato come «stima euristica» con la formula visibile. Somma di sei componenti: uniformità del ritmo (max 25), cliché per 1000 parole (max 25), trattini lunghi (max 15), formattazione rigida con elenchi/grassetti (max 15), caratteri invisibili (max 10), lunghezza media delle frasi (max 10).
- **Pulizia**: caratteri invisibili, spazi e a capo, punteggiatura, emoji, markdown → prosa, trattini lunghi.
- **Dati personali (PII)**: e-mail, telefoni, link, IP, date, codice fiscale/IBAN/P.IVA, carte, nomi (sperimentale) sostituiti da segnaposto come `[EMAIL]`.
- **Umanizzazione offline** (3 registri × 3 livelli), senza rete.
- **Hook LLM opzionale** (Ollama o API compatibile OpenAI), spento di default.
- Diff prima/dopo, copia, export `.txt` / `.md`.

## Avvio in locale

Requisiti: Node ≥ 20.

```bash
npm install && npm run dev        # sviluppo
npm run build && npm run preview  # build di produzione + anteprima
npm run build:single              # file unico: dist-single/index.html (apribile con doppio clic)
npm test                          # test unitari (Vitest)
npm run build && npm run e2e      # test end-to-end con Playwright (richiede la build)
python3 scripts/make_fixtures.py  # rigenera le immagini di prova in tests/fixtures
```

`npm run e2e` serve `dist/` con `vite preview`, carica le fixture, scarica i file puliti e li verifica con il parser del progetto e con Pillow (`scripts/verify_pixels.py`); controlla anche che l'app non faccia upload. Richiede Playwright con Chromium installato e `python3` con Pillow.

## Architettura

```
src/
  main.tsx, App.tsx          entry point e layout a schede (Foto / Testo)
  styles.css                 tema scuro (default) e chiaro
  components/
    Header.tsx               schede, contatori di sessione, «Svuota memoria», tema
    ImageStudio.tsx          drop zone, coda, azioni di gruppo (Pulisci tutte, ZIP)
    ImageCard.tsx            report prima/dopo, azioni per singola foto
    useImageQueue.ts         stato e orchestrazione della coda foto
    SettingsPanel.tsx        Pixel intatti, preset e controlli anti-riconoscimento
    CompareView.tsx          slider di confronto
    MetadataList.tsx, TransparencyPanel.tsx   elenco metadati e spiegazioni
    TextStudio.tsx, TextMetrics.tsx, DiffView.tsx, LlmPanel.tsx   modulo testo
  lib/
    image/
      bytes.ts               utilità di lettura/scrittura binaria
      inspect.ts             parser a blocchi di JPEG/PNG/WebP (+ rilevamento HEIC)
      strip.ts               rimozione lossless, impronta dei dati immagine, verifyClean
      metadata.ts            lettura leggibile dei metadati (exifr + XMP/PNG text)
      aiSignals.ts           segnali AI / C2PA
      presets.ts             opzioni pixel e preset
      render.ts              canvas: orientamento, ritaglio/rotazione, rumore, jitter, encode
      pipeline.ts            analisi e pulizia (lossless o ricodifica) con verifica
    text/
      analyze.ts             metriche e indice AI euristico
      patterns.ts            caratteri nascosti e cliché IT/EN
      clean.ts, pii.ts, humanize.ts, llm.ts
    saveFile.ts              salvataggio (API della piattaforma se presente, altrimenti <a download>)
    zip.ts                   ZIP (fflate) con nomi univoci
  state/                     impostazioni, sessione, localStorage protetto
```

**Pipeline «Pixel intatti» (lossless)**: `inspect` elenca i blocchi → `strip` copia solo i blocchi da conservare (dati immagine, struttura, opzionalmente orientamento/ICC) ricalcolando CRC PNG, dimensioni RIFF e flag VP8X → `verifyClean` riesamina l'output e controlla che non resti nulla → confronto dell'impronta dei dati immagine con l'originale.

**Pipeline «anti-riconoscimento»**: decodifica (`createImageBitmap` con `imageOrientation: 'none'`, con fallback e rilevamento dell'orientamento già applicato dal browser) → raddrizzamento secondo EXIF → trasformazioni scelte nel canvas (ridimensionamento sicuro oltre 40 MP) → encode JPEG/WebP/PNG → `strip` sul risultato → `verifyClean`. HEIC viene sempre ricodificato.

## Librerie e API del browser

| Cosa | Perché |
|---|---|
| **exifr** | lettura leggibile di EXIF/GPS/XMP/IPTC per il report |
| **fflate** | creazione dello ZIP in locale, senza dipendenze pesanti |
| **diff** | vista delle differenze nel testo |
| **heic2any** | conversione HEIC → JPEG, caricata solo quando serve |
| **React 19 / Vite** | UI e build |
| **Parser e stripper binari propri** | servono rimozione lossless e riconoscimento C2PA, che nessuna libreria copre insieme per JPEG, PNG e WebP |
| Canvas / OffscreenCanvas, `createImageBitmap` (`imageOrientation: 'none'`) | ricodifica e trasformazioni pixel |
| Blob / `URL.createObjectURL` + `revokeObjectURL` | anteprime e download senza server; gli URL vengono rilasciati |
| Clipboard, File API, drag & drop | copia del testo, apertura file, trascinamento foto |
| `localStorage` (protetto da try/catch) | solo tema e impostazioni |

## Privacy

- **Zero upload**: foto e testi non lasciano il dispositivo. L'unica richiesta di rete della pagina sono i caratteri di Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`). L'hook LLM invia il testo solo se lo attivi, e solo all'endpoint che scegli.
- **Cosa viene rimosso** (in modalità «Pixel intatti»): JPEG — APP1 EXIF/XMP, APP13 IPTC/Photoshop, C2PA (JUMBF in APP11), commenti, ICC (opzionale) e altri segmenti applicativi; PNG — chunk eXIf, testo (tEXt/zTXt/iTXt), C2PA (caBX), ICC opzionale e altri chunk ausiliari; WebP — chunk EXIF, XMP, C2PA, ICC opzionale. In modalità ricodifica i metadati non vengono mai copiati.
- **Verifica**: dopo ogni pulizia il file prodotto viene rianalizzato (`verifyClean`) e il risultato è mostrato nell'interfaccia; `npm run e2e` la ripete in modo indipendente con Pillow sui file scaricati.

## Limiti reali

- **Nessuna immunità** contro riconoscimento facciale o detector di immagini AI: le modifiche anti-riconoscimento sono lievi e non danno alcuna garanzia.
- **Filigrane invisibili nei pixel** (es. SynthID) non vengono toccate in «Pixel intatti», perché i pixel restano identici.
- L'**indice AI del testo è un'euristica**, non una prova: può dare falsi positivi e falsi negativi.
- **HEIC viene ricodificato** (non esiste rimozione lossless per HEIC).
- Senza profilo ICC (default), le foto **Display P3** (es. iPhone) possono apparire un po' meno sature; attiva «Mantieni il profilo colore» se serve, tenendo presente che il profilo può indicare il dispositivo.
- Elaborazione sul thread principale: file molto grandi o code lunghe possono rallentare la pagina (limite 80 MB per foto).

## Roadmap

- Web Worker per file pesanti e batch.
- Decoder WASM (libheif, mozjpeg) per HEIC/AVIF lossless.
- Metadati di AVIF, HEIC, TIFF, PDF, DOCX.
- Modelli locali via WebGPU / ONNX Runtime Web: un piccolo LLM per la riscrittura (es. WebLLM) e rilevamento volti per sfocarli.
- Misuratore di distanza percettiva (pHash/dHash prima/dopo) per quantificare l'effetto anti-riconoscimento.
- PWA installabile e offline.
- CSP con `connect-src 'self'`.
