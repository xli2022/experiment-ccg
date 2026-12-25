import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Card, Cost, Details, ItemDetails, ItemTile, Slot } from './Card.tsx'
import { Icon } from './Icons.tsx'
import { items as goods, makeUnit, roster, tierLabel, XP, type ItemId, type Unit } from './units.ts'
import {
  canReroll, canSell, GOLD, GROWS, idle, itemSlots, MAX_LEVEL, mergeIndex, OPENS, PRICE, tierAt, unitSlots,
  type Run, type ShopMove,
} from './game.ts'
import { purchaseSound, sound } from './audio.ts'

type Props = {
  run: Run
  onMove: (move: ShopMove, notes?: string[]) => Run
  onBattle: () => void
  audio: boolean
  motion: boolean
  blocked: boolean
  matching: boolean
}

type Source = 'shop' | 'item' | 'squad'
type Press = {
  pointerId: number
  touch: boolean
  moved: boolean
  from: number
  source: Source
  unit: Unit | null
  item: ItemId | null
  x: number
  y: number
  width: number
}
type Drag = Press & { target: number }

const mergeHint = 'Merge for +1/+1 and progress to the next star'
// Copies a unit still needs to gain a star.
const copiesLeft = (unit: Unit) => unit.level < MAX_LEVEL ? XP[unit.level] - unit.xp : 0
const copies = (n: number) => n === 1 ? '1 more copy' : `${n} more copies`

