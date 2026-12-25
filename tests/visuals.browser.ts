import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium, type Page } from 'playwright-core'
import { newRun, nextRound, shopMove } from '../src/game.ts'
import { ids, makeUnit, roster, type UnitId } from '../src/units.ts'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true })
const errors: string[] = []
const file = pathToFileURL('dist/RumbleRow.html').href
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const sizes = [[390,844], [768,1024], [1024,1024], [1280,720], [1920,800]]

function actionStyle(page: Page, name: string) {
  return button(page, name).evaluate(el => {
    const { backgroundColor, borderTopColor, color, fontFamily, fontSize, letterSpacing, textTransform } = getComputedStyle(el)
    return { backgroundColor, borderTopColor, color, fontFamily, fontSize, letterSpacing, textTransform }
  })
}

async function layout(page: Page, selector: string, count: number) {
  const rects = await page.locator(selector).evaluateAll(nodes => nodes.map(node => {
    const { left, right, top, bottom } = node.getBoundingClientRect()
    return { left, right, top, bottom }
  }))
  const { width, height } = page.viewportSize()!
  assert.equal(rects.length, count)
  for (const [i, a] of rects.entries()) {
    const label = `${width}×${height} ${selector} ${i}`
    assert.ok(a.left >= 0 && a.right <= width && a.bottom <= height && a.top >= 0, label)
    for (const b of rects.slice(0,i)) {
      assert.ok(a.right <= b.left || a.left >= b.right || a.top >= b.bottom || a.bottom <= b.top, label)
    }
  }
}

