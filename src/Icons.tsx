const ink = '#251d2b'
const blade = <g stroke={ink} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
  <path fill="#b8dbdf" d="M23 34 46 7 60 4 57 19 30 43Z" />
  <path stroke="#fff9df" strokeWidth="5" d="M29 33 51 11"/>
  <path fill="#f79a33" d="M20 34 29 43 12 60 4 51Z"/>
  <path fill="#ffd243" d="M13 31 19 25 39 45 33 51Z"/>
</g>

const shapes = {
  heart: <g strokeLinejoin="round">
    <path d="M32 58 7 35Q-4 15 14 8 24 4 32 16 43 3 53 9 66 15 58 32Z" stroke={ink} strokeWidth="5" fill="#fa514e"/>
    <path fill="#d13247" d="M9 33 34 48 57 28 54 34 32 54Z"/>
    <path d="M13 23q0-8 8-8" fill="none" stroke="#ffd7a0" strokeWidth="5" strokeLinecap="round"/>
  </g>,
  sword: blade,
  swords: <>
    <g transform="translate(64 0) scale(-1 1)">{blade}</g>{blade}
  </>,
  coin: <g stroke={ink} strokeLinejoin="round">
    <path d="M60 29Q63 60 31 61 6 61 4 36V26L23 9Z" fill="#e88431" strokeWidth="4"/>
    <circle cx="32" cy="29" r="26.5" fill="#ffca38" strokeWidth="4"/>
    <path d="M13 31Q13 14 30 11" fill="none" stroke="#fff29a" strokeLinecap="round" strokeWidth="5"/>
    <path d="m33 15 10 14-11 14-9-14Z" fill="#ea8723" stroke="#b4561d" strokeWidth="2"/>
  </g>,
  star: <g strokeLinejoin="round">
    <path d="m31 3 9 17 21 3-14 16 4 21-19-10-19 10 4-21L3 24l19-4Z" stroke={ink} strokeWidth="5" fill="#ffcd37"/>
    <path d="m32 33 21-8-9 13 4 17-16-8-16 8Z" fill="#f79526"/>
    <path d="m11 25 14-2 6-14 1 24Z" fill="#fff4a3"/>
  </g>,
  trophy: <g stroke={ink} strokeWidth="4" strokeLinejoin="round" fill="#ffc344">
    <path d="M20 11H3Q3 36 25 36M44 11h17Q61 36 39 36" fill="none" stroke="#ffb531" strokeWidth="6"/>
    <path d="M14 6H50Q50 35 37 39L37 48 48 52 49 59H14L15 52 27 48V39Q14 36 14 6Z"/>
    <path d="M21 13Q22 26 26 30" stroke="#fff3a8" strokeWidth="5" fill="none"/>
    <path d="M16 48h31v9H16Z" fill="#ce6c32"/>
  </g>,
  flag: <g strokeLinejoin="round">
    <path d="M13 11C32 -2 38 21 60 9L50 25 60 39C43 52 27 27 13 38Z" fill="#63c8cc" stroke={ink} strokeWidth="4"/>
    <path d="M10 6 14 58" stroke="currentColor" strokeWidth="7" strokeLinecap="round"/>
  </g>,
  book: <path d="M6 11Q19 8 32 17Q44 8 58 11V51Q42 48 32 56Q19 48 6 51Z M32 17V56" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" fill="none"/>,
  help: <>
    <path d="M19 21C18 4 47 3 46 20 45 31 32 29 32 40" fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round"/>
    <circle cx="32" cy="54" r="5" fill="currentColor"/>
  </>,
  settings: <path fill="currentColor" fillRule="evenodd" d="m26 4 12 0 2 7 5 2 7-3 7 10-5 6 1 5 6 4-3 11-8 0-4 5 0 7-11 3-4-6-6-1-6 5-9-7 3-8-3-5-7-2V26l7-3 3-5-2-7 10-6 5 5ZM32 21a11 11 0 1 0 .01 22A11 11 0 1 0 32 21Z"/>,
  reroll: <g fill="currentColor">
    <path d="M9 25a25 25 0 0 1 42-10l7-8-1 23-22-4 9-6a16 16 0 0 0-27 8Z"/>
    <path d="M55 39a25 25 0 0 1-42 10L6 57l1-23 22 4-9 6a16 16 0 0 0 27-8Z"/>
  </g>,
  snow: <g stroke="currentColor" strokeWidth="4.8" strokeLinecap="round" fill="none" strokeLinejoin="round">
    {[0,60,120].map(r=><path key={r} transform={`rotate(${r} 32 32)`} d="M32 3V61M23 9 32 17 41 9M23 55 32 47 41 55"/>)}
    <circle cx="32" cy="32" r="9" />
  </g>,
  close: <path d="M14 14 50 50M14 50 50 14" stroke="currentColor" strokeWidth="7" fill="none" strokeLinecap="round" />,
  zoom: <g stroke="currentColor" strokeWidth="6" strokeLinecap="round" fill="none">
    <circle cx="26" cy="26" r="19"/>
    <path d="M40 40L57 57M18 26H34M26 18V34"/>
  </g>,
  plus: <path fill="currentColor" d="M27 6 32 3 37 6 37 27 58 27 61 32 58 37 37 37 37 58 32 61 27 58 27 37 6 37 3 32 6 27 27 27Z"/>,
  play: <path d="M13 7 56 32 13 57Z" fill="currentColor"/>,
  pause: <path d="M13 9h14v46H13ZM37 9h14v46H37Z" fill="currentColor"/>,
  skip: <path d="M6 11 38 32 6 53ZM42 11H54V53H42Z" fill="currentColor"/>,
  up: <path fill="currentColor" d="M32 2 60 32H44V59H20V32H4Z"/>,
}

export type IconName = keyof typeof shapes

export function Symbols() {
  return <svg width="0" height="0" aria-hidden="true" style={{position:'absolute'}}>
    <defs>
      {Object.entries(shapes).map(([id, body]) => <g id={'i-' + id} key={id}>{body}</g>)}
    </defs>
  </svg>
}

export function Icon({name}: {name: IconName}) {
  return <svg viewBox="0 0 64 64" className={'icon i-' + name} aria-hidden="true">
    <use href={'#i-' + name} />
  </svg>
}
