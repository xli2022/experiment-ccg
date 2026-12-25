import { useEffect, useMemo, useRef, useState } from 'react'
import { asset } from './assets.ts'
import { Icon, Stars } from './Icons.tsx'
import { items, roster, skillText } from './units.ts'
import type { Battle, Outcome } from './battle.ts'
import { rivalName, score, GOAL, type Run } from './game.ts'
import { participants, playback } from './scene/playback.ts'

type Props = {
  battle: Battle
  round: number
  onFinish: () => void
  audio: boolean
  motion: boolean
  paused: boolean
  setPaused: (paused: boolean) => void
  speed: number
  changeSpeed: () => void
  blocked: boolean
  opponent?: string
}

function Team({ name, count }: { name: string; count: number }) {
  return <div className="army">
    <span aria-label={`${count} remaining`} className="remaining">
      {Array.from({ length: 5 }, (_, i) => <i key={i} className={i < count ? 'alive' : ''}/>)}
    </span>
    <span>{name}</span>
  </div>
}

export function Arena({ battle, round, onFinish, audio, motion, paused, setPaused, speed, changeSpeed, blocked, opponent }: Props) {
  const [beat, setBeat] = useState({ step: -1, hit: false })
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const options = useRef({ audio, motion, speed, stopped: false, onFinish })
  options.current = { audio, motion, speed, stopped: blocked || paused, onFinish }
  const fighters = useMemo(() => Array.from(participants(battle).values()), [battle])
  const { step, hit } = beat
  const frame = battle.frames[Math.max(0, step)]
  const previous = battle.frames[step - 1]
  const current = hit || !previous ? frame : previous
  const alive = (side: number) => current.lines[side].filter(u => u.health > 0).length

  useEffect(() => {
    try {
      return playback(canvas.current!, battle, () => options.current,
        (step, hit) => setBeat({ step, hit }), () => setFailed(true))
    } catch (error) {
      console.error(error)
      setFailed(true)
    }
  }, [battle, attempt])

  return <main className="arena" aria-label="Battlefield">
    <canvas className="world" ref={canvas} key={attempt} aria-label="3D combat"/>
    <div className="field-shade"/>
    <div className="matchup">
      <Team name="Your Squad" count={alive(0)}/>
      <Icon name="swords"/>
      <Team name={opponent ?? rivalName(round)} count={alive(1)}/>
    </div>
    {fighters.map(({unit, side}) => {
      const old = previous?.lines[side].find(f => f.key === unit.key)
      const next = frame.lines[side].find(f => f.key === unit.key)
      const u = (hit ? next : old) ?? unit
      // Prepare the number during the wind-up. Playback reveals it on the impact frame.
      const health = old && next ? next.health - old.health : 0
      const power = old && next ? next.attack - old.attack : 0
      const change = health || power
      const name = roster[u.id].name + (u.echo ? ' copy' : '')
      const maximum = Math.max(unit.health, u.health, ...battle.frames.slice(0, step).map(f =>
        f.lines[side].find(v => v.key === u.key)?.health ?? 0))
      const ability = u.echo ? 'A copy with no ability.' : skillText(u)
      const gear = u.gear && items[u.gear]
      return <div key={unit.key} data-key={unit.key} className={`marker side-${side}`} role="group"
        aria-label={`${side ? 'Enemy' : 'Allied'} ${name}, ${u.attack} attack, ${Math.max(0, u.health)} health. ${ability}${gear ? ` Carries ${gear.name}.` : ''}`}>
        <div className="tip">
          <div className="family">{side ? 'Enemy' : 'Your'} {roster[u.id].family} <span>·</span> Level {u.level}</div>
          <h3>{name}</h3>
          <p>{ability}</p>
          {gear && <p className="carried"><Icon name={u.gear!}/><span><b>{gear.name}.</b> {gear.text}</span></p>}
        </div>
        <div className="tag">
          <Stars level={u.level}/>
          <div className="vitals">
            <span><Icon name="sword"/>{u.attack}</span><span><Icon name="heart"/>{Math.max(0, u.health)}</span>
            <div className="life" style={{ backgroundSize: `${100 / Math.min(maximum, 12)}% 100%` }}><i style={{ width: Math.max(0, 100 * u.health / maximum) + '%' }}/></div>
          </div>
        </div>
        <div className={`change ${change > 0 ? 'gain' : ''}`} aria-hidden="true">
          {!!change && <>{change > 0 ? '+' : '−'}{Math.abs(change)}{!health && <Icon name="sword"/>}</>}
        </div>
      </div>
    })}
    {failed ? <div className="field-error">
      <p>Couldn’t load the 3D field. Check WebGL 2 support and the game files, or skip to the result.</p>
      <button className="mini" onClick={() => { setFailed(false); setPaused(false); setBeat({step:-1,hit:false}); retry(attempt + 1) }}>Retry</button>
    </div> : step < 0 && <div className="preparing" role="status">Preparing the battlefield…</div>}
    <div className="playbyplay" aria-live="polite">
      <strong>{frame.notes[0]}</strong>
      {frame.notes.length > 1 && <small>{frame.notes.slice(1).join('  ·  ')}</small>}
    </div>
    <div className="controls">
      <button className="action" disabled={failed} onClick={() => setPaused(!paused)}><Icon name={paused ? 'play' : 'pause'}/>{paused ? 'Resume' : 'Pause'}</button>
      <button className="action speed" disabled={failed} aria-label={`Battle speed ${speed}x`} onClick={changeSpeed}>{speed}×</button>
      <button className="action" onClick={onFinish}>Skip<Icon name="skip"/></button>
    </div>
  </main>
}

