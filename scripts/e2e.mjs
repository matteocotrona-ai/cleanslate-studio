// End-to-end verification of the built app (run `npm run build` first).
// Serves dist/ with `vite preview`, drives it with Playwright and checks the
// downloaded files with the app's own binary parser (bundled on the fly with rolldown).
// Usage: npm run build && npm run e2e
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FIX = (n) => path.join(root, 'tests/fixtures', n)
const PORT = 4173
const BASE = `http://localhost:${PORT}/`
const work = mkdtempSync(path.join(tmpdir(), 'cleanslate-e2e-'))

if (!existsSync(path.join(root, 'dist/index.html'))) {
  console.error('dist/ not found: run `npm run build` first')
  process.exit(2)
}

let failures = 0
const check = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!cond) failures++
}

// --- node-side libs (TS bundled to ESM) ---
async function loadLibs() {
  const { rolldown } = await import('rolldown')
  const entry = path.join(work, 'entry.ts')
  writeFileSync(
    entry,
    `export { inspect } from ${JSON.stringify(path.join(root, 'src/lib/image/inspect.ts'))}\n` +
      `export { strip, verifyClean, DEFAULT_STRIP_OPTIONS } from ${JSON.stringify(path.join(root, 'src/lib/image/strip.ts'))}\n` +
      `export { unzipSync } from ${JSON.stringify(path.join(root, 'node_modules/fflate/esm/browser.js'))}\n`,
  )
  const out = path.join(work, 'libs.mjs')
  const b = await rolldown({ input: entry, platform: 'node', logLevel: 'silent' })
  await b.write({ file: out, format: 'esm' })
  return import(pathToFileURL(out).href)
}

// Size and corner colours of an image decoded by Pillow (EXIF orientation is NOT applied).
const CORNERS_PY = `
import sys, json
from PIL import Image
im = Image.open(sys.argv[1]); im.load(); rgb = im.convert('RGB'); w, h = im.size
c = lambda x, y: list(rgb.getpixel((x, y)))
print(json.dumps({'format': im.format, 'w': w, 'h': h, 'tl': c(2, 2), 'tr': c(w - 3, 2), 'bl': c(2, h - 3), 'br': c(w - 3, h - 3)}))
`
function corners(file) {
  const r = spawnSync('python3', ['-I', '-c', CORNERS_PY, file], { encoding: 'utf8' })
  if (r.status !== 0) return { error: r.stderr.trim() }
  return JSON.parse(r.stdout)
}
// Fixture gradients: R grows left→right, G grows top→bottom (in the stored, un-rotated pixels).
const dark = (p) => p[0] < 70 && p[1] < 70
const green = (p) => p[1] > 185 && p[0] < 70
const red = (p) => p[0] > 185 && p[1] < 70
/** 64x48 pixels + orientation 6 (or irot) shown upright: 48x64, top-left green, top-right dark, bottom-right red. */
const uprightFromRot6 = (c) => c.w === 48 && c.h === 64 && green(c.tl) && dark(c.tr) && red(c.br)
const META_CATS = ['exif', 'xmp', 'iptc', 'c2pa', 'text', 'comment']

function pillow(args) {
  return spawnSync('python3', ['-I', path.join(root, 'scripts/verify_pixels.py'), ...args], { encoding: 'utf8' })
}

// --- preview server ---
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe', detached: true })
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))
const stopServer = () => {
  try {
    process.kill(-server.pid)
  } catch {
    server.kill()
  }
}
async function waitServer() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(BASE)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('preview server did not start:\n' + serverLog)
}

const requests = []
let lastDownloadName = ''
async function download(page, clickLocator, dest) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), clickLocator.click()])
  lastDownloadName = dl.suggestedFilename()
  await dl.saveAs(dest)
  return readFileSync(dest)
}

