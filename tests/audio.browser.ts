import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { gameServer } from '../server/serve.ts'
import { matchPath, recordSquad } from '../src/squads.ts'
import { newRun } from '../src/game.ts'
import { makeUnit } from '../src/units.ts'
import sounds from '../src/unit-sounds.json' with { type: 'json' }
import tracks from '../src/music.json' with { type: 'json' }

declare global {
  interface Window {
    musicSources: Set<AudioBufferSourceNode>
    meter?: AnalyserNode
  }
}

const server = gameServer().listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
assert.ok(address && typeof address === 'object')
const url = `http://127.0.0.1:${address.port}`
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true })
try {
  const page = await browser.newPage({ hasTouch: true })
  page.setDefaultTimeout(12000)
  const events: string[] = []
  page.on('pageerror', err => events.push(err.message.slice(0,120)))
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()

  // Observe real Web Audio output after the fade and check the decoded loop length.
  await page.addInitScript(() => {
    window.musicSources = new Set()
    window.AudioContext = class extends AudioContext {
      createBufferSource() {
        const source = super.createBufferSource()
        window.musicSources.add(source)
        source.addEventListener('ended', () => window.musicSources.delete(source))
        return source
      }
      createGain() {
        const gain = super.createGain()
        window.meter = this.createAnalyser()
        gain.connect(window.meter)
        return gain
      }
    }
  })
  const hear = (track: keyof typeof tracks) => page.waitForFunction(seconds => {
    if (window.musicSources.size !== 1 || window.meter?.context.state !== 'running') return false
    const [source] = window.musicSources
    const pcm = new Float32Array(window.meter.fftSize)
    window.meter.getFloatTimeDomainData(pcm)
    return source.loop && Math.abs(source.loopEnd - source.loopStart - seconds) < .003 &&
      source.playbackRate.value === 1 && pcm.some(v => Math.abs(v) > .001)
  }, tracks[track].seconds)

  // Check the actual bytes embedded in the single-file build in Chrome's decoder.
  await page.goto(pathToFileURL('dist/RumbleRow.html').href)
  const files = Object.values(sounds).flatMap(s => [s.ready.file, s.attack.file, s.die.file, ...(s.hit ? [s.hit.file] : [])])
  const silent = await page.evaluate(async files => {
    const context = new OfflineAudioContext(1, 1, 44100)
    const silent = []
    for (const file of files) {
      const uri = window.rumbleRowAssets?.['audio/' + file]
      if (!uri?.startsWith('data:audio/mpeg;')) throw new Error('Missing clip ' + file)
      const pcm = await context.decodeAudioData(await (await fetch(uri)).arrayBuffer())
      if (!pcm.getChannelData(0).some(v => Math.abs(v) > .001)) silent.push(file)
    }
    return silent
  }, files)
  assert.deepEqual(silent, [])
  await page.keyboard.press('Tab')
  await hear('shop')
  const visibility = (hidden: boolean) => page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await visibility(true)
  await page.waitForFunction(() => window.meter?.context.state === 'suspended')
  await visibility(false)
  await hear('shop')
  await page.evaluate(() => Reflect.deleteProperty(document, 'hidden'))
  await page.locator('.shop-row .card-button').first().click()
  await click('Battle')
  await hear('battle')
  await click('Pause')
  await page.waitForFunction(() => window.meter?.context.state === 'suspended')
  await page.locator('.speed').click()
  await click('Resume')
  await hear('battle')
  await click('Skip')
  await page.waitForFunction(() => window.musicSources.size === 0)
  await click('Next Round')
  await hear('shop')
  await click('Settings')
  const music = page.getByRole('switch', { name: 'Music' })
  await music.click()
  await page.waitForFunction(() => window.meter?.context.state === 'closed')
  await page.reload()
  await click('Settings')
  assert.equal(await music.getAttribute('aria-checked'), 'false')
  assert.equal(await page.evaluate(() => window.musicSources.size), 0)
  assert.equal(await page.getByRole('switch', { name: 'Sound effects' }).getAttribute('aria-checked'), 'true')
  await music.click()
  await hear('shop')
  console.log('Verified offline lobby and arena music, loops, tab visibility, pause, speed, results and saved music preference.')

  // A real fight, with both the ranged shot and two melee attacks. Listen
  // for Chrome's playing event so a rejected play() cannot pass the test.
  // Sentry is on sale from round nine. This Footman outlasts the Archer's shot and falls her in the second clash.
  const other = { ...newRun(123), round: 9 }
  other.squad = [{ ...makeUnit('Footman'), attack: 3, health: 14 }, null, null, null, null]
  const publish = await fetch(url + matchPath, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...recordSquad(other), player: 'e'.repeat(32) }),
  })
  assert.equal(publish.status, 200)
  const run = { ...newRun(235), round: 9 }
  run.squad = [{ ...makeUnit('Archer'), attack: 5, health: 5 }, null, null, null, null]
  run.shop = (['FireMage', 'Archer', 'Sentry', 'Footman'] as const).map(id => ({ id, frozen: false }))
  run.items = [null, null]
  await page.addInitScript(run => {
    localStorage.setItem('rumble-row.run.v1', JSON.stringify({run, phase:'shop'}))
    const Native = window.Audio
    window.Audio = class extends Native {
      constructor(src?: string) {
        super(src)
        for (const event of ['playing','pause','error']) this.addEventListener(event, () => {
          const key = [event, this.src.split('/').pop(), this.playbackRate].join(' ')
          console.log('audio-test ' + key)
        })
      }
    }
  }, run)
  page.on('console', msg => {
    const text = msg.text()
    if (text.startsWith('audio-test ')) events.push(text.slice(11))
  })
  const waitFor = (event: string) => page.waitForEvent('console', m => m.text() === 'audio-test ' + event)
  await page.goto(url)
  const offer = (index: number) => page.locator('.shop-row .slot').nth(index).locator('.card-button')
  // A touch opens an inspection dialog. Only confirming the purchase speaks.
  await offer(0).tap()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap()
  await offer(0).tap()
  const recruit = page.locator('.mobile-unit .primary')
  await recruit.waitFor()
  assert.equal(events.length, 0)
  await Promise.all([waitFor('playing fire_mage_ready.mp3 1'), recruit.tap()])
  await Promise.all([waitFor('playing archer_ready.mp3 1'), offer(1).click()])
  assert.equal(await page.locator('.squad-row .pips').count(), 1)
  await Promise.all([
    waitFor('playing sentry_ready.mp3 1'),
    offer(2).dragTo(page.locator('[data-slot="2"] .card-button')),
  ])
  await offer(3).click()
  await page.getByText('You need 3 gold to recruit.').waitFor()
  await hear('shop')
  assert.deepEqual(events.filter(s => s.startsWith('playing ') && s.includes('_ready.mp3')), [
    'playing fire_mage_ready.mp3 1', 'playing archer_ready.mp3 1', 'playing sentry_ready.mp3 1',
  ])
  // Restore the one-on-one fixture before testing combat playback.
  await page.reload()
  await Promise.all([waitFor('playing archer_attack.mp3 1'), click('Battle')])
  await Promise.all([waitFor('pause archer_attack.mp3 1'), click('Pause')])
  await page.locator('.speed').click()
  await Promise.all([waitFor('playing archer_attack.mp3 2'), waitFor('playing archer_die.mp3 2'), click('Resume')])
  await page.locator('.outcome').waitFor()
  for (const file of ['archer_hit','footman_attack','footman_hit']) {
    assert.ok(events.includes('playing ' + file + '.mp3 2'), events.join(', '))
  }
  assert.equal(events.filter(s => s.includes('playing archer_die')).length, 1)
  assert.ok(events.every(s => s.startsWith('playing ') || s.startsWith('pause ')), events.join(', '))
  // Wait for the new shop's sound before starting the muted purchase check.
  await Promise.all([waitFor('playing reroll.mp3 1'), click('Next Round')])
  await click('Settings')
  await page.getByRole('switch', { name: 'Sound effects' }).click()
  await click('Close')
  events.length = 0
  await offer(0).click()
  await page.locator('.shop-row .sold').first().waitFor()
  await click('Battle')
  await hear('battle')
  await page.locator('.outcome').waitFor({ timeout: 20000 })
  assert.deepEqual(events.filter(s => !s.startsWith('pause ')), [])
  console.log('Decoded', files.length, 'Hades clips offline. Verified touch previews, recruitment, merging, drag, failed buys, combat audio and mute in Chrome.')
} finally {
  await browser.close()
  server.close()
}