const titles = { win: 'Victory', loss: 'Defeat', draw: 'Draw' }
type ResultProps = {
  run: Run
  battle: Battle
  proceed: () => void
  opponent?: string
}

export function Result({ run, battle, proceed, opponent }: ResultProps) {
  const [history, setHistory] = useState(false)
  const { outcome, frames } = battle
  const { lives, wins, finished } = score(run, outcome)
  const title = !finished ? titles[outcome] : lives ? 'Champion' : 'Run Over'
  const summary: Record<Outcome, string> = {
    win: finished ? 'Ten trophies won. The crown is yours!' : 'Your squad earned a trophy.',
    loss: finished ? 'Your squad lost its last life.' : 'Your squad lost one life.',
    draw: 'No trophy awarded. No life lost.',
  }
  const other = opponent ?? rivalName(run.round)
  return <div className="scrim result">
    <section className={'dialog outcome ' + outcome} role="dialog" aria-modal="true" aria-label={title}>
      <div className="result-body">
        <div className="result-summary" aria-hidden={history}>
          <div className="award" aria-hidden="true">
            <img src={asset('art/prize.svg')} alt=""/>
            <Icon name={outcome === 'win' ? 'trophy' : outcome === 'loss' ? 'heart' : 'swords'}/>
          </div>
          <div className="family">Round {run.round} · {other}</div>
          <h2>{title}</h2>
          <p>{summary[outcome]}</p>
          <div className="tally">
            <span title="Trophies"><Icon name="trophy"/>{wins}<span className="goal">/ {GOAL}</span></span>
            <span title="Lives remaining"><Icon name="heart"/>{lives}</span>
          </div>
        </div>
        <div id="battle-log" hidden={!history}>
          <div className="family">Round {run.round} · {title}</div>
          <h2>Battle log</h2>
          <ol className="history" tabIndex={0} aria-label="Battle events">
            {history && frames.slice(1,-1).map((frame, i) => <li key={i}>{frame.notes.join(' · ')}</li>)}
          </ol>
        </div>
      </div>
      <div className="result-actions">
        <button className="action primary advance" autoFocus onClick={proceed}>
          <Icon name={finished ? 'reroll' : 'flag'}/>{finished ? 'New Run' : 'Next Round'}
        </button>
        <button className="text-button" aria-controls="battle-log" aria-expanded={history} onClick={()=>setHistory(!history)}>
          <Icon name="book"/>{history ? 'Hide battle log' : 'View battle log'}
        </button>
      </div>
    </section>
  </div>
}
