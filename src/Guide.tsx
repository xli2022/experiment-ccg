import { useEffect, useRef, useState } from 'react'
import { Card, Details, ItemDetails, ItemTile, Portrait } from './Card.tsx'
import { Icon } from './Icons.tsx'
import { cards, ids, itemIds, makeUnit, roster, skillSteps, type UnitId } from './units.ts'

const families = ['All', ...new Set(ids.map(id => roster[id].family)), 'Items']
// In the order the shop opens them.
const byTier = ids.toSorted((a, b) => cards[a].tier - cards[b].tier)

export function Guide() {
  const [family, select] = useState('All')
  const [art, showArt] = useState<number | null>(null)
  const units = byTier.filter(id => family === 'All' || roster[id].family === family)
  return <>
    <div className="filters" role="group" aria-label="Filter by faction or show items">{families.map(f =>
      <button key={f} className="mini" aria-pressed={family === f} onClick={()=>select(f)}>{f}</button>)}
    </div>
    <div className="library" key={family}>
      {family === 'Items' && itemIds.map(id => <article key={id}>
        <div className="preview-item"><ItemTile id={id}/></div>
        <div><ItemDetails id={id}/></div>
      </article>)}
      {units.map((id, i) => {
        const unit = makeUnit(id)
        return <article key={id}>
          <button className="preview-card" aria-label={`View ${roster[id].name} art`} aria-haspopup="dialog"
            onClick={() => showArt(i)}>
            <Card unit={unit}/>
            <Icon name="zoom"/>
          </button>
          <div>
            <Details unit={unit}/>
            <p className="scaling" aria-label={`${skillSteps(id)[0]} at two stars, ${skillSteps(id)[1]} at three stars`}>
              {skillSteps(id).map((n, i) => <span key={i}>
                {Array.from({ length: i + 2 }, (_, star) => <Icon key={star} name="star"/>)}{n}
              </span>)}
            </p>
          </div>
        </article>
      })}
    </div>
    {art !== null && <Gallery units={units} start={art} onClose={() => showArt(null)}/>}
  </>
}

function Gallery({ units, start, onClose }: { units: UnitId[]; start: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const painting = useRef<HTMLElement>(null)
  const swipe = useRef(0)
  const [index, setIndex] = useState(start)
  const id = units[index]
  const { name, family } = roster[id]
  const step = (delta: number) => setIndex(i => (i + delta + units.length) % units.length)
  useEffect(() => {
    dialog.current?.showModal()
    // Prevent a swipe from starting browser momentum scrolling, which can
    // swallow the next tap. Leave two-finger zoom to the browser.
    const figure = painting.current!
    const move = (e: TouchEvent) => {
      if (e.cancelable && e.touches.length === 1) e.preventDefault()
    }
    figure.addEventListener('touchmove', move, { passive: false })
    return () => figure.removeEventListener('touchmove', move)
  }, [])

  return <dialog className="gallery" ref={dialog} aria-label="Card art" onClose={onClose}
    onClick={event => { if (event.target === event.currentTarget) dialog.current?.close() }}
    onKeyDown={event => {
      // Let the native dialog handle Escape without also dismissing the guide.
      if (event.key === 'Escape') event.stopPropagation()
      if (event.key === 'ArrowLeft') step(-1)
      if (event.key === 'ArrowRight') step(1)
    }}>
    <button className="round-button dismiss" aria-label="Close art" onClick={() => dialog.current?.close()}>
      <Icon name="close"/>
    </button>
    <button className="round-button previous" aria-label="Previous portrait" onClick={() => step(-1)}>
      <Icon name="up"/>
    </button>
    <figure ref={painting} onPointerDown={event => {
      if (!event.isPrimary) return
      swipe.current = event.clientX
      event.currentTarget.setPointerCapture(event.pointerId)
    }} onPointerUp={event => {
      if (!event.isPrimary || !event.currentTarget.hasPointerCapture(event.pointerId)) return
      const dx = event.clientX - swipe.current
      if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1)
    }}>
      <Portrait id={id}/>
      <figcaption aria-live="polite" aria-atomic="true">
        <span>{family}</span>
        <strong>{name}</strong>
        <span>{index + 1} / {units.length}</span>
      </figcaption>
    </figure>
    <button className="round-button next" aria-label="Next portrait" onClick={() => step(1)}>
      <Icon name="up"/>
    </button>
  </dialog>
}
