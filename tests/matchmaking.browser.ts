import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium, type Page } from 'playwright-core'
import { gameServer } from '../server/serve.ts'
import { matchPath, recordSquad, type GameSave } from '../src/squads.ts'

const server = gameServer().listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
assert.ok(address && typeof address === 'object')
const url = `http://127.0.0.1:${address.port}`
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true })
const errors: string[] = []
const save = (page: Page): Promise<GameSave> => page.evaluate(() => JSON.parse(localStorage.getItem('rumble-row.run.v1')!))
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

async function player() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(e.message.slice(0,160)))
  await page.goto(url)
  await page.locator('.battle').waitFor()
  assert.equal(await page.locator('.squad-row .vacancy').count(), 5)
  assert.ok(await page.locator('.battle').isDisabled())
  // Every first shop offers Footman, Fire Mage and Alligator. Recruit the Alligator.
  await page.locator('.shop-row .slot').nth(2).locator('.card-button').click()
  assert.ok(await page.locator('.battle').isEnabled())
  return page
}

async function battle(page: Page) {
  await click(page, 'Battle')
  await page.locator('.world').waitFor()
  await page.locator('.preparing').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.field-error').count(), 0)
  return save(page)
}

async function next(page: Page) {
  await click(page, 'Skip')
  await click(page, 'Next Round')
  await page.locator('.battle').waitFor()
}

try {
  const a = await player()
  await a.locator('.shop-row .slot').nth(1).locator('.card-button').click()
  await a.locator('.shop-row .card-button').first().click()
  await a.locator('[data-slot="0"] .card-button').click()
  await a.locator('[data-slot="1"] .card-button').click()
  const prepared = await a.locator('.squad-row .card-name').allTextContents()
  assert.deepEqual(prepared, ['Footman', 'Alligator', 'Fire Mage'])
  const opening = await battle(a)
  await a.waitForFunction(() => {
    const lead = document.querySelector('.side-0.leading')?.getBoundingClientRect()
    return lead && lead.x > window.innerWidth * .3
  })
  const deployed = await a.locator('.side-0').evaluateAll(nodes =>
    nodes.sort((a,b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map(n => n.querySelector('h3')?.textContent))
  assert.deepEqual(deployed, prepared)
  assert.equal(await a.locator('.side-0.leading h3').textContent(), 'Fire Mage')
  assert.equal(opening.opponent?.source, 'demo')
  assert.match(await a.locator('.matchup').innerText(), /Demo Squad/i)
  await a.close()

  // New browser profile, after the first player has left the game.
  const b = await player()
  let requests = 0
  b.on('request', request => { if (request.url() === url + matchPath) requests++ })
  const matched = await battle(b)
  assert.deepEqual(matched.opponent, { ...recordSquad(opening.run), source: 'player' })
  assert.match(await b.locator('.matchup').innerText(), /Player Squad/i)
  assert.deepEqual(await b.locator('.side-1').evaluateAll(nodes =>
    nodes.map(node => node.getAttribute('aria-label')?.split(',')[0])),
    ['Enemy Fire Mage', 'Enemy Alligator', 'Enemy Footman'])
  // Simulate a player returning mid-battle with only pre-rename storage.
  const previous = await b.evaluate(() => {
    const settings = { audio: false, music: false, speed: 1, motion: true }
    const player = localStorage.getItem('rumble-row.player.v1')!
    localStorage.setItem('crownfall.run.v1', localStorage.getItem('rumble-row.run.v1')!)
    localStorage.setItem('crownfall.player.v1', player)
    localStorage.setItem('crownfall.settings', JSON.stringify(settings))
    for (const key of ['run.v1', 'settings', 'player.v1']) localStorage.removeItem('rumble-row.' + key)
    return { settings, player }
  })
  await b.reload()
  await b.locator('.world').waitFor()
  assert.deepEqual(await save(b), matched)
  assert.deepEqual(await b.evaluate(() => JSON.parse(localStorage.getItem('rumble-row.settings')!)), previous.settings)
  assert.equal(requests, 1)

  await next(b)
  const second = await battle(b)
  assert.equal(await b.evaluate(() => localStorage.getItem('rumble-row.player.v1')), previous.player)
  assert.equal(second.run.round, 2)
  assert.equal(second.opponent?.source, 'demo')
  assert.equal(requests, 2)
  await b.close()

  const c = await player()
  assert.equal((await battle(c)).opponent?.source, 'player')
  await next(c)
  assert.deepEqual((await battle(c)).opponent, { ...recordSquad(second.run), source: 'player' })
  await next(c)
  await c.route('**' + matchPath, route => route.abort())
  assert.equal((await battle(c)).opponent?.source, 'demo')
  await click(c, 'Settings')
  await click(c, 'New Run')
  await click(c, 'Start new run')
  await c.locator('.shop-row').waitFor()
  assert.equal(await c.locator('.squad-row .vacancy').count(), 5)
  assert.ok(await c.locator('.battle').isDisabled())
  await c.reload()
  await c.locator('.shop-row').waitFor()
  assert.equal(await c.locator('.squad-row .vacancy').count(), 5)
  assert.deepEqual(errors, [])
  console.log('Verified automatic matches across three browser profiles, card order, reload, round isolation and offline fallback.')
} finally {
  await browser.close()
  server.close()
}