async function play(fallback: boolean) {
  const page = await browser.newPage({
    offline: true, viewport: { width: 1440, height: 900 },
    reducedMotion: fallback ? 'reduce' : 'no-preference',
  })
  page.setDefaultTimeout(12000)
  page.on('pageerror', e => errors.push(e.message.slice(0,240)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0,240)) })
  page.on('request', r => { if (r.url().startsWith('http')) errors.push(r.url()) })
  // Round two after recruiting the three opening cards into an empty squad.
  // This seed's second shop holds one copy and two new cards, and it meets a
  // five-unit demo squad with no pulls, copies or defeats before the second
  // clash, so both lines can be measured while paused.
  const first = [0,1,2].reduce((run, i) => shopMove(run, ['buy',i]), newRun(760))
  await page.addInitScript(({ run, fallback }) => {
    localStorage.setItem('rumble-row.run.v1', JSON.stringify({ run, phase: 'shop' }))
    if (fallback) {
      const gl = WebGL2RenderingContext.prototype
      gl.getExtension = new Proxy(gl.getExtension, {
        apply: (fn, self, args) => args[0] === 'EXT_color_buffer_float' ? null : Reflect.apply(fn,self,args),
      })
    }
  }, { run: nextRound(first, 'win'), fallback })
  await page.goto(file)
  await page.locator('.vacancy .i-plus').first().waitFor()
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(Array.from(document.images, img => img.decode()))
  })
  assert.equal(await page.locator('.no-motion').count(), fallback ? 1 : 0)
  assert.equal(await page.title(), 'Rumble Row · Auto Battler')
  assert.equal(await page.locator('.hud h1').textContent(), 'Rumble Row')
  await button(page, 'Unit guide').click()
  const factions = ['Human', 'Robot', 'Monster', 'Undead']
  assert.deepEqual(await page.locator('.filters button').allTextContents(), ['All', ...factions, 'Items'])
  await button(page, 'Items').click()
  assert.equal(await page.locator('.library article').count(), 9)
  for (const faction of factions) {
    await button(page, faction).click()
    assert.deepEqual((await page.locator('.library .family').allTextContents()).toSorted(),
      ['I', 'II', 'III', 'IV', 'V', 'VI'].flatMap(tier => Array(2).fill(`${faction} · Tier ${tier} · Level 1`)).toSorted())
  }
  await button(page, 'All').click()
  assert.equal(await page.locator('.library article').count(), 48)
  const { mirrored, ...portraits } = await page.locator('.library .portrait img').evaluateAll(async nodes => {
    const images = nodes as HTMLImageElement[]
    await Promise.all(images.map(image => image.decode()))
    const nameOf = (image: HTMLImageElement) => image.closest('.unit-card')!.querySelector<HTMLElement>('.card-name')!
    const flipped = new Set(images.filter(image => {
      const transform = getComputedStyle(image).transform
      return transform !== 'none' && new DOMMatrixReadOnly(transform).a < 0
    }))
    // Faces, lenses and distinctive equipment, in percentages
    // of the original painting (left, top, right, bottom).
    const landmarks: Record<string, [number, number, number, number]> = {
      Sniper: [11, 17, 79, 72], // Barrel, scope, eye and trigger hand
      Boomwalker: [12, 15, 83, 80], // Tank, lens and both leg joints
      Burstbot: [13, 10, 76, 72],
      Slicebot: [34, 35, 74, 89],
      Firespout: [16, 26, 65, 79],
      Sentry: [20, 21, 78, 75],
      Beamdrone: [22, 30, 82, 78], // Lens, wing mounts and beam
      Arclight: [24, 16, 92, 66],
      'Fix-o-matic': [31, 34, 83, 85],
      Plasmodrone: [27, 26, 83, 94], // Tail cannon, crest and eye
      Piercebot: [22, 16, 68, 72],
      'Dark Golem': [26, 26, 92, 85],
      'Ice Golem': [30, 25, 96, 85],
    }
    return {
      mirrored: [...flipped].map(image => nameOf(image).textContent),
      unique: new Set(images.map(image => image.src)).size,
      fullSize: images.every(image => image.naturalWidth === 656 && image.naturalHeight === 738),
      badCrops: images.flatMap(image => {
        const frame = image.parentElement!
        const name = nameOf(image)
        // Check the untransformed card. Hover and rotation must not affect these measurements.
        const covered = image.offsetLeft <= 1 && image.offsetTop <= 1 &&
          image.offsetLeft + image.offsetWidth >= frame.clientWidth - 1 &&
          image.offsetTop + image.offsetHeight >= frame.clientHeight - 1
        const bounds = landmarks[name.textContent!]
        const fits = frame.clientHeight > frame.clientWidth && name.scrollWidth <= name.clientWidth + 1
        // Use fractional CSS widths. Integer pixel rounding can turn 120% into 121%.
        const width = (el: Element) => parseFloat(getComputedStyle(el).width)
        const zoom = Math.round(100 * width(image) / width(frame))
        let framed = zoom <= 120
        if (bounds) {
          // Keep these features in view and large enough to read at shop size.
          const [x1, y1, x2, y2] = bounds
          const [left, right] = flipped.has(image) ? [100 - x2, 100 - x1] : [x1, x2]
          const x = (percent: number) => (image.offsetLeft + image.offsetWidth * percent / 100) / frame.clientWidth
          const y = (percent: number) => (image.offsetTop + image.offsetHeight * percent / 100) / frame.clientHeight
          const span = Math.max(x(right) - x(left), y(y2) - y(y1))
          framed = x(left) >= 0 && y(y1) >= 0 && x(right) <= 1 && y(y2) <= 1 && span >= 0.6
        }
        return covered && fits && framed ? [] : [name.textContent]
      }),
    }
  })
  assert.deepEqual(portraits, { unique: 48, fullSize: true, badCrops: [] })
  // Read near-frontal poses by the direction of the action or weapon.
  const facesRightInSource = new Set<UnitId>([
    'Archer', 'Soulfire', 'Reaper', 'Necromancer', 'DeathKnight', 'Banshee', 'SkeletalDragon',
  ])
  for (const faction of factions) {
    const units = ids.filter(id => roster[id].family === faction)
    const right = units.filter(id => facesRightInSource.has(id) !== mirrored.includes(roster[id].name))
    assert.equal(right.length, units.length / 2, `${faction} card directions should be balanced`)
  }
  const footmanTransform = await button(page, 'View Footman art').locator('img').evaluate(img => getComputedStyle(img).transform)
  // Fire Mage is the second card of the guide, which lists cards in the order the shop opens them.
  const mage = button(page, 'View Fire Mage art')
  await mage.click()
  const art = page.getByRole('dialog', { name: 'Card art' })
  assert.equal(await art.locator('img').getAttribute('src'), await mage.locator('img').getAttribute('src'))
  const uncropped = await art.locator('img').evaluate(img =>
    Math.abs(img.clientHeight - img.clientWidth * 9 / 8) < 1 && img.clientWidth === img.parentElement!.clientWidth)
  assert.ok(uncropped, 'The gallery shows the entire painting')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await art.locator('strong').textContent(), 'Footman')
  assert.equal(await art.locator('img').evaluate(img => getComputedStyle(img).transform), footmanTransform)
  await page.keyboard.press('ArrowLeft')
  assert.equal(await art.locator('strong').textContent(), 'Frost Lich')
  await button(page, 'Next portrait').click()
  assert.equal(await art.locator('strong').textContent(), 'Footman')
  await page.keyboard.press('Escape')
  await art.waitFor({state: 'detached'})
  assert.ok(await mage.evaluate(el => el === document.activeElement))
  await button(page, 'Close').click()
  for (const [width,height] of sizes) {
    await page.setViewportSize({ width, height })
    await layout(page, '.hud h1, .resources, .hud nav', 3)
    await layout(page, '.slot, .controls button', 13)
    assert.ok(await page.locator('.lineup .portrait').evaluateAll(frames =>
      frames.every(f => f.clientHeight > f.clientWidth)), 'Both rows retain tall portraits')
    const shop = await page.locator('.shop-row').boundingBox()
    const squad = await page.locator('.squad-row').boundingBox()
    assert.ok(shop && squad && shop.y + shop.height <= squad.y + 1, 'The squad is below the shop')
    const back = await page.locator('.direction.back').boundingBox()
    const front = await page.locator('.direction.front').boundingBox()
    assert.ok(back && front && back.x < front.x, 'The front is the rightmost slot')
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  for (const i of [0,1,2]) await page.locator('.shop-row .slot').nth(i).locator('.card-button').click()
  // The copy merged for one of the three needed for a second star.
  assert.equal(await page.locator('.squad-row .pips').count(), 1)
  const prepared = await page.locator('.squad-row .card-name').allTextContents()
  assert.equal(prepared.length, 5)
  assert.equal(prepared.at(-1), 'Footman')
  const primary = await actionStyle(page, 'Battle')
  await button(page, 'Battle').click()
  assert.match(await page.locator('.army').first().innerText(), /Your Squad/i)
  await page.locator('.preparing').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.field-error').count(), 0)
  await page.waitForFunction(() => {
    const lead = document.querySelector('.leading.side-0')?.getBoundingClientRect()
    return lead && (lead.x + lead.width/2) > window.innerWidth * .392
  })
  await button(page, 'Pause').click()
  await page.mouse.move(1, 1)
  await button(page, 'Resume').waitFor()
  for (const [width,height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await layout(page, '.tag, .matchup, .playbyplay, .arena .controls', 13)
    const tags = await page.locator('.tag').evaluateAll(nodes => nodes.map(el => {
      const r = el.getBoundingClientRect()
      return { x: r.x + r.width/2, y: r.top, font: getComputedStyle(el).fontSize }
    }).sort((a,b) => a.x - b.x))
    assert.ok(tags.every(t => Math.abs(t.y - tags[0].y) < 1))
    if (width <= 930) {
      assert.ok(tags.every(t => t.font === tags[0].font), 'Phone labels keep reserve stats as large as lead stats')
    }
    // Large wings and tails increase the space between individual allies.
    const slot = await page.locator('.arena').evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--slot-width')))
    assert.ok(tags[5].x - tags[4].x > 2 * slot, 'Leave two standard slots between the leads')
    const deployed = await page.locator('.marker.side-0').evaluateAll(units =>
      units.sort((a,b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
        .map(unit => unit.querySelector('h3')?.textContent))
    assert.deepEqual(deployed, prepared, 'Allied battle order matches the bottom row left to right')
    for (const side of [0, 1]) {
      const centers = await page.locator(`.side-${side} .tag`).evaluateAll(tags =>
        tags.map(el => el.getBoundingClientRect().x + el.getBoundingClientRect().width/2))
      assert.equal(centers.length, 5)
      assert.ok(centers.every((x, i) => {
        const previous = i ? centers[i-1] : width / 2
        return side ? x > previous : x < previous
      }), 'The formation follows card order and the opponent mirrors it')
    }
  }
  const still = await page.screenshot()
  await page.waitForTimeout(145)
  assert.ok(still.equals(await page.screenshot()), 'Pause must freeze the rendered scene')
  if (fallback) await button(page, 'Skip').click()
  else {
    await page.locator('.speed').click()
    await button(page, 'Resume').click()
  }
  await page.getByRole('dialog', { name: 'Victory' }).waitFor({ timeout: 25000 })
  await page.locator('.award img').evaluate(el => (el as HTMLImageElement).decode())
  await page.setViewportSize({ width: 1280, height: 720 })
  assert.deepEqual(await actionStyle(page, 'Next Round'), primary, 'Next Round matches the Battle button')
  assert.equal(await button(page, 'Next Round').locator('.i-flag').count(), 1)
  await button(page, 'Next Round').click()
  await button(page, 'Battle').waitFor()
  await page.close()
}

async function preparationTips() {
  const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' })
  const run = {
    ...newRun(48), round: 4,
    squad: [makeUnit('Footman'), null, makeUnit('FireMage'), null, makeUnit('Squirrel')],
    items: [{ id: 'Rations' }, { id: 'Whetstone' }],
  }
  await page.addInitScript(run => localStorage.setItem('rumble-row.run.v1', JSON.stringify({ run, phase: 'shop' })), run)
  await page.goto(file)
  const check = async (name: string) => {
    const tip = page.locator('.slot .tip:visible')
    assert.deepEqual(await tip.locator('h3').allTextContents(), [name])
    assert.ok(await tip.evaluate(el => {
      // Passive tooltips let clicks through. Enable hit testing just for the paint-order check.
      const { left, top, width, height, right, bottom } = el.getBoundingClientRect()
      el.style.pointerEvents = 'auto'
      const clear = [0.2, 0.5, 0.8].every(y => el.contains(document.elementFromPoint(left + width/2, top + y*height)))
      el.style.removeProperty('pointer-events')
      return clear && left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight
    }), name + ' tooltip stays on screen and above other cards')
  }
  const offer = page.locator('.offer .card-button').nth(2)
  const items = page.locator('.ware .card-button')
  await page.locator('[data-slot="2"] .card-button').click()
  await page.keyboard.press('Escape')
  await offer.hover()
  await check('Alligator')
  await items.last().click()
  await items.first().hover()
  await check('Rations')
  // Tab with the mouse parked on the item, then move back to the cards.
  await page.keyboard.press('Tab')
  await check('Squirrel')
  await page.locator('[data-slot="0"] .card-button').hover()
  await check('Footman')
  await page.setViewportSize({ width: 390, height: 844 })
  await offer.hover()
  await check('Alligator')
  await page.close()
}

async function shopFreeze() {
  const page = await browser.newPage({ offline: true })
  // An older save with one item frozen should retain the player's squad and all offers.
  const { shopFrozen: _, ...run } = shopMove(newRun(7137), ['buy', 0])
  const legacy = { ...run, shop: run.shop.map(o => o && { ...o, frozen: false }),
    items: run.items.map(o => o && { ...o, frozen: true }) }
  await page.addInitScript(run => {
    const key = 'rumble-row.run.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ run, phase: 'shop' }))
  }, legacy)
  await page.goto(file)
  await button(page, 'Thaw').waitFor()
  assert.equal(await page.locator('.squad-row .card-name').textContent(), 'Footman')
  assert.equal(await page.locator('.shop-row .frozen').count(), 3)
  assert.equal(await page.locator('.shop-row button:not(.card-button)').count(), 0)
  for (const target of ['.offer', '.ware']) {
    await page.locator(target + ' .card-button').first().click({ button: 'right' })
    assert.equal(await page.locator('.shop-row .frozen').count(), 3)
  }
  await button(page, 'Thaw').click()
  await button(page, 'Freeze').waitFor()
  await page.reload()
  await button(page, 'Freeze').waitFor()
  assert.equal(await page.locator('.shop-row .frozen').count(), 0)
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('rumble-row.run.v1')!).run),
    { ...run, shopFrozen: false })
  await page.close()
}

