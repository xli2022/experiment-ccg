import { useEffect, useRef, useState } from 'react'
import { Card, Details, Portrait } from './Card.tsx'
import { Icon } from './Icons.tsx'
import { ids, makeUnit, roster, type UnitId } from './units.ts'

const families = ['All', ...new Set(ids.map(id => roster[id].family))]

export function Guide() {
  const [family, select] = useState('All')
  const [art, showArt] = useState<number | null>(null)
  const units = ids.filter(id => family === 'All' || roster[id].family === family)
  return <>
    <div className="filters" role="group" aria-label="Filter by faction">{families.map(f =>
      <button key={f} className="mini" aria-pressed={family === f} onClick={()=>select(f)}>{f}</button>)}
    </div>
    <div className="library" key={family}>
      {units.map((id, i) => {
        const unit = makeUnit(id)
        return <article key={id}>
          <button className="preview-card" aria-label={`View ${roster[id].name} art`} aria-haspopup="dialog"
            onClick={() => showArt(i)}>
            <Card unit={unit}/>
            <Icon name="zoom"/>
          </button>
          <div><Details unit={unit}/></div>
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
