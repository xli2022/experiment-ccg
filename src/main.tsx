import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Icon, Symbols } from './Icons.tsx'
import { Guide } from './Guide.tsx'
import { asset } from './assets.ts'
import { Shop } from './Shop.tsx'
import { Arena, Result } from './Arena.tsx'
import { findOpponent } from './matchmaking.ts'
import { readStored, writeStored } from './storage.ts'
import { opponentName, validSnapshot, type GameSave } from './squads.ts'
import { battleFor, GOAL, GROWS, LIVES, newRun, nextRound, OPENS, score, shopMove, validSave, type Run } from './game.ts'
import { reviveUnitId } from './unit-ids.ts'
import { tierLabel } from './units.ts'
import { sound } from './audio.ts'
import { useMusic } from './music.ts'
import '@fontsource/lilita-one/latin-400.css'
import '@fontsource/luckiest-guy/latin-400.css'
import './style.css'
import './cards.css'
import './panels.css'
import './arena.css'
import './small.css'
import './touch.css'

type Panel = 'Units' | 'How to play' | 'Settings' | 'New run'
const seed = () => Math.floor(Math.random() * 2 ** 32)

function load(): GameSave {
  try {
    const save = JSON.parse(readStored('run.v1') ?? 'null', reviveUnitId)
    // Older saves could hold individual offers. Keep every saved offer by freezing the shop.
    const run = save?.run
    if (run && !('shopFrozen' in run)) {
      const stock = [...run.shop, ...run.items].filter(Boolean)
      if (stock.every(o => typeof o.frozen === 'boolean')) {
        run.shopFrozen = stock.some(o => o.frozen)
        for (const o of stock) delete o.frozen
      }
    }
    if (validSave(save)) {
      if (save.phase === 'shop') return { run: save.run, phase: 'shop' }
      if (!save.opponent) return { run: save.run, phase: save.phase }
      const other = save.opponent
      if (validSnapshot(other) && other.round === save.run.round) {
        // Finish matches locked in older saves without submitting them again.
        const source = 'source' in other && (other.source === 'player' || other.source === 'demo')
          ? other.source : 'saved'
        return { ...save, opponent: { round: other.round, squad: other.squad, source } }
      }
    }
  } catch { /* Private browsing or an incompatible save. */ }
  return { run: newRun(seed()), phase: 'shop' }
}

function preferences() {
  const defaults = { audio: true, music: true, speed: 1, motion: !matchMedia('(prefers-reduced-motion: reduce)').matches }
  try {
    const saved = JSON.parse(readStored('settings') ?? 'null')
    if (saved && [1,2].includes(saved.speed) && typeof saved.audio === 'boolean' && typeof saved.motion === 'boolean') {
      // Keep players who muted the game before the music option silent.
      const music = typeof saved.music === 'boolean' ? saved.music : saved.audio
      return { audio: saved.audio, music, motion: saved.motion, speed: saved.speed } as typeof defaults
    }
  } catch { /* Use the session defaults. */ }
  return defaults
}

function Header({ run, open }: { run: Run; open: (panel: Panel) => void }) {
  return <header className="hud">
    <h1><img src={asset('crest.svg')} alt=""/><span>Rumble <b>Row</b></span></h1>
    <div className="resources">
      <span title="Round"><Icon name="flag"/><span className="round-label">Round</span>{run.round}</span>
      <span title="Trophies"><Icon name="trophy"/>{run.wins}<span className="goal">/ {GOAL}</span></span>
      <span title="Lives remaining"><Icon name="heart"/>{run.lives}</span>
      <span title="Gold remaining"><Icon name="coin"/>{run.gold}</span>
    </div>
    <nav aria-label="Game menu">
      <button className="round-button" title="Unit guide" aria-label="Unit guide" onClick={()=>open('Units')}><Icon name="book"/></button>
      <button className="round-button" title="How to play" aria-label="How to play" onClick={()=>open('How to play')}><Icon name="help"/></button>
      <button className="round-button" title="Settings" aria-label="Settings" onClick={()=>open('Settings')}><Icon name="settings"/></button>
    </nav>
  </header>
}

function Instructions() {
  return <div className="instructions">
    <section><Icon name="trophy"/><div><h3>Win {GOAL} trophies</h3>
      <p>Win a trophy for each victory. A defeat costs one of your {LIVES} lives. Draws cost nothing.</p></div></section>
    <section><Icon name="flag"/><div><h3>Find an opponent</h3>
      <p>Battle adds your squad to this round’s pool and picks another player’s lineup. If no match is available, you’ll face a Demo Squad.</p></div></section>
    <section><Icon name="coin"/><div><h3>Recruit your squad</h3>
      <p>Each round brings 10 gold, and what you don’t spend is lost. Cards and items cost 3 gold and rerolls cost 1. Tap a card to inspect it and choose Recruit, or drag it to an empty slot. With a mouse, click to buy.</p></div></section>
    <section><Icon name="star"/><div><h3>Merge to level up</h3>
      <p>A matching card merges into yours for +1/+1. Two copies earn a second star and three more a third, and each star strengthens the ability. Earning a star adds a card from the next tier to the shop. Drag to arrange your squad or select a unit to move, swap or sell it for its star count.</p></div></section>
    <section><Icon name="up"/><div><h3>A growing shop</h3>
      <p>A new tier of stronger cards and items opens every two rounds, up to {tierLabel(OPENS.length)} in round {OPENS.at(-1)}. The shop gains a second item in round {GROWS.items} and a fourth card in round {GROWS.units}.</p></div></section>
    <section><Icon name="Elixir"/><div><h3>Use items</h3>
      <p>Supplies raise a unit’s attack and health for good. Gear stays on a unit and works in every battle, and new gear replaces the old. Click an item and then a unit, or drag it onto one.</p></div></section>
    <section><Icon name="snow"/><div><h3>Freeze the shop</h3>
      <p>Freeze keeps all unsold cards and items together until the next round. You can still buy them or reroll to fill empty slots. Choose Thaw to unfreeze the whole shop early.</p></div></section>
    <section><Icon name="swords"/><div><h3>Lead from the right</h3>
      <p>Your squad is below the shop. The rightmost card leads and only leads trade blows, so the others help through their abilities. Some abilities work in the shop instead, and what they give is permanent. A card marked with a warning has no ally where its ability needs one. Survivors advance as units fall. Your squad recovers after battle.</p></div></section>
  </div>
}