let browser
try {
  await waitServer()
  const { inspect, verifyClean, DEFAULT_STRIP_OPTIONS, unzipSync } = await loadLibs()
  browser = await chromium.launch()
  const newPage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
    ctx.on('request', (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData() }))
    const page = await ctx.newPage()
    page.on('dialog', (d) => d.dismiss())
    await page.goto(BASE, { waitUntil: 'domcontentloaded' })
    await page.getByText('Nessuna foto.').waitFor()
    return { ctx, page }
  }

  // ---------- a. Pixel intatti ON ----------
  console.log('\n[a] Pixel intatti ON')
  const { ctx: ctxA, page } = await newPage()
  const names = ['gps.jpg', 'ai.png', 'meta.webp', 'orient6.jpg']
  await page.getByTestId('image-input').setInputFiles(names.map(FIX))
  await page.getByRole('button', { name: 'Pulisci tutte' }).click()
  await page.locator('.queue-item .chip-clean').nth(3).waitFor({ timeout: 20_000 })
  check((await page.locator('.queue-item .chip-clean').count()) === 4, 'queue: 4 photos cleaned')
  for (const n of names) {
    await page.locator('.queue-item', { hasText: n }).click()
    await page.getByTestId('verify-badge').waitFor()
    const dest = path.join(work, 'dl-' + n)
    const bytes = await download(page, page.getByRole('button', { name: 'Scarica foto pulita' }), dest)
    const u8 = new Uint8Array(bytes)
    const rep = inspect(u8)
    const v = verifyClean(u8, DEFAULT_STRIP_OPTIONS)
    check(v.ok, `${n}: verifyClean ok (${v.residual.length} residual)`)
    const exif = rep.blocks.filter((b) => b.category === 'exif')
    const bad = rep.blocks.filter((b) => ['xmp', 'iptc', 'c2pa', 'text', 'comment'].includes(b.category))
    check(
      bad.length === 0 && (rep.format === 'jpeg' ? exif.length <= 1 && exif.every((b) => b.length <= 64) : exif.length === 0),
      `${n}: no metadata (exif blocks: ${exif.length}${exif[0] ? `, ${exif[0].length} B orientation-only` : ''})`,
    )
    const px = pillow([FIX(n), dest])
    check(px.stdout.trim() === 'PIXELS IDENTICAL', `${n}: ${px.stdout.trim() || px.stderr.trim()}`)
  }
  const zipBytes = await download(page, page.getByRole('button', { name: 'Scarica tutte (ZIP)' }), path.join(work, 'all.zip'))
  const entries = Object.keys(unzipSync(new Uint8Array(zipBytes)))
  check(entries.length === 4 && entries.every((e) => /-clean\./.test(e)), `ZIP: ${entries.length} entries (${entries.join(', ')})`)
  await page.getByRole('button', { name: 'Impostazioni' }).click()
  await page.getByLabel('Nome file neutro').check()
  check((await page.getByTestId('out-name').innerText()).startsWith('foto-pulita-'), 'neutral name shown on the card')
  const zip2 = await download(page, page.getByRole('button', { name: 'Scarica tutte (ZIP)' }), path.join(work, 'all-neutral.zip'))
  const entries2 = Object.keys(unzipSync(new Uint8Array(zip2))).sort()
  check(
    JSON.stringify(entries2) === JSON.stringify(['foto-pulita-1.jpg', 'foto-pulita-2.png', 'foto-pulita-3.webp', 'foto-pulita-4.jpg']),
    `ZIP with "Nome file neutro": ${entries2.join(', ')}`,
  )
  const single = path.join(work, 'neutral-single')
  await download(page, page.getByRole('button', { name: 'Scarica foto pulita' }), single)
  check(/^foto-pulita-\d+\.jpg$/.test(lastDownloadName), `single download with neutral name (${lastDownloadName})`)
  await page.getByLabel('Nome file neutro').uncheck()

  // ---------- b. Pixel intatti OFF, Bilanciato ----------
  console.log('\n[b] Pixel intatti OFF + Bilanciato')
  const { ctx: ctxB, page: pb } = await newPage()
  await pb.getByTestId('image-input').setInputFiles(FIX('gps.jpg'))
  await pb.getByTestId('gps-row').waitFor()
  await pb.getByRole('switch', { name: 'Pixel intatti' }).click()
  await pb.getByRole('button', { name: 'Impostazioni' }).click()
  await pb.getByRole('radio', { name: 'Bilanciato' }).click()
  await pb.getByRole('button', { name: 'Pulisci foto' }).click()
  await pb.getByText('Ricodificati', { exact: true }).waitFor({ timeout: 20_000 })
  const destB = path.join(work, 'dl-balanced.jpg')
  const bb = new Uint8Array(await download(pb, pb.getByRole('button', { name: 'Scarica foto pulita' }), destB))
  const orig = new Uint8Array(readFileSync(FIX('gps.jpg')))
  const repB = inspect(bb)
  const badB = repB.blocks.filter((b) => ['exif', 'xmp', 'iptc', 'c2pa', 'text', 'comment'].includes(b.category))
  check(repB.format === 'jpeg' && badB.length === 0, `re-encoded: valid JPEG, no exif/xmp/iptc/c2pa/text/comment (${repB.blocks.length} blocks)`)
  const dim = spawnSync(
    'python3',
    ['-I', '-c', 'import sys;from PIL import Image;im=Image.open(sys.argv[1]);im.load();print(im.size[0],im.size[1])', destB],
    { encoding: 'utf8' },
  )
  const [w, h] = dim.stdout.trim().split(' ').map(Number)
  check(dim.status === 0 && h > w, `Pillow decodes it; upright dimensions ${w}x${h} (height > width)`)
  check(Buffer.compare(Buffer.from(bb), Buffer.from(orig)) !== 0, 'differs from the original')
  await ctxB.close()

  // ---------- f. EXIF orientation in anti-recognition mode (WebP is not auto-rotated by Chromium) ----------
  console.log('\n[f] Orientamento WebP/PNG in modalità anti-riconoscimento')
  const { ctx: ctxF, page: pf } = await newPage()
  await pf.getByTestId('image-input').setInputFiles([FIX('orient6.webp'), FIX('orient6.png')])
  await pf.locator('.queue-item').nth(1).waitFor()
  await pf.getByRole('switch', { name: 'Pixel intatti' }).click()
  await pf.getByRole('button', { name: 'Pulisci tutte' }).click()
  await pf.locator('.queue-item .chip-clean').nth(1).waitFor({ timeout: 20_000 })
  for (const n of ['orient6.webp', 'orient6.png']) {
    await pf.locator('.queue-item', { hasText: n }).click()
    await pf.getByText('Ricodificati', { exact: true }).waitFor()
    const dest = path.join(work, 'dl-anti-' + n)
    const u8 = new Uint8Array(await download(pf, pf.getByRole('button', { name: 'Scarica foto pulita' }), dest))
    const rep = inspect(u8)
    const bad = rep.blocks.filter((b) => META_CATS.includes(b.category))
    check(bad.length === 0, `${n}: re-encoded ${rep.format.toUpperCase()} without metadata blocks`)
    const c = corners(dest)
    check(uprightFromRot6(c), `${n}: output is portrait and upright (${c.w}x${c.h}, tl ${c.tl}, tr ${c.tr}, br ${c.br})`)
  }
  await ctxF.close()

  // ---------- g. HEIC → JPEG (heic2any in Chromium) ----------
  console.log('\n[g] HEIC')
  const { ctx: ctxG, page: pg } = await newPage()
  pg.on('console', (m) => { if (m.type() === 'error') console.log('      console: ' + m.text().slice(0, 160)) })
  const heics = ['sample.heic', 'sample-irot.heic']
  await pg.getByTestId('image-input').setInputFiles(heics.map(FIX))
  await pg.locator('.queue-item').nth(1).waitFor()
  await pg.locator('.queue-item .chip-ready').nth(1).waitFor({ timeout: 10_000 })
  await pg.getByRole('button', { name: 'Pulisci tutte' }).click()
  await pg.locator('.queue-item .chip-clean, .queue-item .chip-error').nth(1).waitFor({ timeout: 70_000 })
  const expectHeic = {
    'sample.heic': (c) => c.w === 48 && c.h === 64 && dark(c.tl) && red(c.tr) && green(c.bl),
    'sample-irot.heic': uprightFromRot6,
  }
  for (const n of heics) {
    await pg.locator('.queue-item', { hasText: n }).click()
    const err = pg.locator('.image-card .alert-leak')
    if (await err.count()) {
      check(false, `${n}: conversion failed: ${(await err.first().innerText()).replace(/\s+/g, ' ')}`)
      continue
    }
    await pg.getByTestId('verify-badge').waitFor()
    const dest = path.join(work, 'dl-' + n + '.jpg')
    const u8 = new Uint8Array(await download(pg, pg.getByRole('button', { name: 'Scarica foto pulita' }), dest))
    const rep = inspect(u8)
    const bad = rep.blocks.filter((b) => META_CATS.includes(b.category) || b.category === 'icc' || b.category === 'other')
    check(rep.format === 'jpeg' && bad.length === 0, `${n}: JPEG without metadata blocks (${rep.blocks.map((b) => b.kind).join(' ')})`)
    check(/\.jpg$/.test(lastDownloadName), `${n}: downloaded as ${lastDownloadName}`)
    const c = corners(dest)
    check(c.format === 'JPEG' && expectHeic[n](c), `${n}: Pillow decodes it, portrait and upright (${c.w}x${c.h}, tl ${c.tl}, tr ${c.tr}, bl ${c.bl}, br ${c.br})`)
  }
  // Converting again must still work (heic2any's shared worker used to fail after some files).
  await pg.locator('.queue-item', { hasText: 'sample.heic' }).first().click()
  await pg.getByRole('button', { name: 'Impostazioni' }).click()
  await pg.getByLabel("Mantieni il profilo colore (ICC)").check()
  await pg.getByRole('button', { name: 'Pulisci di nuovo' }).click()
  await pg.waitForFunction(
    () => {
      const c = document.querySelector('.image-card .chip')
      return !!c && (c.classList.contains('chip-error') || (c.classList.contains('chip-clean') && !document.querySelector('[data-testid=stale-note]')))
    },
    null,
    { timeout: 70_000 },
  )
  check(
    (await pg.locator('.image-card .chip-clean').count()) === 1 && (await pg.getByTestId('verify-badge').count()) === 1,
    'sample.heic converted a second time',
  )
  await ctxG.close()

  // ---------- c. Text ----------
  console.log('\n[c] Testo')
  await page.getByRole('tab', { name: 'Testo' }).click()
  const input = page.getByTestId('text-input')
  await input.click()
  await page.keyboard.insertText(
    'Nel mondo odierno è importante notare che\u200B la privacy conta — davvero. Scrivimi a mario@example.com o al +39 333 123 4567.',
  )
  await page.getByRole('button', { name: 'Pulisci testo' }).click()
  await page.getByTestId('hidden-after').waitFor()
  const out = await page.getByTestId('text-output').inputValue()
  check(out.includes('[EMAIL]') && out.includes('[TELEFONO]'), 'PII redacted ([EMAIL], [TELEFONO])')
  check(!out.includes('\u200B') && !out.includes('—'), 'no zero-width space, no em dash')
  const destT = path.join(work, 'testo-pulito.txt')
  const tb = (await download(page, page.getByRole('button', { name: 'Scarica .txt' }), destT)).toString('utf8')
  check(tb === out, 'downloaded .txt equals the output textarea')
  await page.getByRole('button', { name: 'Opzioni' }).click()
  check(await page.getByRole('radio', { name: 'Conservativo' }).isVisible(), 'intensity labels: Conservativo / Moderato / Marcato')
  check(
    (await page.getByRole('radio', { name: 'Moderato' }).count()) === 1 && (await page.getByRole('radio', { name: 'Marcato' }).count()) === 1,
    'Moderato and Marcato present',
  )
  const piiActive = page.locator('fieldset', { hasText: 'Dati sensibili' }).getByLabel('Attivo')
  check((await page.getByTestId('text-stale').count()) === 0, 'no stale message right after the run')
  await piiActive.uncheck()
  await page.getByTestId('text-stale').waitFor({ timeout: 2000 }).catch(() => {})
  check(await page.getByTestId('text-stale').isVisible(), 'toggling PII after the run shows the stale message')
  check(/Impostazioni cambiate/.test(await page.getByTestId('text-stale').innerText()), 'stale message names the settings')
  await piiActive.check()
  check((await page.getByTestId('text-stale').count()) === 0, 'back to the run settings: stale message gone')
  const aiB = Number(await page.getByTestId('ai-before').innerText())
  const aiA = Number(await page.getByTestId('ai-after').innerText())
  check(aiA <= aiB, `AI index after (${aiA}) <= before (${aiB})`)

  // ---------- d. Svuota memoria ----------
  console.log('\n[d] Svuota memoria')
  await page.getByRole('button', { name: 'Svuota memoria' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Svuota memoria' }).click()
  await page.getByText('Nessuna foto.').waitFor().catch(() => {})
  const counter = (await page.locator('.session-count').innerText()).trim()
  check(/^0 foto · 0 testi/.test(counter), `counters at zero ("${counter}")`)
  await page.getByRole('tab', { name: 'Foto' }).click()
  check((await page.locator('.queue-item').count()) === 0, 'queue empty')
  const blobImgs = await page.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.src.startsWith('blob:')).length)
  check(blobImgs === 0, `no blob: URLs referenced by <img> (${blobImgs})`)
  await ctxA.close()

  // ---------- e. Network audit ----------
  console.log('\n[e] Network audit')
  const web = requests.filter((r) => /^https?:/.test(r.url))
  const hosts = new Set(web.map((r) => new URL(r.url).host))
  const allowed = new Set([`localhost:${PORT}`, 'fonts.googleapis.com', 'fonts.gstatic.com'])
  const foreign = [...hosts].filter((h) => !allowed.has(h))
  check(foreign.length === 0, `only local origin + Google Fonts contacted (${web.length} requests; hosts: ${[...hosts].join(', ')})`)
  const withBody = web.filter((r) => r.method !== 'GET' && r.method !== 'HEAD' || r.body)
  check(withBody.length === 0, `no request with a body / non-GET (${withBody.length}) => zero upload`)
} catch (e) {
  failures++
  console.log('FAIL  unexpected error: ' + (e?.stack ?? e))
} finally {
  await browser?.close()
  stopServer()
  rmSync(work, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nall e2e checks PASSED')
process.exit(failures ? 1 : 0)
