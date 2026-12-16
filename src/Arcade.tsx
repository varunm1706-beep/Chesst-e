import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Badge } from './Badge'
import { Figure } from './Figure'
import { cue, useSettings } from './audio'

// Endpoints are square centres on a local four-by-three board.
const studies = [
  { piece:'n', name:'knight', moves:['Nb5','Nd4'], points:[[.5,.5],[2.5,1.5]], mark:'Brilliant', tiles:[0,2,5,7,8,10] },
  { piece:'r', name:'rook', moves:['Re7','Rh7'], points:[[.5,1.5],[3.5,1.5]], mark:'Great', tiles:[1,3,4,6,9] },
  { piece:'b', name:'bishop', moves:['Bc2','Be4'], points:[[.5,2.5],[2.5,.5]], mark:'Best', tiles:[0,2,5,7,8,10] },
  { piece:'q', name:'queen', moves:['Qh4','Qf2'], points:[[3.5,.5],[1.5,2.5]], mark:'Blunder', tiles:[1,3,6,9,11] },
]

function Study({ study, side, play }: { study: typeof studies[number]; side: number; play: () => void }) {
  const {piece,name,points,tiles,mark,moves} = study
  const [x,y] = points[side]
  const [tx,ty] = points[1-side]
  const path = piece==='n' ? 'M.5 .5H2.5V1.5' : 'M'+points[0].join(' ')+'L'+points[1].join(' ')
  return <button className={'study study-'+piece} type="button" data-end={side}
    title={'Move the '+name} aria-label={'Move the '+name+' to '+moves[1-side].slice(1)} onClick={play}>
    <svg className="squares" viewBox="0 0 4 3" aria-hidden="true">
      {tiles.map(i=><rect key={i} x={i%4} y={Math.floor(i/4)} width="1" height="1"/>)}
      <path d={path} stroke="currentColor" fill="none" strokeWidth=".032" strokeDasharray=".057 .108" strokeLinecap="round"/>
      <circle cx={tx} cy={ty} r=".11" fill="currentColor"/>
    </svg>
    <span className="traveller" style={{'--x':x-.5,'--y':y-.5} as CSSProperties} aria-hidden="true">
      <Figure piece={piece}/>
      <span className="mark" key={side}><Badge label={mark}/></span>
    </span>
    <span className="algebraic" key={moves[side]} aria-hidden="true">{moves[side]}</span>
    {piece==='q' && <span className="miss" aria-hidden="true"><Badge label="Miss"/></span>}
  </button>
}

export function Arcade() {
  const ref = useRef<HTMLDivElement>(null)
  const { reduced } = useSettings()
  const [ends,setEnds] = useState([0,1,0,0])
  function travel(index: number) {
    setEnds(old=>old.map((side,i)=>i===index ? 1-side : side))
  }
  useEffect(()=>{
    const field = ref.current!
    if (reduced) return
    let step = 0
    const timer = window.setInterval(()=>{
      if (document.hidden || document.querySelector('dialog[open]') || field.getBoundingClientRect().bottom < 0) return
      const next = step++ % studies.length
      if (!field.children[next].matches(':hover, :focus-visible')) travel(next)
    }, 3650)
    return ()=>clearInterval(timer)
  },[reduced])

  useEffect(()=>{
    const field = ref.current!
    if (reduced) return
    function follow(event: PointerEvent) {
      if (event.pointerType!=='mouse') return
      const rect = field.getBoundingClientRect()
      field.style.setProperty('--dx', ((event.clientX-rect.left)/rect.width-.5)*16+'px')
      field.style.setProperty('--dy', ((event.clientY-rect.top)/rect.height-.5)*12+'px')
    }
    window.addEventListener('pointermove',follow)
    return ()=>window.removeEventListener('pointermove',follow)
  },[reduced])

  return <div className="playfield" ref={ref}>
    {studies.map((study,i)=><Study key={study.piece} study={study} side={ends[i]}
      play={()=>{travel(i);cue('select')}}/>)}
  </div>
}
