import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium, type Page } from 'playwright-core'
import { newRun, nextRound, shopMove } from '../src/game.ts'
import { ids, roster, type UnitId } from '../src/units.ts'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true })
const errors: string[] = []
const file = pathToFileURL('dist/RumbleRow.html').href
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const sizes = [[390,844], [768,1024], [1024,1024], [1280,720], [1920,800]]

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
      return { x: r.x + r.width/2, y: r.top }
    }).sort((a,b) => a.x - b.x))
    assert.ok(tags.every(t => Math.abs(t.y - tags[0].y) < 1))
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
  await button(page, 'Next Round').click()
  await button(page, 'Battle').waitFor()
  await page.close()
}

try {
  await play(false)
  await play(true)
  assert.deepEqual(errors, [])
  console.log('Verified the straight lineup, squad separation, card order, combat, results and graphics fallback at five sizes.')
} finally {
  await browser.close()
}
