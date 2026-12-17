# CleanSlate Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web app privacy-first che rimuove metadati dalle foto (lossless di default, "Pixel intatti"), offre modalità anti-riconoscimento opzionali e sanitizza/umanizza testi, tutto nel browser.

**Architecture:** Vite + React + TS. Logica pura e testabile in `src/lib/**` (parser/stripper binari, analisi testo); UI in `src/components/**`; stato sessione in `src/state/session.tsx`. Il canvas è usato solo quando "Pixel intatti" è OFF o per HEIC.

**Tech Stack:** Vite 6, React 18, TypeScript 5, Vitest, exifr, fflate, diff, heic2any (lazy), Playwright (preinstallato) per e2e.

**Spec:** `docs/superpowers/specs/2026-12-17-cleanslate-studio-design.md`

## Global Constraints
- Nessun `fetch`/XHR con dati utente; unica eccezione l'hook LLM attivato esplicitamente.
- "Pixel intatti" default ON: output JPEG/PNG/WebP con dati immagine (scan JPEG, IDAT PNG, VP8/VP8L/ALPH WebP) identici byte per byte.
- Qualità canvas JPEG/WebP: range 0.75–0.98, default 0.92; PNG lossless.
- Rumore 0.5–4 livelli/255; micro-crop 0.2–2.0%; micro-rotazione −0.8°…+0.8°.
- Indice AI testo 0–100, sempre etichettato "stima euristica".
- UI in italiano; tema scuro default.

## Review Focus
- JPEG con EXIF orientamento 6/8 in modalità Pixel intatti → la foto non deve apparire ruotata: `keepOrientation` (default ON) riscrive APP1 minimale con il solo tag 0x0112. Test in Task 3.
- File troncato/corrotto o con estensione falsa → errore leggibile, nessun crash della coda. Test in Task 2 (`inspect` lancia `UnsupportedFormatError`/`CorruptFileError`).
- PNG/WebP dopo strip devono restare validi (CRC, dimensione RIFF, flag VP8X). Test in Task 3.
- Immagini enormi in modalità canvas (> 40 MP) → ridimensionamento sicuro con avviso. Test in Task 5 (`safeCanvasSize`).
- Testo vuoto o > 200 000 caratteri → messaggio, nessun blocco UI. Test in Task 6 (`analyze('')` restituisce metriche zero).

---

