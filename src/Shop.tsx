import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Card, Cost, Details, Slot } from './Card.tsx'
import { Icon } from './Icons.tsx'
import { makeUnit, roster, type Unit } from './units.ts'
import { canReroll, canSell, MAX_LEVEL, mergeIndex, PRICE, type Run, type ShopMove } from './game.ts'
import { purchaseSound, sound } from './audio.ts'

type Props = {
  run: Run
  onMove: (move: ShopMove) => Run
  onBattle: () => void
  audio: boolean
  motion: boolean
  blocked: boolean
  matching: boolean
}

type Press = {
  pointerId: number
  touch: boolean
  moved: boolean
  from: number
  shop: boolean
  unit: Unit | null
  x: number
  y: number
  width: number
}
type Drag = Press & { unit: Unit; target: number }

function Heading({ title, positions = false, notice }: { title: string; positions?: boolean; notice?: string }) {
  if (notice) return <div className="heading"><div className="notice" role="status">{notice}</div></div>
  return <div className="heading">
    {positions && <span className="direction back">Back</span>}
    <h2><i/>{title}<i/></h2>
    {positions && <span className="direction front">Front</span>}
  </div>
}

export function Shop({ run, onMove: play, onBattle, audio, motion, blocked, matching }: Props) {
  const board = useRef<HTMLElement>(null)
  const preview = useRef<HTMLDialogElement>(null)
  const readyVoice = useRef<HTMLAudioElement | null>(null)
  const journey = useRef<{ slot: number; from: DOMRect } | null>(null)
  const previous = useRef(run)
  const [selection, select] = useState<{ index: number; touch: boolean } | null>(null)
  const selected = selection?.index ?? null
  const [inspect, setInspect] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const [flash, setFlash] = useState<number | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const pointer = useRef<Press | null>(null)
  const ignoreClick = useRef(false)
  const touch = useRef(false)
  const noticeTimer = useRef<number>(0)
  const flashTimer = useRef<number>(0)
  const { squad, shop, gold } = run
  const empty = !squad.some(Boolean)
  const stock = shop.filter(o => o !== null)
  const frozen = stock.length > 0 && stock.every(o => o.frozen)

  useLayoutEffect(() => {
    const root = board.current!
    const before = previous.current
    previous.current = run
    const flight = journey.current
    journey.current = null
    if (!motion) return
    if (flight) {
      const card = root.querySelector<HTMLElement>(`[data-slot="${flight.slot}"] .card-button`)
      if (!card) return
      const end = card.getBoundingClientRect()
      const from = flight.from
      const x = from.left - end.left + (from.width - end.width) * .5
      const y = from.top - end.top + (from.height - end.height) * .5
      card.animate([
        { transform: `translate(${x}px,${y}px) scale(${from.width / end.width})` },
        { transform: `translate(${x * .43}px,${y * .27}px) scale(1.09) rotate(${-Math.sign(x) * 6}deg)`, offset: .52 },
        { transform: 'translate(0,0) scale(1)' },
      ], { duration: 365, easing: 'cubic-bezier(.2,.62,.33,1)' })
    }
    if (run.rolls !== before.rolls) {
      root.querySelectorAll<HTMLElement>('.shop-row .slot').forEach((slot, i) => {
        if (before.shop[i]?.frozen) return
        slot.querySelector('.card-button')?.animate([
          { transform: 'perspective(600px) rotateY(-80deg) translateY(10%)', opacity: 0 },
          { transform: 'none', opacity: 1 },
        ], { duration: 285, delay: 37 * i, fill: 'backwards', easing: 'ease-out' })
      })
    }
  }, [run, motion])

  useLayoutEffect(() => {
    const dialog = preview.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [inspect])

  function clearSelection() { select(null); setInspect(null); setNotice('') }
  function clear() {
    clearSelection()
    if (pointer.current) {
      // Pointer capture may still deliver a click when the hand lifts.
      pointer.current = null
      ignoreClick.current = true
      setDrag(null)
    }
  }

  // Stop the current line on mute, when matching starts, or on leaving the shop.
  useEffect(() => () => readyVoice.current?.pause(), [audio, matching])
  useEffect(() => {
    if (blocked) clear()
  }, [blocked])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') clear() }
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('keydown', escape)
      window.clearTimeout(noticeTimer.current)
      window.clearTimeout(flashTimer.current)
    }
  }, [])

  function notify(message: string) {
    setNotice(message)
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2400)
  }

  function highlight(index: number) {
    setFlash(index)
    window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setFlash(null), 590)
  }

  function buy(index: number, destination?: number) {
    clear()
    const item = shop[index]
    if (!item) return
    const merge = mergeIndex(run, item.id)
    const updated = play(destination === undefined ? ['buy', index] : ['buy', index, destination])
    if (updated === run) {
      if (gold < PRICE) notify('You need 3 gold to recruit.')
      else if (!squad.includes(null)) notify('Squad full. Merge a match or sell a unit.')
      else notify('Drag to an empty slot to recruit.')
      return
    }
    if (audio) {
      readyVoice.current?.pause()
      readyVoice.current = purchaseSound(item.id, merge >= 0)
    }
    if (merge >= 0) notify(roster[item.id].name + (squad[merge]?.level === MAX_LEVEL
      ? ' gained +1/+1' : ' leveled up!  +2/+2'))
    const slot = merge >= 0 ? merge : destination ?? squad.indexOf(null)
    const source = board.current?.querySelectorAll('.shop-row .slot')[index]
    if (source && motion && !drag && merge < 0) journey.current = { slot, from: source.getBoundingClientRect() }
    highlight(slot)
  }

  function move(from: number, to: number) {
    clear()
    if (from === to) return
    play(['swap', from, to])
    sound(audio, 'move')
    highlight(to)
  }

  function selectSlot(index: number, byTouch = false) {
    setInspect(null)
    if (selected !== null) move(selected, index)
    else if (squad[index]) { select({ index, touch: byTouch }); sound(audio, 'select') }
    else notify('Pick a shop card or drag one here.')
  }

  function sellButton(index: number, unit: Unit) {
    return <button className="mini sell" disabled={!canSell(run, index)} onClick={() => {
      play(['sell', index]); clear(); sound(audio, 'sell')
    }}>Sell for <Cost amount={unit.level}/></button>
  }

  function freezeShop(index?: number) {
    clear()
    sound(audio, 'freeze')
    const updated = play(index == null ? ['freeze'] : ['freeze', index])
    const locked = index == null ? !frozen : updated.shop[index]?.frozen
    notify(locked ? 'Frozen cards stay until the next round.' : 'Thawed')
  }

  // Touch and pen input can inspect a card without committing to a purchase.
  function beginDrag(e: PointerEvent<HTMLButtonElement>, shop: boolean, from: number, unit: Unit | null) {
    if (e.button !== 0 || !e.isPrimary) return
    const rect = e.currentTarget.getBoundingClientRect()
    pointer.current = { shop, from, unit, x: e.clientX, y: e.clientY, width: rect.width,
      pointerId: e.pointerId, moved: false, touch: touch.current }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function dropSlot(e: PointerEvent) {
    const slot = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-slot]')
    if (slot) return Number(slot.dataset.slot)
    // A fingertip in a narrow gap between two squad cards lands on the nearer one.
    if (touch.current) {
      const row = board.current?.querySelector('.squad-row .lineup')?.getBoundingClientRect()
      if (row && e.clientY >= row.top && e.clientY <= row.bottom && e.clientX >= row.left && e.clientX < row.right)
        return squad.length - 1 - Math.floor((e.clientX - row.left) * squad.length / row.width)
    }
    return -1
  }

  function onMove(e: PointerEvent) {
    const start = pointer.current
    if (motion && !start && e.pointerType === 'mouse') {
      const card = (e.target as Element).closest<HTMLElement>('.card-button')
      if (!card) return
      const rect = card.getBoundingClientRect()
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      const style = card.style
      style.setProperty('--rx', (0.5 - y) * 10 + 'deg')
      style.setProperty('--ry', (x - 0.5) * 13 + 'deg')
      style.setProperty('--px', (x - 0.5) * 2 + '%')
      style.setProperty('--py', (y - 0.5) * 2 + '%')
      style.setProperty('--sx', x * 100 + '%')
      style.setProperty('--sy', y * 100 + '%')
    }
    if (!start || e.pointerId !== start.pointerId) return
    if (!start.moved) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < (start.touch ? 12 : 8)) return
      start.moved = true
      clearSelection()
    }
    if (start.unit) setDrag({ ...start, unit: start.unit, x: e.clientX, y: e.clientY, target: dropSlot(e) })
  }

  function endDrag(e: PointerEvent) {
    const start = pointer.current
    if (!start || start.pointerId !== e.pointerId) return
    pointer.current = null
    if (!start.touch && !start.moved) return
    setDrag(null)
    ignoreClick.current = true
    if (e.type !== 'pointerup') return
    // Mobile browsers can suppress the next synthetic click after a swipe.
    // Finish touch taps on release and consume any follow-up click once.
    if (!start.moved) {
      if (start.shop) { clear(); setInspect(start.from) }
      else selectSlot(start.from, true)
      return
    }
    if (!start.unit) return
    const target = dropSlot(e)
    if (target < 0) return
    if (start.shop) buy(start.from, target)
    else move(start.from, target)
  }

  const touchOffer = inspect != null ? shop[inspect] : null
  const touchMerge = touchOffer ? mergeIndex(run, touchOffer.id) : -1
  const unavailable = gold < PRICE ? 'You need 3 gold to recruit.'
    : touchMerge < 0 && !squad.includes(null) ? 'Squad full. Merge a match or sell a unit.' : ''
  const touchUnit = selection?.touch ? squad[selection.index] : null
  const pinned = selected != null || inspect != null
  return <main
    ref={board}
    className={`board shop-board ${drag ? 'dragging' : ''} ${pinned ? 'pinned' : ''}`}
    onPointerDownCapture={e => {
      if (!e.isPrimary) return
      ignoreClick.current = false
      touch.current = e.pointerType === 'touch' || e.pointerType === 'pen'
    }}
    onClickCapture={e => {
      if (ignoreClick.current && e.detail) { e.preventDefault(); e.stopPropagation() }
      ignoreClick.current = false
    }}
    onPointerMove={onMove} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
    onClick={e => { if (!(e.target as HTMLElement).closest('button, .tip')) clear() }}
  >
    <section className="shop-row" aria-label="Unit shop">
      <Heading title="Shop"/>
      <div className="lineup">
        {shop.map((o, i) => {
          if (!o) return <div className="slot" key={i}><Slot shop/></div>
          const unit = makeUnit(o.id)
          const name = roster[o.id].name
          const merge = mergeIndex(run, o.id)
          const maxed = squad[merge]?.level === MAX_LEVEL
          const dragging = drag?.shop && drag.from === i
          return <div key={`${i}-${o.id}`}
            className={`slot offer ${o.frozen ? 'frozen' : ''} ${dragging ? 'source' : ''} ${merge >= 0 ? 'match' : ''}`}
            onContextMenu={e => {
              e.preventDefault()
              if (!touch.current && e.button === 2) freezeShop(i)
            }}>
            <button className="card-button"
              aria-label={`${merge >= 0 ? 'Upgrade' : 'Recruit'} ${name} for ${PRICE} gold, ${unit.attack} attack, ${unit.health} health`}
              onPointerDown={e => beginDrag(e, true, i, unit)}
              onClick={() => buy(i)}>
              <Card unit={unit}/>
              <span className={`price ${gold < PRICE ? 'poor' : ''}`}><Cost/></span>
              {merge >= 0 && <span className="upgrade"><Icon name="up"/> Merge</span>}
            </button>
            <button className="lock" aria-label={(o.frozen ? 'Thaw ' : 'Freeze ') + name}
              onClick={() => freezeShop(i)}><Icon name="snow"/></button>
            <div className="tip">
              <Details unit={unit}/>
              <small>{maxed ? 'Merge for +1/+1' : merge >= 0 ? 'Merge for +2/+2 and another star' : 'Click or drag to recruit'}</small>
            </div>
          </div>
        })}
      </div>
    </section>

    <section className="squad-row" aria-label="Your squad">
      <Heading title="Your Squad" positions notice={notice}/>
      <div className="lineup">
        {/* Combat and saves store the lead first. It faces right from the left half of the field. */}
        {squad.toReversed().map((unit, column) => {
          const i = squad.length - 1 - column
          const active = selected === i
          const movable = selected != null && !active
          const dragging = drag && !drag.shop && drag.from === i
          const over = drag?.target === i
          return <div key={i} data-slot={i}
            className={`slot ${active ? 'selected' : ''} ${movable ? 'movable' : ''} ${over ? 'over' : ''} ${dragging ? 'source' : ''} ${flash === i ? 'flash' : ''}`}>
            <button className="card-button" aria-label={unit
              ? `${roster[unit.id].name}, level ${unit.level}, ${unit.attack} attack, ${unit.health} health. ${movable ? 'Swap units' : 'Select unit'}`
              : `${movable ? 'Move unit to' : 'Empty'} slot ${column + 1}`}
              onClick={() => selectSlot(i)}
              onPointerDown={e => beginDrag(e, false, i, unit)}>
              {unit ? <Card unit={unit}/> : <Slot/>}
            </button>
            {unit && !(active && touchUnit) && <div className="tip">
              <Details unit={unit}/>
              {active ? <>
                <small>{canSell(run, i) ? 'Choose a slot to move or swap.' : 'You need enough gold to replace your last unit.'}</small>
                {sellButton(i, unit)}
              </> : <small>Select to move or sell</small>}
            </div>}
          </div>
        })}
        {touchUnit && selected != null && <div className="tip squad-inspector" role="group" aria-label="Selected unit">
          <button className="round-button close" onClick={clear} aria-label="Close"><Icon name="close"/></button>
          <div className="preview-card"><Card unit={touchUnit}/></div>
          <div className="unit-info">
            <Details unit={touchUnit}/>
            <small>Tap another slot to move or swap.</small>
            {!canSell(run, selected) && <small>Keep enough gold to replace your last unit.</small>}
          </div>
          {sellButton(selected, touchUnit)}
        </div>}
      </div>
    </section>

    <div className="controls">
      <button className="action reroll" disabled={matching || !canReroll(run)} onClick={() => {
        clear(); play(['roll']); sound(audio, 'reroll')
      }} aria-label="Reroll for 1 gold"><Icon name="reroll"/>Reroll <Cost amount={1}/></button>
      <button className={'action freeze' + (frozen ? ' iced' : '')} disabled={matching || !stock.length}
        aria-pressed={frozen} onClick={() => freezeShop()}>
        <Icon name="snow"/>{frozen ? 'Thaw' : 'Freeze'}
      </button>
      <button className="action primary battle" disabled={matching || empty}
        title={empty ? 'Recruit a unit to battle' : undefined}
        onClick={onBattle}><Icon name="swords"/>{matching ? 'Matching…' : 'Battle'}</button>
    </div>

    {drag && <div className={'drag-copy' + (drag.touch ? ' lifted' : '')} style={{ left: drag.x, top: drag.y, width: drag.width }}>
      <Card unit={drag.unit}/>
    </div>}
    {touchOffer && inspect != null && <dialog className="scrim" ref={preview} aria-label="Recruit unit"
      onClick={clear} onCancel={clear}>
      <div className="dialog mobile-unit" onClick={e=>e.stopPropagation()}>
        <button className="round-button close" onClick={clear} aria-label="Close"><Icon name="close"/></button>
        <div className="preview-card"><Card unit={makeUnit(touchOffer.id)}/></div>
        <div className="unit-info">
          <Details unit={makeUnit(touchOffer.id)}/>
          {unavailable ? <small>{unavailable}</small> : touchMerge >= 0 && <small>
            {squad[touchMerge]?.level === MAX_LEVEL ? 'Merge for +1/+1' : 'Merge for +2/+2 and another star'}
          </small>}
        </div>
        <div className="touch-actions">
          <button className="mini" onClick={()=>freezeShop(inspect)}>{touchOffer.frozen ? 'Thaw' : 'Freeze'}</button>
          <button className="mini primary" disabled={!!unavailable} onClick={()=>buy(inspect)}>{touchMerge >= 0 ? 'Merge' : 'Recruit'} <Cost/></button>
        </div>
      </div>
    </dialog>}
  </main>
}
