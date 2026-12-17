// Smoke test for the built UI. Usage:
//   npm run build && npx vite preview --port 4173 &   (or npx vite --port 5173)
//   BASE_URL=http://localhost:4173/ SHOTS=/path/to/dir node scripts/smoke.mjs
// Playwright is a devDependency; on a fresh clone run `npx playwright install chromium` once.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4173/'
const SHOTS = process.env.SHOTS ?? path.join(root, 'smoke-shots')
const FIXTURE = path.join(root, 'tests/fixtures/gps.jpg')
mkdirSync(SHOTS, { recursive: true })

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]
const THEMES = (process.env.THEMES ?? 'dark,light').split(',')

let failures = 0
const check = (cond, msg) => {
  if (cond) console.log(`  ok  ${msg}`)
  else {
    failures++
    console.log(`  FAIL ${msg}`)
  }
}

async function noHorizontalScroll(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
}

const browser = await chromium.launch()
try {
  for (const vp of VIEWPORTS) {
    for (const theme of THEMES) {
      const tag = `${vp.name}-${theme}`
      console.log(`\n[${tag}]`)
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 })
      await ctx.addInitScript((t) => {
        try {
          localStorage.setItem('cleanslate.theme', t)
        } catch {
          /* ignore */
        }
      }, theme)
      const page = await ctx.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
      page.on('console', (m) => {
        // Google Fonts may be unreachable in a sandbox: not an app error.
        if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)\.com|ERR_/.test(m.text())) errors.push(`console: ${m.text()}`)
      })

      await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' })
      await page.getByText('Nessuna foto.').waitFor()
      check((await page.locator('html').getAttribute('data-theme')) === theme, `theme is ${theme}`)
      await page.screenshot({ path: path.join(SHOTS, `${tag}-0-empty.png`), fullPage: false })

      // Photo flow
      await page.getByTestId('image-input').setInputFiles(FIXTURE)
      await page.getByTestId('gps-row').waitFor({ timeout: 10_000 })
      check(await page.getByTestId('gps-row').isVisible(), 'GPS row visible')
      check(await page.getByText('Content Credentials (C2PA) presenti').isVisible(), 'C2PA signal visible')
      check(await page.getByRole('link', { name: 'Apri su OpenStreetMap' }).isVisible(), 'OpenStreetMap link visible')
      await page.screenshot({ path: path.join(SHOTS, `${tag}-1-report.png`), fullPage: true })

      await page.getByRole('button', { name: 'Pulisci foto' }).click()
      await page.getByTestId('verify-badge').waitFor({ timeout: 10_000 })
      check(await page.getByTestId('verify-badge').isVisible(), 'verification badge visible')
      check(await page.getByText('Pixel identici: sì').isVisible(), 'pixels identical')
      check(await page.getByRole('button', { name: 'Scarica foto pulita' }).isVisible(), 'download button visible')
      const c2paChip = page.locator('.risk', { hasText: 'Content Credentials (C2PA) presenti' })
      check(await c2paChip.getByText('Rimosso', { exact: true }).isVisible(), 'C2PA chip shows Rimosso')
      check(await page.getByTestId('gps-row').getByText('Rimosso', { exact: true }).isVisible(), 'GPS chip shows Rimosso')
      const slider = page.getByRole('slider', { name: 'Confronto prima e dopo' })
      await slider.focus()
      await page.keyboard.press('Home')
      check((await slider.getAttribute('aria-valuenow')) === '0', 'compare slider keyboard Home -> 0')
      await page.waitForTimeout(1300) // let the wipe finish
      await page.screenshot({ path: path.join(SHOTS, `${tag}-2-clean.png`), fullPage: true })
      check(await noHorizontalScroll(page), 'no horizontal scroll (Foto)')

      if (vp.name === 'desktop' && theme === THEMES[0]) {
        // Anti-recognition (canvas) path, then back to the default.
        await page.getByRole('switch', { name: 'Pixel intatti' }).click()
        check(await page.getByTestId('stale-note').isVisible(), 'stale note after switching Pixel intatti off')
        check(await page.getByText('Da aggiornare').isVisible(), 'stale chip in the queue')
        await page.getByRole('radio', { name: 'Massimo' }).click()
        await page.getByRole('button', { name: 'Pulisci di nuovo' }).click()
        await page.getByText('Ricodificati', { exact: true }).waitFor({ timeout: 15_000 })
        check(await page.getByTestId('verify-badge').isVisible(), 'canvas path verified')
        check(!(await page.getByTestId('stale-note').isVisible()), 'stale note gone after re-cleaning')
        await page.getByText(/^Blocchi del file/).click()
        const blocks = page.locator('.blocks tbody')
        const reenc = await blocks.getByText('Rimosso (ricodificata)').count()
        const kept = await blocks.getByText('Mantenuto', { exact: true }).count()
        check(reenc >= 5 && kept === 0, `block table in re-encode mode: ${reenc} removed, ${kept} kept`)
        await page.screenshot({ path: path.join(SHOTS, `${tag}-2b-anti.png`), fullPage: true })
        await page.getByRole('switch', { name: 'Pixel intatti' }).click()
      }

      // Text flow
      await page.getByRole('tab', { name: 'Testo' }).click()
      const input = page.getByTestId('text-input')
      await input.click()
      await page.keyboard.insertText(
        'In conclusione, è importante notare che\u200B il testo\u200B contiene caratteri nascosti. ' +
          'Scrivimi a mario.rossi@example.com per i dettagli.\n\nUna seconda frase un po\u2019 più lunga serve a misurare il ritmo del testo.',
      )
      await page.getByRole('button', { name: 'Pulisci testo' }).click()
      await page.getByTestId('hidden-after').waitFor()
      const hb = Number(await page.getByTestId('hidden-before').innerText())
      const ha = (await page.getByTestId('hidden-after').innerText()).trim()
      check(hb >= 2, `hidden chars before = ${hb}`)
      check(ha === '0', `hidden chars after = ${ha}`)
      const out = await page.getByTestId('text-output').inputValue()
      check(!out.includes('\u200B') && out.includes('[EMAIL]'), 'output cleaned and e-mail redacted')
      await page.screenshot({ path: path.join(SHOTS, `${tag}-3-text.png`), fullPage: true })
      check(await noHorizontalScroll(page), 'no horizontal scroll (Testo)')

      const piiActive = page.locator('fieldset', { hasText: 'Dati sensibili' }).getByLabel('Attivo')
      await piiActive.uncheck()
      check(await page.getByTestId('text-stale').isVisible(), 'stale message after toggling PII')
      await piiActive.check()
      check((await page.getByTestId('text-stale').count()) === 0, 'stale message gone with the run settings back')

      await page.getByRole('radio', { name: 'Differenze' }).click()
      check(await page.locator('.diff del').first().isVisible(), 'diff view shows removals')

      // Svuota memoria
      await page.getByRole('button', { name: 'Svuota memoria' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Svuota memoria' }).click()
      check((await page.locator('.session-count').innerText()).startsWith('0 foto'), 'counters reset')

      check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
      await ctx.close()
    }
  }
} finally {
  await browser.close()
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
