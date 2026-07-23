// Headless smoke test against the built app (vite preview).
import { chromium } from 'playwright-core'

const BASE = 'http://localhost:4173'
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', headless: true })
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))

function fail(msg) { console.error('FAIL:', msg); process.exitCode = 1 }

await page.goto(BASE, { waitUntil: 'networkidle' })
await page.waitForSelector('h1', { timeout: 10000 })
const h1 = await page.textContent('h1')
if (!h1.includes('Today')) fail('Today view did not render: ' + h1)
else console.log('✓ Today renders')

if (!(await page.textContent('body')).includes('Nothing due today')) fail('empty state missing')
else console.log('✓ Empty state')

// Add a plant (no Gemini key -> empty profile path)
await page.click('.fab')
await page.waitForSelector('input.input')
await page.fill('input[placeholder="e.g. Monstera Albo"]', 'Philodendron Florida Ghost')
await page.fill('input[placeholder*="Monstera deliciosa"]', 'Philodendron pedatum × squamiferum')
await page.click('button:has-text("Save plant")')
await page.waitForSelector('.plant-card, .plant-row', { timeout: 10000 })
console.log('✓ Plant created')

// Open plant page
await page.click('.plant-card')
await page.waitForSelector('h1:has-text("Florida Ghost")')
const body = await page.textContent('body')
if (!body.includes('Water')) fail('schedules missing')
else console.log('✓ Plant page + schedules')

// Quick water log
await page.click('button:has-text("💧 Water")')
await page.waitForTimeout(400)
const body2 = await page.textContent('body')
if (!body2.includes('Watered')) fail('water event not logged')
else console.log('✓ Water logged to timeline')

// Library has the species profile
await page.click('.tab >> nth=2')
await page.waitForSelector('h1:has-text("Species Library")')
const lib = await page.textContent('body')
if (!lib.includes('Philodendron Florida Ghost')) fail('species profile missing')
else console.log('✓ Species Library entry')

// Settings renders
await page.click('.tab >> nth=3')
await page.waitForSelector('h1:has-text("Settings")')
console.log('✓ Settings renders')

// Today now shows nothing due (schedule starts mid-interval) — go check anyway
await page.click('.tab >> nth=0')
await page.waitForSelector('h1:has-text("Today")')
console.log('✓ Navigation OK')

// Persistence: reload
await page.reload({ waitUntil: 'networkidle' })
await page.click('.tab >> nth=1')
await page.waitForSelector('.plant-card, .plant-row', { timeout: 10000 })
console.log('✓ Data persists across reload (IndexedDB)')

await page.screenshot({ path: 'shot-today.png' })
await page.click('.plant-card')
await page.waitForSelector('h1')
await page.screenshot({ path: 'shot-plant.png', fullPage: true })

const realErrors = errors.filter((e) => !e.includes('manifest') && !e.includes('favicon') && !e.includes('sw.js'))
if (realErrors.length) fail('JS errors: ' + realErrors.join(' | '))
else console.log('✓ No JS errors')

await browser.close()
console.log(process.exitCode ? 'SMOKE TEST FAILED' : 'SMOKE TEST PASSED')
