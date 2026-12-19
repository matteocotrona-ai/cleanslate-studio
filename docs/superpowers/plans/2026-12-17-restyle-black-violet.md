# Restyle nero/viola Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the slate/chalk look with a clean black/violet UI, a fixed bottom action bar, collapsible settings/options panels and a horizontal photo queue, without changing any behaviour.

**Architecture:** `src/styles.css` is rewritten around a new token set; components in `src/components/` and `src/App.tsx` are rearranged (markup only) so actions move into a shared `ActionBar`. All logic in `src/lib/**`, `src/state/**` and the hooks stays as it is. Playwright smoke/e2e scripts are the regression net; they change only where a control now lives inside a closed panel (add a click to open it).

**Tech Stack:** Vite 8, React 19, TypeScript, plain CSS, Playwright scripts (`scripts/smoke.mjs`, `scripts/e2e.mjs`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-restyle-black-violet-design.md`

## Global Constraints

- Dark tokens: `--bg #0a0a0c`, `--panel #141418`, `--border #26262e`, `--text #f4f4f6`, `--muted #a1a1aa`, `--accent #8b5cf6`, `--accent-hover #7c3aed`, `--on-accent #ffffff`, `--risk #f87171`, `--ok #c4b5fd`.
- Light tokens (`[data-theme=light]`): `--bg #ffffff`, `--panel #f6f6f8`, `--text #18181b`, `--accent #6d28d9`; others chosen for WCAG AA (≥4.5:1 text, ≥3:1 UI).
- No gradients, no heavy shadows; focus ring `2px solid var(--accent)` with offset 2px.
- Fonts: Inter 400/600 for UI, JetBrains Mono only for offsets/codes; headings 20–28px. Update the Google Fonts `<link>` in `index.html` (Archivo out, Inter in); do not touch the `claude:search` meta.
- Motion: only 150 ms transitions on panel open/close; none under `prefers-reduced-motion: reduce`. Delete the wipe/“cancellatura” animation and every slate/chalk/lamp naming.
- No edits under `src/lib/**` or `src/state/**`. No new runtime dependencies. Icons are inline SVG.
- Italian copy unchanged. Accessible names tests depend on stay identical: `Pulisci foto`, `Pulisci di nuovo`, `Pulisci tutte`, `Scarica foto pulita`, `Scarica tutte (ZIP)`, `Pulisci testo`, `Scarica .txt`, `Svuota memoria`, `Pixel intatti` (switch), `Confronto prima e dopo` (slider), tabs `Foto`/`Testo`, radios `Massimo`/`Bilanciato`/`Conservativo`/`Moderato`/`Marcato`/`Differenze`, labels `Nome file neutro`, `Mantieni il profilo colore (ICC)`, `Attivo`. A shorter visible label is allowed only with `aria-label` carrying the full name.
- Class/test hooks to keep: `.queue-item`, `.chip`, `.chip-clean`, `.chip-ready`, `.chip-error`, `.image-card`, `.alert-leak`, `.risk`, `.blocks tbody`, `.session-count`, `.diff del`, `data-testid` `gps-row`, `verify-badge`, `stale-note`, `fieldset` containing legend `Dati sensibili`, text `Nessuna foto.`, `Da aggiornare`, `Ricodificati`, `Pixel identici: sì`.
- No horizontal scroll at 360px width; the action bar must not cover content (add bottom padding equal to its height).

## Review Focus

- Controls moved into a closed panel become unreachable for keyboard users → panel toggle is a `<button aria-expanded aria-controls>`, and smoke/e2e open it before using inner controls.
- Action bar buttons when nothing is selected (empty queue / empty text) → disabled with the same rules as today, never throwing.
- 360px phone width with long filenames in the thumbnail strip → strip scrolls horizontally inside itself, page does not; names ellipsized.
- Light theme contrast of violet text on `#f6f6f8` and of `--muted` → checked by a contrast assertion in Task 1.
- Fixed bar overlapping the last collapsible section or toasts → body bottom padding; toasts positioned above the bar.

---

### Task 1: Design tokens, header, photo studio layout, action bar

**Files:**
- Modify: `src/styles.css` (full rewrite), `index.html` (fonts link only), `src/App.tsx`, `src/components/Header.tsx`, `src/components/ImageStudio.tsx`, `src/components/ImageCard.tsx`, `src/components/SettingsPanel.tsx`, `src/components/CompareView.tsx`, `src/components/MetadataList.tsx`, `src/components/TransparencyPanel.tsx`
- Create: `src/components/ActionBar.tsx`, `src/components/Collapsible.tsx`
- Modify (tests): `scripts/smoke.mjs`, `scripts/e2e.mjs` (only to open panels / add contrast + 360px checks)

**Interfaces:**
- Produces: `ActionBar({ children, summary }: { children: React.ReactNode; summary?: React.ReactNode }): JSX.Element` — fixed bottom `<footer class="action-bar" role="toolbar" aria-label="Azioni">`, summary left, buttons right.
- Produces: `Collapsible({ title, defaultOpen = false, children, id }: { title: React.ReactNode; defaultOpen?: boolean; children: React.ReactNode; id: string }): JSX.Element` — header `<button aria-expanded aria-controls={id}>`, body hidden with `hidden` when closed.
- Button classes used by both tasks: `.btn`, `.btn-primary` (violet fill), `.btn-ghost`, `.icon-btn`.

- [ ] **Step 1: Add failing checks to `scripts/smoke.mjs`:** for each theme, assert `.action-bar` is visible and contains `Pulisci tutte`; assert `document.documentElement.scrollWidth <= 360` at viewport 360×740; assert computed contrast of `--text` on `--bg` and `--accent` on `--panel` ≥ 4.5 (compute luminance in `page.evaluate`). Open `Impostazioni` (button) before clicking radio `Massimo`.
- [ ] **Step 2: Run** `npm run build && (npx vite preview --port 4173 --strictPort &) && node scripts/smoke.mjs` — Expected: FAIL on `.action-bar` missing. Stop the preview server.
- [ ] **Step 3: Implement** tokens and base styles in `styles.css`; minimal header (name, Foto/Testo tabs, right: `Locale` status with `.session-count`, `Svuota memoria` icon button with aria-label, theme icon button); `ImageStudio` order: drop zone → row (`Pixel intatti` switch + `Impostazioni` toggle opening `SettingsPanel` in a `Collapsible`) → horizontal `.queue` strip of `.queue-item` thumbnails → `ImageCard` (large `CompareView`, status row GPS/C2PA/Verificato, `Collapsible` sections “Metadati trovati”, “Blocchi del file”, “Come funziona e limiti”); move `Pulisci tutte`, `Pulisci foto`/`Pulisci di nuovo`, `Scarica foto pulita`, `Scarica tutte (ZIP)` into `ActionBar` with the photo count as summary.
- [ ] **Step 4: Update `scripts/e2e.mjs`** only where a used control now sits in a closed panel (open `Impostazioni` before `Bilanciato`, `Nome file neutro`, `Mantieni il profilo colore (ICC)`).
- [ ] **Step 5: Verify** `npm test` (266 pass), `npx tsc -b` (clean), `npm run build`, smoke with preview server (exit 0), `npm run e2e` (“all e2e checks PASSED”). Take screenshots (dark, light, 360px) to the scratchpad and inspect them.
- [ ] **Step 6: Commit** `feat(ui): black/violet tokens, photo layout, fixed action bar`.

### Task 2: Text studio layout and finish

**Files:**
- Modify: `src/components/TextStudio.tsx`, `src/components/TextMetrics.tsx`, `src/components/DiffView.tsx`, `src/components/LlmPanel.tsx`, `src/styles.css` (text section), `scripts/smoke.mjs`, `scripts/e2e.mjs`, `README.md` (UI paragraph only)

**Interfaces:**
- Consumes: `ActionBar`, `Collapsible`, `.btn*` classes from Task 1.

- [ ] **Step 1: Add failing check to `scripts/smoke.mjs`:** on the Testo tab, `.action-bar` contains `Pulisci testo`, `Copia`, `Scarica .txt`, `.md`; at 1280px the Originale and Risultato panes have equal `top` (side by side); at 360px they stack. Open `Opzioni` before using `fieldset` “Dati sensibili” → `Attivo`.
- [ ] **Step 2: Run** smoke as in Task 1 — Expected: FAIL on text action bar.
- [ ] **Step 3: Implement:** compact metrics row above two columns `Originale | Risultato` (one column under 720px); Pulizia, Dati sensibili, Umanizzazione, LLM fieldsets inside `Collapsible` “Opzioni”; actions moved to `ActionBar`. Only the active tab renders its `ActionBar`.
- [ ] **Step 4: Update `scripts/e2e.mjs`** to open `Opzioni` before intensity radios / PII toggle.
- [ ] **Step 5: Verify** same commands as Task 1 Step 5; screenshots of the text tab dark/light/360px. Update README’s UI description (one paragraph) to the new layout.
- [ ] **Step 6: Commit** `feat(ui): text studio two-column layout with options panel`.
