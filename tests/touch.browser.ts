import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium, type Locator } from 'playwright-core'
import { newRun } from '../src/game.ts'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true })
const page = await browser.newPage({
  hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 }, offline: true,
})
const errors: string[] = []
page.on('pageerror', e => errors.push(e.message.slice(0, 180)))
page.setDefaultTimeout(8000)
const button = (name: string) => page.getByRole('button', { name, exact: true })
const offer = (i: number) => page.locator('.shop-row .slot').nth(i).locator('.card-button')
const ware = (i: number) => page.locator('.shop-row .ware').nth(i).locator('.card-button')
const slot = (i: number) => page.locator(`[data-slot="${i}"] .card-button`)
const squad = () => page.locator('.squad-row .slot .card-name').allTextContents()
const preview = page.locator('.mobile-unit')
const inspector = page.locator('.squad-inspector')
const devices = [[320,568], [390,844], [540,840], [640,360], [740,320], [844,390], [810,550], [1024,768], [1180,820], [568,320]]
const insets = (width: number) => ({
  left: width === 844 ? 44 : 0,
  right: width === 844 ? 44 : 0,
  bottom: width === 844 ? 21 : width === 810 ? 20 : 0,
})

async function size(width: number, height: number) {
  await page.setViewportSize({ width, height })
  await touch.send('Emulation.setSafeAreaInsetsOverride', { insets: insets(width) })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

async function checkTargets(selector: string, count: number) {
  const boxes = await page.locator(selector).evaluateAll(nodes => nodes.map(el => {
    const { left, right, top, bottom, width, height } = el.getBoundingClientRect()
    const point = document.elementFromPoint(left + width/2, top + height/2)
    const clipped = el.matches('.action, .mini') && el.scrollWidth > el.clientWidth + 1
    return { left, right, top, bottom, width, height, hittable: el.contains(point), clipped }
  }))
  assert.equal(boxes.length, count)
  const { width, height } = page.viewportSize()!
  const safe = insets(width)
  for (const b of boxes) {
    const desc = `${width}×${height} ${selector} ${JSON.stringify(b)}`
    assert.ok(b.left >= safe.left && b.right <= width - safe.right && b.top >= 0 && b.bottom <= height - safe.bottom, desc)
    assert.ok(Math.round(b.width) >= 44 && Math.round(b.height) >= 44 && b.hittable, desc)
    assert.ok(!b.clipped, desc)
  }
}

// Real touch sequences exercise pointer capture, cancellation and post-drag clicks.
const touch = await page.context().newCDPSession(page)
async function swipe(from: Locator, to: Locator, cancel?: 'pointer' | 'escape') {
  const a = await from.boundingBox(), b = await to.boundingBox()
  assert.ok(a && b)
  for (let step = 0; step <= 8; step++) {
    const t = step / 8
    const x = (a.x + a.width/2) * (1-t) + (b.x + b.width/2) * t
    const y = (a.y + a.height/2) * (1-t) + (b.y + b.height/2) * t
    await touch.send('Input.dispatchTouchEvent', {
      type: step ? 'touchMove' : 'touchStart', touchPoints: [{ x, y }],
    })
  }
  await page.locator('.drag-copy.lifted').waitFor()
  if (cancel === 'escape') {
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.drag-copy').count(), 0)
  }
  await touch.send('Input.dispatchTouchEvent', { type: cancel === 'pointer' ? 'touchCancel' : 'touchEnd', touchPoints: [] })
  await page.locator('.drag-copy').waitFor({ state: 'detached' })
}

try {
  // A first run always opens with Footman, Fire Mage, Alligator and Rations.
  await page.addInitScript(run => {
    localStorage.setItem('rumble-row.run.v1', JSON.stringify({ run, phase: 'shop' }))
    localStorage.setItem('rumble-row.settings', JSON.stringify({ motion: true, audio: false, music: false, speed: 1 }))
  }, newRun(8))
  await page.goto(pathToFileURL('dist/RumbleRow.html').href)
  await offer(0).waitFor()
  await page.evaluate(() => document.fonts.ready.then(() => true))
  const settle = (dialog: Locator) => dialog.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => true))
  for (const [width, height] of devices) {
    await size(width, height)
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), height, 'Shop fits the screen')
    // Three menu buttons, three offers, one item, five squad slots and three controls.
    await checkTargets('.hud nav button, .lineup .card-button, .controls button', 15)
    await offer(2).tap()
    await preview.waitFor()
    await settle(preview)
    await checkTargets('.mobile-unit button', 2)
    assert.equal(await preview.getByRole('button', { name: /Freeze|Thaw/ }).count(), 0)
    await preview.locator('.close').tap()
    await ware(0).tap()
    await page.getByRole('dialog', { name: 'Buy item' }).waitFor()
    await settle(preview)
    await checkTargets('.mobile-item button', 2)
    assert.equal(await preview.getByRole('button', { name: /Freeze|Thaw/ }).count(), 0)
    assert.ok(await preview.evaluate(el => {
      const art = el.querySelector('.preview-item')!.getBoundingClientRect()
      const info = el.querySelector('.unit-info')!.getBoundingClientRect()
      return art.bottom <= info.top || art.right <= info.left
    }), 'Item artwork is clear of its description')
    await preview.locator('.close').tap()
    assert.deepEqual(await squad(), [])
  }
  await button('Unit guide').tap()
  await button('Items').tap()
  assert.equal(await page.locator('.library article').count(), 9)
  await button('Robot').tap()
  assert.equal(await page.locator('.library article').count(), 12)
  await button('View Boomwalker art').tap()
  for (const [width, height] of devices) {
    await size(width, height)
    await checkTargets('.gallery button', 3)
  }
  await button('Previous portrait').tap()
  assert.equal(await page.locator('.gallery strong').textContent(), 'Dark Golem')
  const image = await page.locator('.gallery img').boundingBox()
  assert.ok(image)
  for (const dx of [60, 30, 0, -30, -60]) {
    const x = image.x + image.width / 2 + dx
    const y = image.y + image.height / 2
    await touch.send('Input.dispatchTouchEvent', {
      type: dx === 60 ? 'touchStart' : 'touchMove', touchPoints: [{ x, y }],
    })
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.locator('.gallery strong', { hasText: 'Boomwalker' }).waitFor()
  await button('Close art').tap()
  assert.equal(await button('Robot').getAttribute('aria-pressed'), 'true')
  await button('Close').tap()
  await offer(2).tap()
  const dialog = page.getByRole('dialog', { name: 'Recruit unit' })
  await dialog.waitFor()
  await page.locator('.reroll').focus()
  assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), 'Preview keeps focus inside')
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'detached' })
  assert.deepEqual(await squad(), [])
  await button('Freeze').tap()
  assert.equal(await page.locator('.offer.frozen').count(), 3)
  assert.equal(await page.locator('.ware.frozen').count(), 1)
  assert.ok(await button('Reroll for 1 gold').isDisabled())
  await ware(0).tap()
  assert.equal(await preview.getByRole('button', { name: /Freeze|Thaw/ }).count(), 0)
  await preview.locator('.close').tap()
  await offer(2).tap()
  assert.equal(await preview.getByRole('button', { name: /Freeze|Thaw/ }).count(), 0)
  await size(844, 390)
  await preview.locator('.primary').tap()
  assert.deepEqual(await squad(), ['Alligator'])
  assert.equal(await page.locator('.frozen').count(), 3)
  await button('Thaw').tap()
  assert.equal(await page.locator('.frozen').count(), 0)
  await swipe(offer(0), slot(2), 'pointer')
  assert.deepEqual(await squad(), ['Alligator'])
  await swipe(offer(0), slot(2), 'escape')
  assert.deepEqual(await squad(), ['Alligator'])
  await swipe(offer(0), slot(2))
  assert.deepEqual(await squad(), ['Footman', 'Alligator'])
  assert.equal(await preview.count(), 0)
  await slot(2).tap()
  await inspector.waitFor()
  for (const [width, height] of devices) {
    await size(width, height)
    await checkTargets('.squad-inspector button, .squad-row .card-button', 7)
  }
  await slot(0).tap()
  assert.deepEqual(await squad(), ['Alligator', 'Footman'])
  await swipe(slot(2), slot(4))
  assert.equal(await slot(4).locator('.card-name').textContent(), 'Alligator')
  await slot(4).tap()
  await slot(0).tap()
  assert.deepEqual(await squad(), ['Footman', 'Alligator'])
  // Choose an item, think again, then choose it once more and tap the unit to feed.
  const stats = (i: number) => slot(i).locator('.card-stats').innerText().then(text => text.match(/\d+/g)!.map(Number))
  const before = await stats(0)
  await ware(0).tap()
  await preview.locator('.primary').tap()
  await page.locator('.ware.armed').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.ware.armed').count(), 0)
  await ware(0).tap()
  await preview.locator('.primary').tap()
  await slot(0).tap()
  assert.deepEqual(await stats(0), before.map(n => n + 1))
  assert.equal(await page.locator('.shop-row .ware.empty').count(), 2)
  assert.equal(await inspector.count(), 0)
  // One gold is left, which buys nothing.
  await offer(1).tap()
  assert.ok(await preview.locator('.primary').isDisabled())
  await preview.locator('.close').tap()
  await slot(4).tap()
  await inspector.locator('.sell').tap()
  assert.deepEqual(await squad(), ['Alligator'])
  await button('Freeze').tap()
  assert.equal(await page.locator('.offer.frozen').count(), 1)
  await button('Thaw').tap()
  assert.equal(await page.locator('.offer.frozen').count(), 0)
  await button('Reroll for 1 gold').tap()
  await button('Battle').tap()
  await button('Pause').tap()
  await page.locator('.preparing').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.field-error').count(), 0)
  for (const [width, height] of devices) {
    await size(width, height)
    await checkTargets('.hud nav button, .arena .controls button', 6)
  }
  await button('Battle speed 1x').tap()
  await button('Battle speed 2x').waitFor()
  await button('Resume').tap()
  await button('Skip').tap()
  await settle(page.locator('.outcome'))
  for (const [width, height] of devices) {
    await size(width, height)
    await checkTargets('.outcome button', 2)
    const advance = button('Next Round')
    const before = await advance.boundingBox()
    await button('View battle log').tap()
    assert.equal(await button('Hide battle log').getAttribute('aria-expanded'), 'true')
    await checkTargets('.outcome button', 2)
    assert.deepEqual(await advance.boundingBox(), before, 'Next Round stays in place when the log opens')
    await button('Hide battle log').tap()
  }
  await button('Next Round').tap()
  await page.locator('.shop-row').waitFor()
  await size(1024, 768)
  // A new round always offers a copy of a card in the squad. One copy is a third of the way to a star.
  await page.locator('.offer.match .card-button').first().tap()
  await preview.getByRole('button', { name: /Merge/ }).tap()
  assert.equal(await page.locator('.squad-row .pips').count(), 1)
  assert.equal(await page.locator('.squad-row .rank-2').count(), 0)
  // Drag the round's item straight onto the unit.
  await swipe(ware(0), slot(0))
  assert.equal(await page.locator('.shop-row .ware.empty').count(), 2)
  assert.deepEqual(errors, [])
  console.log(`Verified safe areas, taps, drags, cancellation, items, merges, battles and results across ${devices.length} phone and tablet sizes.`)
} finally {
  await browser.close()
}
