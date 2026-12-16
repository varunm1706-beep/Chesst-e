import { useEffect, useState, type CSSProperties } from 'react'
import { Figure } from './Figure'
import { animate } from 'motion/react'
import { DAILY_MAX, type Statistics } from './contracts'
import { cue, stopAudio, useSettings } from './audio'

const pieces = ['pawn','bishop','knight','rook','queen','king']
const icons = 'pbnrqk'
// The ink starts at a different height on each 64-unit silhouette. All bases end at y=59.
const tops = [8,2,2,9,5,3]

export function Finale({score, stats}: {score:number;stats?:Statistics}) {
  const {reduced} = useSettings()
  const [value,setValue] = useState(0)
  const [done,setDone] = useState(false)
  const target = Math.round(score/DAILY_MAX*600)
  useEffect(()=>{
    if (reduced) {setValue(target);setDone(true);return}
    let tier = 0
    const sequence = animate(0,target,{duration:.55+target*.003,ease:'linear',
      onUpdate: n=>{
        const points = Math.floor(n)
        setValue(points)
        while (tier<Math.floor(points/100)) cue('milestone',tier++)
      },onComplete:()=>{setDone(true);cue('final',target)}})
    return ()=>{sequence.stop();stopAudio()}
  },[target,reduced])
  return <>
    <div className="total-score" data-done={done} aria-label={score+' out of '+DAILY_MAX}><span>{Math.round(value*DAILY_MAX/600)}</span><small>/{DAILY_MAX}</small></div>
    <ol className="collection" data-perfect={value===600} data-done={done} aria-label="Final score milestones">
      {pieces.map((piece,i)=>{
        const fill = Math.max(0,Math.min(100,value-i*100))
        return <li className="collection-slot" key={piece} data-won={fill===100}
          aria-label={piece+' '+fill+'%'} style={{'--earned':fill+'%', '--cut':(59-(59-tops[i])*fill/100)*100/64+'%', '--boost':1.1+i*.03} as CSSProperties}>
          <span className="piece-token">
            <span className="piece-token-base"><Figure piece={icons[i]}/></span>
            <span className="piece-token-earned"><Figure piece={icons[i]}/></span>
          </span>
        </li>
      })}
    </ol>
    {stats && <div className="distribution-place" aria-hidden={!done}><Histogram stats={stats} score={score}/></div>}
  </>
}

function Histogram({stats,score}: {stats: Statistics;score:number}) {
  const {bins,n,average,percentile,deviation} = stats
  const density = (x:number) => deviation ? n*30/(deviation*Math.sqrt(2*Math.PI))*Math.exp(-.5*((x-average)/deviation)**2) : 0
  const height = 130/Math.max(...bins,density(average),1)
  const curve = Array.from({length:121},(_,i)=>[i*5,152-height*density(i*5)].join(',')).join(' ')
  return <section className="distribution" aria-label="Score distribution">
    <div className="spread"><strong>{n.toLocaleString()} {n===1?'player':'players'}</strong>
      <span>Average {average}</span>{percentile!==null && <strong>Percentile {percentile}</strong>}</div>
    <svg viewBox="-10 -5 620 189" role="img" aria-label={'Player counts by score in 30-point intervals. '+bins.join(', ')+'. Your score '+score}>
      {bins.map((count,i)=><rect key={i} x={i*30+1} y={152-count*height} width={28} height={count*height} fill="var(--histogram)">
        <title>{i*30}–{i===19?600:i*30+29} · {count} players</title></rect>)}
      {deviation && <polyline points={curve} stroke="#008c80" strokeWidth="3" fill="none"/>}
      <line x1={score} x2={score} y1={16} y2={153} stroke="var(--accent)" strokeWidth="3"/>
      <text x={Math.max(20,Math.min(580,score))} y={12} textAnchor="middle" fill="var(--accent)">{score}</text>
      {[0,100,200,300,400,500,600].map(x=><text key={x} x={x} y="174" textAnchor={x===600?'end':'middle'} fill="currentColor">{x}</text>)}
    </svg>
    <p>Bars show completed scores for this edition. {deviation ? 'The turquoise curve shows a normal fit.' :
      n<40 ? 'Limited sample. A fitted curve needs more results.' : 'These scores do not fit a normal curve closely.'}</p>
    {percentile!==null && <p>Percentile counts lower scores and half of tied scores.</p>}
  </section>
}