type HeadingProps = { title: string; positions?: boolean; notice?: string; forecast?: string }
function Heading({ title, positions = false, notice, forecast }: HeadingProps) {
  if (notice) return <div className="heading"><div className="notice" role="status">{notice}</div></div>
  return <div className="heading">
    {positions && <span className="direction back">Back</span>}
    <h2><i/>{title}<i/></h2>
    {positions && <span className="direction front">Front</span>}
    {forecast && <span className="direction forecast">{forecast}</span>}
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
  const [inspect, setInspect] = useState<{ item: boolean; index: number } | null>(null)
  // An item waiting for the player to choose who gets it.
  const [armed, arm] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const [flash, setFlash] = useState<number | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const pointer = useRef<Press | null>(null)
  const ignoreClick = useRef(false)
  const touch = useRef(false)
  const noticeTimer = useRef<number>(0)
  const flashTimer = useRef<number>(0)
  const { squad, shop, items: wares, gold } = run
  const empty = !squad.some(Boolean)
  const stock = [...shop, ...wares].filter(o => o !== null)
  const frozen = stock.length > 0 && stock.every(o => o.frozen)
  const opening = OPENS.find(round => round > run.round)
  const forecast = opening ? `${tierLabel(tierAt(opening))} in round ${opening}` : ''
  const armedItem = armed != null ? wares[armed] : null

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
      root.querySelectorAll<HTMLElement>('.shop-row .offer, .shop-row .ware').forEach((slot, i) => {
        if (slot.classList.contains('frozen')) return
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

  function clearSelection() { select(null); setInspect(null); setNotice(''); arm(null) }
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

  // Announce a new tier on arriving in the round that opens it.
  useEffect(() => {
    if (run.round > 1 && OPENS.includes(run.round) && gold >= GOLD)
      notify(`${tierLabel(tierAt(run.round))} cards and items have joined the shop.`)
  }, [])

  function notify(message: string) {
    setNotice(message)
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2400 + 20 * message.length)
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
    const notes: string[] = []
    const updated = play(destination === undefined ? ['buy', index] : ['buy', index, destination], notes)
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
    const slot = merge >= 0 ? merge : destination ?? squad.indexOf(null)
    const unit = updated.squad[slot]!
    const left = copiesLeft(unit)
    if (merge >= 0 && unit.level === squad[merge]!.level)
      notes.unshift(`${roster[item.id].name} gained +1/+1.` + (left ? ` ${copies(left)} to the next star.` : ''))
    if (notes.length) notify(notes.join(' '))
    const source = board.current?.querySelectorAll('.shop-row .lineup > .slot')[index]
    if (source && motion && !drag && merge < 0) journey.current = { slot, from: source.getBoundingClientRect() }
    highlight(slot)
  }

  // Buy an item for the unit in a squad slot, or for the whole squad.
  function give(index: number, slot?: number) {
    const ware = wares[index]
    clear()
    if (!ware) return
    const { name, squad: shared } = goods[ware.id]
    const notes: string[] = []
    const updated = play(slot === undefined ? ['use', index] : ['use', index, slot], notes)
    if (updated === run) {
      if (gold < PRICE) notify('You need 3 gold to buy an item.')
      else if (slot !== undefined && squad[slot]?.gear === ware.id) notify(`It already carries ${name}.`)
      else notify(`Give ${name} to a unit in your squad.`)
      return
    }
    sound(audio, 'select')
    notify([shared ? `${name} shared with the squad.` : `${roster[squad[slot!]!.id].name} gets ${name}.`, ...notes].join(' '))
    if (slot !== undefined && !shared) highlight(slot)
  }

  // With a mouse, choose an item and then the unit to give it to.
  function pickItem(index: number) {
    const ware = wares[index]
    if (!ware) return
    if (goods[ware.id].squad) return give(index)
    const again = armed === index
    clear()
    if (!again) { arm(index); sound(audio, 'select') }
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
    if (armed !== null) { if (squad[index]) give(armed, index) }
    else if (selected !== null) move(selected, index)
    else if (squad[index]) { select({ index, touch: byTouch }); sound(audio, 'select') }
    else notify('Pick a shop card or drag one here.')
  }

  function sellButton(index: number, unit: Unit) {
    return <button className="mini sell" disabled={!canSell(run, index)} onClick={() => {
      const notes: string[] = []
      play(['sell', index], notes); clear(); sound(audio, 'sell')
      if (notes.length) notify(notes.join(' '))
    }}>Sell for <Cost amount={unit.level}/></button>
  }

  function freezeShop(index?: number, item = false) {
    clear()
    sound(audio, 'freeze')
    const updated = play(index == null ? ['freeze'] : item ? ['hold', index] : ['freeze', index])
    const locked = index == null ? !frozen : (item ? updated.items : updated.shop)[index]?.frozen
    notify(locked ? 'Frozen offers stay until the next round.' : 'Thawed')
  }

  // Touch and pen input can inspect a card without committing to a purchase.
  function beginDrag(e: PointerEvent<HTMLButtonElement>, source: Source, from: number, unit: Unit | null, item: ItemId | null = null) {
    if (e.button !== 0 || !e.isPrimary) return
    const rect = e.currentTarget.getBoundingClientRect()
    pointer.current = { source, from, unit, item, x: e.clientX, y: e.clientY, width: rect.width,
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
    if (start.unit || start.item) setDrag({ ...start, x: e.clientX, y: e.clientY, target: dropSlot(e) })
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
      if (start.source === 'squad') selectSlot(start.from, true)
      else { clear(); setInspect({ item: start.source === 'item', index: start.from }) }
      return
    }
    if (!start.unit && !start.item) return
    const target = dropSlot(e)
    if (target < 0) return
    if (start.source === 'shop') buy(start.from, target)
    else if (start.source === 'item') give(start.from, target)
    else move(start.from, target)
  }

  const touchOffer = inspect && !inspect.item ? shop[inspect.index] : null
  const touchWare = inspect?.item ? wares[inspect.index] : null
  const touchMerge = touchOffer ? mergeIndex(run, touchOffer.id) : -1
  const unavailable = gold < PRICE ? 'You need 3 gold to recruit.'
    : touchMerge < 0 && !squad.includes(null) ? 'Squad full. Merge a match or sell a unit.' : ''
  const touchUnit = selection?.touch ? squad[selection.index] : null
  const pinned = selected != null || inspect != null
  const prompt = armedItem ? `Choose a unit for ${goods[armedItem.id].name}.` : notice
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
    <section className="shop-row" aria-label="Shop">
      <Heading title="Shop" forecast={forecast}/>
      <div className="lineup">
        {Array.from({ length: unitSlots(Infinity) }, (_, i) => {
          if (i >= shop.length) return <div className="slot" key={i} aria-label={`Opens in round ${GROWS.units}`}><Slot opens={GROWS.units}/></div>
          const o = shop[i]
          if (!o) return <div className="slot" key={i}><Slot shop/></div>
          const unit = makeUnit(o.id)
          const name = roster[o.id].name
          const merge = mergeIndex(run, o.id)
          const maxed = squad[merge]?.level === MAX_LEVEL
          const dragging = drag?.source === 'shop' && drag.from === i
          return <div key={`${i}-${o.id}`}
            className={`slot offer ${o.frozen ? 'frozen' : ''} ${dragging ? 'source' : ''} ${merge >= 0 ? 'match' : ''}`}
            onContextMenu={e => {
              e.preventDefault()
              if (!touch.current && e.button === 2) freezeShop(i)
            }}>
            <button className="card-button"
              aria-label={`${merge >= 0 ? 'Upgrade' : 'Recruit'} ${name} for ${PRICE} gold, ${unit.attack} attack, ${unit.health} health`}
              onPointerDown={e => beginDrag(e, 'shop', i, unit)}
              onClick={() => buy(i)}>
              <Card unit={unit}/>
              <span className={`price ${gold < PRICE ? 'poor' : ''}`}><Cost/></span>
              {merge >= 0 && <span className="upgrade"><Icon name="up"/> Merge</span>}
            </button>
            <button className="lock" aria-label={(o.frozen ? 'Thaw ' : 'Freeze ') + name}
              onClick={() => freezeShop(i)}><Icon name="snow"/></button>
            <div className="tip">
              <Details unit={unit}/>
              <small>{maxed ? 'Merge for +1/+1' : merge >= 0 ? mergeHint : 'Click or drag to recruit'}</small>
            </div>
          </div>
        })}
        <div className="slot supplies" role="group" aria-label="Items"><div className="stack">
          {Array.from({ length: itemSlots(Infinity) }, (_, i) => {
            if (i >= wares.length) return <div className="ware empty" key={i} aria-label={`Opens in round ${GROWS.items}`}>
              <Icon name="lock"/>Round {GROWS.items}
            </div>
            const ware = wares[i]
            if (!ware) return <div className="ware empty" key={i}>Sold</div>
            const { name, text, squad: shared } = goods[ware.id]
            const dragging = drag?.source === 'item' && drag.from === i
            return <div key={`${i}-${ware.id}`}
              className={`ware ${ware.frozen ? 'frozen' : ''} ${dragging ? 'source' : ''} ${armed === i ? 'armed' : ''}`}
              onContextMenu={e => {
                e.preventDefault()
                if (!touch.current && e.button === 2) freezeShop(i, true)
              }}>
              <button className="card-button" aria-pressed={armed === i}
                aria-label={`Buy ${name} for ${PRICE} gold. ${text}`}
                onPointerDown={e => beginDrag(e, 'item', i, null, ware.id)}
                onClick={() => pickItem(i)}>
                <ItemTile id={ware.id}/>
                <span className={`tag-price ${gold < PRICE ? 'poor' : ''}`}><Cost/></span>
              </button>
              <button className="lock" aria-label={(ware.frozen ? 'Thaw ' : 'Freeze ') + name}
                onClick={() => freezeShop(i, true)}><Icon name="snow"/></button>
              <div className="tip">
                <ItemDetails id={ware.id}/>
                <small>{shared ? 'Click to use' : 'Click, then choose a unit, or drag it onto one'}</small>
              </div>
            </div>
          })}
        </div></div>
      </div>
    </section>

    <section className="squad-row" aria-label="Your squad">
      <Heading title="Your Squad" positions notice={prompt}/>
      <div className="lineup">
        {/* Combat and saves store the lead first. It faces right from the left half of the field. */}
        {squad.toReversed().map((unit, column) => {
          const i = squad.length - 1 - column
          const active = selected === i
          const movable = unit && armedItem ? true : selected != null && !active
          const dragging = drag?.source === 'squad' && drag.from === i
          const over = drag?.target === i
          const stalled = idle(squad, i)
          const caution = stalled && <small className="caution">{stalled}, so its ability does nothing here.</small>
          const left = unit ? copiesLeft(unit) : 0
          const action = armedItem ? `Give ${goods[armedItem.id].name}` : movable ? 'Swap units' : 'Select unit'
          return <div key={i} data-slot={i}
            className={`slot ${active ? 'selected' : ''} ${movable ? 'movable' : ''} ${over ? 'over' : ''} ${dragging ? 'source' : ''} ${flash === i ? 'flash' : ''}`}>
            <button className="card-button" aria-label={unit
              ? `${roster[unit.id].name}, level ${unit.level}, ${unit.attack} attack, ${unit.health} health. ${unit.gear ? `Carries ${goods[unit.gear].name}. ` : ''}${stalled ? stalled + '. ' : ''}${action}`
              : `${movable ? 'Move unit to' : 'Empty'} slot ${column + 1}`}
              onClick={() => selectSlot(i)}
              onPointerDown={e => beginDrag(e, 'squad', i, unit)}>
              {unit ? <Card unit={unit}/> : <Slot/>}
              {stalled && <span className="idle">{stalled}</span>}
            </button>
            {unit && !(active && touchUnit) && <div className="tip">
              <Details unit={unit}/>
              {caution}
              {left > 0 && <small>{copies(left)} to the next star</small>}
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
            {idle(squad, selected) && <small className="caution">{idle(squad, selected)}, so its ability does nothing here.</small>}
            {copiesLeft(touchUnit) > 0 && <small>{copies(copiesLeft(touchUnit))} to the next star</small>}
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

    {drag && <div className={'drag-copy' + (drag.touch ? ' lifted' : '') + (drag.item ? ' drag-item' : '')}
      style={{ left: drag.x, top: drag.y, width: drag.width }}>
      {drag.item ? <ItemTile id={drag.item}/> : <Card unit={drag.unit!}/>}
    </div>}
    {touchOffer && inspect && <dialog className="scrim" ref={preview} aria-label="Recruit unit"
      onClick={clear} onCancel={clear}>
      <div className="dialog mobile-unit" onClick={e=>e.stopPropagation()}>
        <button className="round-button close" onClick={clear} aria-label="Close"><Icon name="close"/></button>
        <div className="preview-card"><Card unit={makeUnit(touchOffer.id)}/></div>
        <div className="unit-info">
          <Details unit={makeUnit(touchOffer.id)}/>
          {unavailable ? <small>{unavailable}</small> : touchMerge >= 0 && <small>
            {squad[touchMerge]?.level === MAX_LEVEL ? 'Merge for +1/+1' : mergeHint}
          </small>}
        </div>
        <div className="touch-actions">
          <button className="mini" onClick={()=>freezeShop(inspect.index)}>{touchOffer.frozen ? 'Thaw' : 'Freeze'}</button>
          <button className="mini primary" disabled={!!unavailable} onClick={()=>buy(inspect.index)}>{touchMerge >= 0 ? 'Merge' : 'Recruit'} <Cost/></button>
        </div>
      </div>
    </dialog>}
    {touchWare && inspect && <dialog className="scrim" ref={preview} aria-label="Buy item"
      onClick={clear} onCancel={clear}>
      <div className="dialog mobile-unit mobile-item" onClick={e=>e.stopPropagation()}>
        <button className="round-button close" onClick={clear} aria-label="Close"><Icon name="close"/></button>
        <div className="preview-item"><ItemTile id={touchWare.id}/></div>
        <div className="unit-info">
          <ItemDetails id={touchWare.id}/>
          <small>{gold < PRICE ? 'You need 3 gold to buy an item.'
            : goods[touchWare.id].squad ? 'It is shared with your whole squad.' : 'Choose it, then tap the unit to give it to.'}</small>
        </div>
        <div className="touch-actions">
          <button className="mini" onClick={()=>freezeShop(inspect.index, true)}>{touchWare.frozen ? 'Thaw' : 'Freeze'}</button>
          <button className="mini primary" disabled={gold < PRICE || empty} onClick={() => {
            const index = inspect.index
            if (goods[touchWare.id].squad) give(index)
            else { clear(); arm(index) }
          }}>{goods[touchWare.id].squad ? 'Use' : 'Choose'} <Cost/></button>
        </div>
      </div>
    </dialog>}
  </main>
}