### Task 1: Scaffold + fixtures
**Files:** `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `scripts/make_fixtures.py`, `tests/fixtures/*`
- [ ] Creare progetto Vite React-TS, aggiungere vitest, exifr, fflate, diff, heic2any.
- [ ] `scripts/make_fixtures.py` (Pillow): `gps.jpg` (EXIF con GPS 45.4642,9.19, Make/Model, Orientation=6, COM, XMP con `DigitalSourceType trainedAlgorithmicMedia`, APP11 JUMBF `c2pa`), `ai.png` (tEXt `parameters`, iTXt XMP, eXIf, caBX), `meta.webp` (VP8X + EXIF + XMP).
- [ ] `npm run test` gira (0 test) e `npm run build` compila. Commit.

### Task 2: Segment inspector
**Files:** `src/lib/image/inspect.ts`, `tests/inspect.test.ts`
**Produces:** `detectFormat(buf: Uint8Array): 'jpeg'|'png'|'webp'|'heic'|null`; `inspect(buf): { format; blocks: Block[] }` con `Block = { kind: string; label: string; offset: number; length: number; category: 'image'|'structure'|'exif'|'xmp'|'iptc'|'icc'|'c2pa'|'text'|'comment'|'other' }`; errori `UnsupportedFormatError`, `CorruptFileError`.
- [ ] Test: `gps.jpg` contiene blocchi `exif`, `xmp`, `comment`, `c2pa`; `ai.png` contiene `text`, `exif`, `c2pa`; `meta.webp` contiene `exif`, `xmp`; buffer `[1,2,3]` → `UnsupportedFormatError`; JPEG troncato a 50 byte → `CorruptFileError`.
- [ ] Implementare, test verdi, commit.

### Task 3: Lossless stripper
**Files:** `src/lib/image/strip.ts`, `tests/strip.test.ts`
**Produces:** `strip(buf, opts: { keepOrientation: boolean; keepICC: boolean }): Uint8Array`; `imageDataFingerprint(buf): Uint8Array[]` (blocchi immagine per confronto).
- [ ] Test: dopo strip `inspect` non ha blocchi `exif|xmp|iptc|c2pa|text|comment` (eccetto APP1 orientamento se richiesto, che contiene solo tag 0x0112 = 6); `imageDataFingerprint` uguale prima/dopo per tutti e 3 i formati; CRC PNG validi; RIFF size = file length − 8; VP8X flag EXIF/XMP azzerati; decodifica Pillow dell'output identica pixel per pixel (test python `scripts/verify_pixels.py`).
- [ ] Implementare, test verdi, commit.

### Task 4: Metadati leggibili + segnali AI
**Files:** `src/lib/image/metadata.ts`, `src/lib/image/aiSignals.ts`, `tests/metadata.test.ts`
**Produces:** `readMetadata(buf): Promise<MetaReport>` (gruppi: location, device, time, author, structure; `gps?: {lat, lon, alt?, time?}`); `detectAiSignals(buf, blocks, meta): AiSignal[]` (`{ id, label, severity: 'high'|'medium' }`).
- [ ] Test: `gps.jpg` → lat≈45.4642, lon≈9.19, Make presente, orientation 6; segnali `c2pa`, `iptc-digital-source`; `ai.png` → `sd-parameters`, `c2pa`.
- [ ] Implementare con exifr + scansione testuale; commit.

### Task 5: Pipeline canvas anti-riconoscimento
**Files:** `src/lib/image/render.ts`, `src/lib/image/presets.ts`, `tests/render.test.ts`
**Produces:** `PRESETS: Record<'metadata'|'light'|'balanced'|'max', PixelOptions>`; `orientationTransform(o: 1..8, w, h)`; `safeCanvasSize(w,h,maxPixels=40e6)`; `applyNoise(data: Uint8ClampedArray, w, h, strength, seed)`; `renderClean(file, opts): Promise<Blob>`.
- [ ] Test sulle funzioni pure: dimensioni swap per orient 5–8; `safeCanvasSize(10000,10000)` riduce a ≤40e6 px; rumore entro ±strength e ridotto su aree piatte.
- [ ] Implementare; commit.

### Task 6: Analisi testo
**Files:** `src/lib/text/analyze.ts`, `src/lib/text/patterns.ts`, `tests/analyze.test.ts`
**Produces:** `analyze(text): TextReport` (words, sentences, paragraphs, avgLen, stdLen, burstiness, hidden: {name, code, count}[], dashes, cliches: {phrase,count}[], bulletRatio, boldLeadRatio, lang, aiScore, scoreBreakdown).
- [ ] Test: ZWSP/BOM/NBSP contati; "È importante notare che" rilevato; testo uniforme con cliché → score > testo vario; `analyze('')` zeri.
- [ ] Implementare; commit.

### Task 7: Trasformazioni testo
**Files:** `src/lib/text/clean.ts`, `src/lib/text/pii.ts`, `src/lib/text/humanize.ts`, `src/lib/text/llm.ts`, `tests/transform.test.ts`
**Produces:** `cleanInvisible(text, opts)`; `redactPII(text, toggles)` → placeholder `[EMAIL] [TELEFONO] [URL] [IP] [DATA] [CF/IBAN] [NOME]`; `humanize(text, {register:'natural'|'casual'|'direct', level:'conservative'|'moderate'|'strong', seed})`; `llmRewrite(text, cfg)`.
- [ ] Test: ZW rimossi; email/IBAN/CF/IP sostituiti; humanize riduce cliché e aumenta stdLen su testo uniforme; deterministico con seed.
- [ ] Implementare; commit.

### Task 8: UI
**Files:** `src/App.tsx`, `src/state/session.tsx`, `src/components/{Header,ImageStudio,ImageCard,CompareView,SettingsPanel,TransparencyPanel,TextStudio,DiffView,LlmPanel}.tsx`, `src/styles.css`, `src/lib/zip.ts`
- [ ] Header privacy + reset (revoca ObjectURL); impostazioni con toggle **Pixel intatti** in evidenza; drop/paste/selezione; report Prima/Dopo; slider/affiancato/zoom; ZIP; modulo testi completo; tema chiaro/scuro.
- [ ] `npm run build` ok; commit.

### Task 9: Verifica e2e + pubblicazione
- [ ] Script Playwright: carica `gps.jpg`, Pixel intatti ON → scarica, verifica con `inspect` niente GPS/C2PA e fingerprint uguale; Pixel intatti OFF preset Bilanciato → blob valido; testo con ZWSP → pulito. Screenshot.
- [ ] README con avvio, librerie, roadmap. Build single-file e pubblicazione artifact.