async function damageNumbers() {
  // Valkyrie hits for 4, gains 3 attack, then deals a lethal 7. Watch both transitions.
  const page = await browser.newPage({ offline: true, viewport: { width: 960, height: 540 } })
  const run = { ...newRun(48), round: 4, items: [null, null], squad: [makeUnit('Valkyrie'), null, null, null, null] }
  const opponent = { source: 'demo', round: run.round, squad: [makeUnit('DragonPup')] }
  await page.addInitScript(save => {
    localStorage.setItem('rumble-row.run.v1', JSON.stringify(save))
    localStorage.setItem('rumble-row.settings', JSON.stringify({ audio: false, music: false, motion: true, speed: 2 }))
  }, { run, phase: 'battle', opponent })
  await page.goto(file)
  const hits = await page.locator('.marker.side-1.leading').evaluate(async marker => {
    const label = marker.querySelector<HTMLElement>('.change')!
    const events: { text: string; opacity: number[] }[] = []
    let last = ''
    const limit = performance.now() + 15000
    while (!document.querySelector('.outcome') && performance.now() < limit) {
      await new Promise(requestAnimationFrame)
      const opacity = label.getClientRects().length
        ? Number(getComputedStyle(label).opacity) * Number(getComputedStyle(marker).opacity) : 0
      const text = opacity > 0 ? label.textContent : ''
      if (text && text !== last) events.push({ text, opacity: [] })
      if (text) events.at(-1)!.opacity.push(opacity)
      last = text
    }
    return events
  })
  assert.deepEqual(hits.map(hit => hit.text), ['−4', '−7'])
  for (const { text, opacity } of hits) {
    assert.ok(opacity.length > 1 && opacity[0] === 1, text + ' appears at full strength for a readable hit')
    assert.ok(opacity.every((v, i) => !i || v <= opacity[i-1]), text + ' never flashes back after fading')
  }
  await page.close()
}

