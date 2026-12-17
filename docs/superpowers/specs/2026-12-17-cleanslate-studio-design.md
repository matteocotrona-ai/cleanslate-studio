# CleanSlate Studio — Design

## Intento
Strumento personale privacy-first per ripulire **foto** e **testi** prima di condividerli.
Il comportamento di base delle foto ricalca il funzionamento dei servizi tipo "deletefootprints":
carichi → vedi i metadati (con evidenza dei segnali AI) → rimuovi tutto → scarichi, **senza toccare i pixel**.
In più: modalità opzionali anti-riconoscimento (che modificano i pixel) e un modulo testi completo.

## Obiettivi
- Elaborazione nel browser: nessun file/testo inviato a server (l'app può scaricare librerie/asset, ma non carica dati utente).
- **Impostazione "Pixel intatti"** (default ON): rimozione metadati lossless a livello di byte per JPEG / PNG / WebP — nessuna ricompressione, i dati immagine restano identici bit per bit.
- Rilevamento in evidenza dei segnali AI: C2PA/JUMBF (JPEG APP11, PNG `caBX`, WebP `C2PA`), IPTC `DigitalSourceType = trainedAlgorithmicMedia`, PNG `parameters`/`prompt`/`workflow` (Stable Diffusion/ComfyUI), Software/CreatorTool AI (Midjourney, DALL·E, Firefly, ecc.).
- Verifica post-pulizia sul blob generato (riparsing) e report Prima/Dopo.
- Modalità "Anti-riconoscimento" (Pixel intatti OFF): pipeline canvas con correzione orientamento EXIF, preset Leggero/Bilanciato/Massimo + controlli granulari (ricampionamento, micro-rumore adattivo ai bordi, micro-crop, micro-rotazione, jitter frequenziale), qualità 0.75–0.98.
- Confronto Prima/Dopo con slider, affiancato, zoom 100/200/400%; download singolo e ZIP.
- HEIC/HEIF: convertito in JPEG (con avviso esplicito che i pixel vengono ricodificati).
- Modulo testi: metriche, caratteri nascosti, pattern LLM IT/EN, indice euristico 0–100 con formula visibile; pipeline pulizia / PII / umanizzazione (3 registri × 3 livelli) offline; hook LLM opzionale (Ollama / API OpenAI-compatibile) disattivato di default; diff, Prima/Dopo, copia / .txt / .md.
- Header privacy: badge stato, contatori sessione, "Svuota memoria" che revoca ObjectURL e azzera stato.
- Tema scuro default + chiaro, responsive.

## Non-obiettivi
- Nessuna garanzia di immunità contro riconoscimento facciale / detector: dichiarato nel pannello trasparenza.
- Nessuna rimozione di watermark invisibili nei pixel (es. SynthID) in modalità Pixel intatti.
- Nessun backend, nessun account.

## Anti-obiettivi
- Promettere "non rilevabile" o presentare l'indice AI come verdetto.
- Corrompere il file (rotazione persa in modalità canvas, PNG con CRC errati, WebP con header RIFF incoerente).
- Inviare file/testi a terzi senza azione esplicita dell'utente.

## Approcci considerati
1. **File HTML singolo, zero dipendenze** — massima autosufficienza, ma l'utente ha chiesto cartelle e accetta la rete.
2. **Vite + React + TypeScript (scelto)** — progetto organizzato in cartelle, librerie collaudate, test con Vitest, build statica pubblicabile.
3. **Solo canvas re-encode** — semplice ma ricomprime sempre: incompatibile con "Pixel intatti".

## Decisioni
- Stack: Vite + React + TS. Librerie: `exifr` (lettura metadati), `fflate` (ZIP), `diff` (diff testo), `heic2any` (HEIC, caricato on-demand).
- Stripper lossless scritto in casa (`src/lib/image/strip.ts`):
  - JPEG: tiene SOI, DQT, DHT, SOF*, DRI, SOS + scan, EOI, APP0 JFIF; rimuove APP1–APP15, COM. Opzione "mantieni profilo ICC" (APP2 ICC_PROFILE) default OFF; l'orientamento EXIF viene perso → opzione "mantieni solo l'orientamento" scrivendo un APP1 EXIF minimale con il solo tag 0x0112 (default ON, per non far apparire la foto ruotata).
  - PNG: tiene IHDR, PLTE, IDAT, IEND, tRNS, gAMA, cHRM, sRGB, sBIT, pHYs (opzionale); rimuove tEXt, zTXt, iTXt, eXIf, tIME, caBX, iCCP (salvo opzione ICC) e chunk ancillari sconosciuti.
  - WebP: RIFF; rimuove EXIF, XMP , C2PA e chunk sconosciuti; mantiene ICCP solo se richiesto; aggiorna i flag VP8X e la dimensione RIFF.
- Parser segmenti proprio (`src/lib/image/inspect.ts`) per elencare blocchi strutturali + `exifr` per i valori leggibili.
- Rilevatore AI (`src/lib/image/aiSignals.ts`).
- Testi: moduli puri in `src/lib/text/*` con test.

## Lasciato al builder
Dettagli di UI, palette, testi microcopy, euristiche precise di umanizzazione e pesi dell'indice (purché visibili nell'app).