function App() {
  const [save, setSave] = useState<GameSave>(load)
  const { run, phase, opponent } = save
  const [settings, configure] = useState(preferences)
  const [panel, open] = useState<Panel | null>(null)
  const [matching, setMatching] = useState(false)
  const [paused, setPaused] = useState(false)
  const pending = useRef(false)
  const { audio, music, speed, motion } = settings
  const fighting = phase !== 'shop'
  const battle = useMemo(() => fighting ? battleFor(run, opponent?.squad) : null, [run, fighting, opponent])
  const rival = opponent && opponentName(opponent)
  const blocked = !!panel || phase === 'result' || matching

  useMusic(phase, music, phase === 'battle' && paused)
  useEffect(() => writeStored('run.v1', JSON.stringify(save)), [save])
  useEffect(() => writeStored('settings', JSON.stringify(settings)), [settings])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') open(null) }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])

  async function beginBattle() {
    if (pending.current || !run.squad.some(Boolean)) return
    pending.current = true
    setMatching(true)
    sound(audio, 'start')
    const opponent = await findOpponent(run)
    setPaused(false)
    setSave({ run, phase: 'battle', opponent })
    pending.current = false
    setMatching(false)
  }

  function reset() {
    open(null)
    setSave({ run: newRun(seed(), false), phase: 'shop' })
    sound(audio, 'reroll')
  }

  const finish = useCallback(() => {
    if (battle) {
      setSave(current => ({ ...current, phase: 'result' }))
      sound(audio, battle.outcome)
    }
  }, [battle, audio])

  return <div className={'game' + (!motion ? ' no-motion' : '')}>
    <Symbols/>
    <div className="landscape" aria-hidden="true" />
    <div className="embers" aria-hidden="true">
      {Array.from({ length: 20 }, (_, i) => <i key={i} style={{
        left: ((i % 2 ? 88 : 6) + ((i * 13) % 9)) + '%', animationDelay: (-i * .81) + 's',
        animationDuration: (4.1 + i % 5) + 's',
      }}/>)}
    </div>
    <div className="stage" inert={blocked}>
      <Header run={run} open={open}/>
      {!battle
        ? <Shop run={run} audio={audio} motion={motion} matching={matching} blocked={blocked}
            onMove={(move, notes) => {
              const next = shopMove(run, move, notes)
              setSave({ run: next, phase: 'shop' })
              return next
            }}
            onBattle={beginBattle}/>
        : <Arena battle={battle} round={run.round} speed={speed} audio={audio} motion={motion}
            paused={paused} setPaused={setPaused}
            changeSpeed={() => configure({ ...settings, speed: speed === 1 ? 2 : 1 })}
            opponent={rival} blocked={blocked} onFinish={finish}/>}
    </div>
    {battle && phase === 'result' && <Result battle={battle} run={run} opponent={rival} proceed={() => {
      if (score(run, battle.outcome).finished) reset()
      else {
        sound(audio, 'reroll')
        setSave({ run: nextRound(run, battle.outcome), phase: 'shop' })
      }
    }}/>}
    {panel && <div className="scrim" onClick={()=>open(null)}>
      <section className={`dialog ${panel === 'Units' ? 'guide' : ''}`} role="dialog"
        aria-modal="true" aria-label={panel} onClick={e=>e.stopPropagation()}>
        <button className="round-button close" autoFocus aria-label="Close" onClick={()=>open(null)}><Icon name="close"/></button>
        <h2>{panel === 'Units' ? 'Unit Guide' : panel}</h2>
        {panel === 'Units' && <Guide/>}
        {panel === 'How to play' && <Instructions/>}
        {panel === 'Settings' && <div className="settings">
          <button className="toggle" role="switch" aria-checked={audio}
            onClick={()=>{ configure({ ...settings, audio: !audio }); sound(!audio, 'select') }}>Sound effects<i/></button>
          <button className="toggle" role="switch" aria-checked={music}
            onClick={()=>configure({ ...settings, music: !music })}>Music<i/></button>
          <button className="toggle" role="switch" aria-checked={motion}
            onClick={()=>configure({ ...settings, motion: !motion })}>Animations<i/></button>
          <button className="action" onClick={()=>open('New run')}><Icon name="reroll"/>New Run</button>
        </div>}
        {panel === 'New run' && <>
          <p>Starting a new run will replace your current squad and progress.</p>
          <div className="touch-actions">
            <button className="mini" onClick={()=>open(null)}>Cancel</button>
            <button className="mini primary" onClick={reset}><Icon name="reroll"/>Start new run</button>
          </div>
        </>}
      </section>
    </div>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