async function battleStars() {
  const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' })
  const squad = [makeUnit('Footman',3), makeUnit('FireMage',2), makeUnit('Beamdrone'),
    makeUnit('Alligator',3), makeUnit('DragonPup',2)]
  const run = { ...newRun(760), squad }
  const opponent = { source: 'demo', round: run.round, squad: squad.toReversed() }
  await page.addInitScript(save => localStorage.setItem('rumble-row.run.v1', JSON.stringify(save)),
    { run, phase: 'battle', opponent })
  await page.goto(file)
  await page.locator('.marker.leading .tag').first().waitFor()
  await button(page, 'Pause').click()
  for (const [width, height] of [[390,844], [844,390], [1280,720]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await layout(page, '.tag, .matchup, .playbyplay, .arena .controls', 13)
    for (const [side, team] of [squad, opponent.squad].entries()) {
      const counts = await page.locator(`.side-${side} .tag`).evaluateAll(tags => tags.map(tag => {
        const stats = tag.querySelector('.vitals span')!.getBoundingClientRect()
        return Array.from(tag.querySelectorAll('.i-star')).filter(icon => {
          const star = icon.getBoundingClientRect()
          return star.width > 0 && star.bottom <= stats.top
        }).length
      }))
      assert.deepEqual(counts, team.map(u => u.level), 'Stars above the stats match each unit on side ' + side)
    }
  }
  await page.close()
}

try {
  await preparationTips()
  await shopFreeze()
  await damageNumbers()
  await battleStars()
  await play(false)
  await play(true)
  assert.deepEqual(errors, [])
  console.log('Verified preparation tooltips, shop freezing, damage numbers, unit stars, squad separation, card order, combat, results and graphics fallback.')
} finally {
  await browser.close()
}
