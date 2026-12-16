import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Chess, DEFAULT_POSITION } from 'chess.js'
import { api } from './api'
import { Badge } from './Badge'
import { cue, playMove, stopAudio } from './audio'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Crosshair, Pause, Play, RotateCcw, Search } from 'lucide-react'
import { Board } from './Board'
import { evaluationLabel, formatEval, formatGuess, makeFrames, timeControl, turnName } from './chess'
import { CLASSIFICATIONS, MODE, SCORING, type Guess, type Question, type Result } from './contracts'
import { useReplay } from './replay'
import { Count } from './ui'

const EMPTY: string[] = []
const captions = {
  evaluation: 'Stockfish',
  elo: 'Actual rating',
  mate: 'Shortest mate',
  hunter: 'Solution',
  opening: 'Opening',
  judge: 'Classification',
} as const

type Props = {
  question: Question; result: Result | null; pending: boolean; nextText: string; error?: string
  onSubmit: (guess: Guess) => void; onNext: () => void; onReload: () => void
}

function moveLabel(fen: string, uci: string) {
  const game = new Chess(fen)
  return game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san
}

function EvaluationBar({ value, adjust }: { value: number; adjust?: (value: number) => void }) {
  const [low, high] = SCORING.range.evaluation
  const fraction = Math.max(0, Math.min(1, (value - low) / (high - low)))
  return <div className="eval-column">
    <div className="eval-bar" style={{ '--eval': `${fraction * 100}%` } as CSSProperties}>
      <div className="eval-fill" />
      <div className="eval-midpoint" />
      {adjust && <input aria-label="Board evaluation" type="range" min={low} max={high} step={0.05}
        value={value} onChange={event => adjust(Number(event.target.value))} />}
    </div>
    <output className="eval-readout">{evaluationLabel(value)}</output>
  </div>
}

function ReplayControls({ replay, san, compact }: { replay: ReturnType<typeof useReplay>; san?: string; compact?: boolean }) {
  return <div className="replay-controls">
    <output className="replay-ply">{replay.ply ? `${replay.ply}/${replay.last} · ${san ?? ''}` : 'Start position'}</output>
    <div className="replay-buttons">
      <button className="icon-button" type="button" aria-label="Restart replay" onClick={() => replay.step(0)} title="Restart">
        <RotateCcw size={17} />
      </button>
      {!compact && <>
        <button className="icon-button" type="button" aria-label="Previous move" onClick={() => replay.step(replay.ply - 1)} disabled={!replay.ply} title="Previous move"><ChevronLeft size={21} /></button>
        <button className="icon-button" type="button" aria-label="Next move" onClick={() => replay.step(replay.ply + 1)} disabled={replay.ply === replay.last} title="Next move"><ChevronRight size={21} /></button>
      </>}
      <button className="icon-button icon-button--accent" type="button" aria-label={replay.playing ? 'Pause autoplay' : 'Autoplay'} onClick={replay.play} title={replay.playing ? 'Pause autoplay' : 'Autoplay'}>
        {replay.playing ? <Pause size={17} /> : <Play size={17} />}
      </button>
    </div>
  </div>
}

function AnswerFields({ question, guess, setGuess }: {
  question: Question; guess: Guess | null; setGuess: (guess: Guess | null) => void
}) {
  const [filter, setFilter] = useState('')
  switch (question.mode) {
    case 'evaluation': {
      const [low, high] = SCORING.range.evaluation
      return <>
        <div className="guess-number"><output>{evaluationLabel(Number(guess))}</output><span>{Number(guess) === 0 ? 'Even' : `${Number(guess) > 0 ? 'White' : 'Black'} advantage`}</span></div>
        <label className="range-control">
          <span className="sr-only">Estimated evaluation</span>
          <input type="range" min={low} max={high} step={0.05} value={Number(guess)} onChange={event => setGuess(Number(event.target.value))} />
        </label>
        <div className="range-labels"><span>Black −10</span><span>Even</span><span>White +10</span></div>
      </>
    }
    case 'elo': {
      const [low, high] = SCORING.range.elo
      return <>
        <label className="guess-number">
          <input aria-label="Estimated rating" type="number" min={low} max={high} step={1} value={guess ?? ''} onChange={event => setGuess(event.target.value === '' ? null : Number(event.target.value))} />
          <span>Lichess rating</span>
        </label>
        <label className="range-control">
          <span className="sr-only">Adjust estimated rating</span>
          <input type="range" min={low} max={high} step={10} value={guess ?? 1500} onChange={event => setGuess(Number(event.target.value))} />
        </label>
        <div className="range-labels"><span>{low}</span><span>{high}</span></div>
      </>
    }
    case 'mate':
      return <div className="choices choices--mate" role="group" aria-label="Moves to checkmate">
        {Array.from({ length: SCORING.range.mate[1]-2 }, (_, index) => index + 3).map(count =>
          <button type="button" key={count} aria-pressed={guess === count} onClick={() => setGuess(count)}>{count}</button>)}
      </div>
    case 'hunter':
      return <div className="selection">
        <Crosshair size={20} aria-hidden="true" />
        <span>{guess ? `Selected move: ${moveLabel(question.fen, String(guess))}` : 'Select a legal move on the board'}</span>
        {guess && <button type="button" className="text-button" onClick={() => setGuess(null)}>Undo</button>}
      </div>
    case 'opening': {
      const searchable = (name: string) => name.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
      const visible = question.options.filter(option =>
        [option.name, ...(option.aliases ?? [])].some(name => searchable(name).includes(searchable(filter.trim()))),
      )
      return <>
        <label className="search"><Search size={17} aria-hidden="true" />
          <input type="search" placeholder="Filter choices" aria-label="Filter opening choices" value={filter} onChange={event => setFilter(event.target.value)} />
        </label>
        <div className="choices choices--opening" role="group" aria-label="Opening choices">
          {visible.map(option =>
            <button type="button" key={option.id} aria-pressed={guess === option.id} onClick={() => setGuess(option.id)}>
              {option.name}{guess === option.id && <Check size={16} aria-hidden="true" />}
            </button>,
          )}
          {!visible.length && <span className="muted">No choices match your search.</span>}
        </div>
      </>
    }
    case 'judge':
      return <div className="choices choices--judge" role="group" aria-label="Move classifications">
        {CLASSIFICATIONS.map(label =>
          <button type="button" key={label} aria-pressed={guess === label} aria-label={label} data-rating={label} onClick={() => setGuess(label)}><Badge label={label}/>{label}</button>,
        )}
      </div>
  }
}


type View = 'default' | 'played' | 'solution' | 'alternative' | 'explore'
const COOLDOWN = 720

export function Round({question:q, result:r, pending, nextText, onSubmit, onNext, error, onReload}: Props) {
  const [guess,setGuess] = useState<Guess|null>(q.mode==='evaluation' ? 0 : q.mode==='elo' ? 1500 : null)
  const [view,setView] = useState<View>('default')
  const [path,setPath] = useState<string[]>([])
  const [guide,setGuide] = useState('')
  const [defence,setDefence]=useState<number|null>(null)
  const [thinking,setThinking] = useState(false)
  const [effect,setEffect] = useState('')
  const lock = useRef(false)
  const fresh = useRef(!r)
  const seen = useRef(new Set<string>())
  const lastMove = useRef({fen:'', ply:0})
  const mode = MODE[q.mode]
  const isMate = q.mode==='mate'
  const explore = isMate && (!r || view==='explore')
  const hunter = q.mode==='hunter' && view==='default'
  const preview = hunter ? r?.playedLine?.[0] ?? (typeof guess==='string' ? guess : '') : ''
  const start = r && q.mode==='opening' ? DEFAULT_POSITION : q.fen
  const moves = useMemo(()=>{
    if (explore) return path
    if (hunter) return preview ? [preview] : EMPTY
    if (view==='alternative') return r?.alternative ?? EMPTY
    if (view==='played') return r?.playedLine ?? EMPTY
    if (r && (view==='solution' || isMate || q.mode==='opening')) return r.line ?? EMPTY
    if (q.mode==='elo' || q.mode==='opening') return q.moves
    if (q.mode==='judge') return [q.played]
    return EMPTY
  },[q,r,view,explore,path,hunter,preview,isMate])
  const frames = useMemo(()=>makeFrames(start,moves),[start,moves])
  const replay = useReplay(frames.length, q.mode==='judge' || q.mode==='opening', !!effect || thinking || hunter || defence!==null)
  const ply = hunter ? moves.length : Math.min(replay.ply,moves.length)
  const frame = frames[ply]
  const positionTurn = turnName(q.fen)
  const invalid = guess===null || q.mode==='elo' && (!Number.isInteger(guess) || +guess<600 || +guess>3000)
  const busy = !!effect || thinking || pending || defence!==null
  const [released,setReleased] = useState(false)
  const pointer = useRef(false)
  const black = q.orientation==='Black'
  const turnCaption = q.mode==='elo' ? q.winner+' won · '+timeControl(q.timeControl)
    : q.mode==='opening' ? r ? 'Full opening · '+r.eco : 'After the opening'
    : q.mode==='judge' ? positionTurn+' played '+moveLabel(q.fen,q.played)
    : turnName(frame.fen)+' to move'
  function ratingAt(index: number) {
    if (!r || !index || view==='alternative' || explore) return
    if (q.mode==='elo') return r.ratings?.[index-1]
    if (q.mode==='opening' && index<=(r.bookLength ?? 0)) return 'Book'
    if (index===1 && q.mode==='judge') return String(r.answer)
    if (index===1 && q.mode==='hunter') return view==='solution' ? q.target : r.playedClass
  }
  const rating = ratingAt(ply)
  useEffect(()=>{
    if (!pending) lock.current=false
  },[pending,error])
  useEffect(()=>{
    if (!r) return
    const feedback = fresh.current ? setTimeout(()=>cue('score',r.points),180) : undefined
    setReleased(false)
    const timer=setTimeout(()=>{setReleased(true)},COOLDOWN)
    if (q.mode==='opening' || isMate) { lastMove.current={fen:'',ply:0}; replay.replay() }
    if (q.mode==='judge') replay.step(1)
    if (q.mode==='elo' && fresh.current) {
      const first=r.ratings?.findIndex(label=>label==='Brilliant'||label==='Blunder') ?? -1
      if (first>=0 && !['Brilliant','Blunder'].includes(rating ?? '')) replay.step(first+1)
    }
    return ()=>{clearTimeout(timer);clearTimeout(feedback)}
  },[!!r])
  useEffect(()=>{
    if (!r || !fresh.current || !rating || !['Brilliant','Blunder'].includes(rating) || effect) return
    const key = frame.fen+rating
    if (seen.current.has(key) || (view!=='default' && view!=='solution')) return
    seen.current.add(key)
    setEffect(rating)
  },[r,rating,frame.fen,view,effect])
  useEffect(()=>{
    if (frame.san && ply>lastMove.current.ply && frame.fen!==lastMove.current.fen && !effect) playMove(frame)
    lastMove.current={fen:frame.fen,ply}
  },[frame.fen,ply])
  useEffect(()=>()=>stopAudio(),[])
  // Keep exploration on the just-played ply. A change of review tab always starts at its own origin.
  const jump = useRef<number|null>(null)
  useEffect(()=>{
    if (jump.current!==null) {
      replay.step(jump.current)
      jump.current=null
    }
  },[moves,view,thinking])
  function show(next: View) {
    if (busy) return
    setView(next)
    setGuide('')
    if (next==='explore') { setPath([]); replay.step(0) }
    else if (next==='default' && q.mode==='hunter') replay.step(0)
    else replay.replay()
  }
  async function move(uci: string) {
    if (busy) return
    if (hunter) {setGuess(uci);return}
    const prefix = path.slice(0,ply).concat(uci)
    jump.current = prefix.length
    setPath(prefix)
    if (!r) return
    setThinking(true)
    setGuide('Checking the continuation…')
    try {
      const answer = await api.mate(q.id,prefix)
      setGuide(answer.status)
      jump.current = prefix.length
      setPath(answer.line)
      if (answer.line.length>prefix.length) {
        jump.current = null
        setDefence(prefix.length)
      }
    } catch(e) {
      setGuide((e as Error).message)
    } finally {setThinking(false)}
  }
  useEffect(()=>{
    if (defence===null) return
    replay.step(defence)
    const timer=setTimeout(()=>{ replay.step(defence+1); setDefence(null) },420)
    return ()=>clearTimeout(timer)
  },[defence])
  function submit() {
    if (invalid || busy || lock.current || r || guess===null) return
    lock.current=true
    cue('submit')
    onSubmit(guess)
  }
  function player(side: 'White'|'Black') {
    if (q.mode!=='elo') return null
    return <span className="seat">{side}{q.targetSide===side && ' · Your target'}
      <strong>{r ? side==='White' ? r.whiteRating : r.blackRating : '—'}</strong></span>
  }
  return <div className="round-layout" data-mode={q.mode}>
    <div className="round-intro">
      <h1>{mode.name}</h1>
      <p className="round-prompt">{q.mode==='hunter' ? 'Find a '+q.target+' move.' : q.mode==='elo' ? 'Rate '+q.targetSide+'.' : mode.prompt}</p>
      {q.mode!=='judge' && <p className="muted round-help">{mode.help}</p>}
    </div>
    <section className="round-board" aria-label="Position and replay">
      <div className="board-heading">{player(black?'White':'Black')}<span>{turnCaption}</span>
        {rating && <strong className="rating-caption">{rating}</strong>}
      </div>
      <div className="board-row">
        {q.mode==='evaluation' && <EvaluationBar value={r ? +r.answer : Number(guess)}
          adjust={r || pending ? undefined : setGuess}/>}
        <Board frame={frame} fen={frame.fen} black={black} rating={rating} effect={effect} finish={()=>setEffect('')}
          onMove={!busy && defence===null && ((hunter && !r && !preview) || (explore && (!r || ply%2===0))) ? move : undefined}/>
      </div>
      {player(black?'Black':'White')}
      {['mate','elo','opening','judge'].includes(q.mode) &&
        <div className="transport" inert={!!effect || thinking || defence!==null}><ReplayControls replay={replay} san={frame.san}/></div>}
    </section>
    <section className="round-actions" aria-label={r ? 'Round result' : 'Answer'}>
      <div className="answer-slot">
        <form id="guess-form" onSubmit={e=>{e.preventDefault(); submit()}} inert={!!r} aria-hidden={!!r}>
          <fieldset disabled={pending || !!r}>
            <legend className="sr-only">Your answer</legend>
            <AnswerFields question={q} guess={guess} setGuess={g=>{setGuess(g); if (typeof g==='string' || isMate) cue('select')}}/>
          </fieldset>
        </form>
        {r && <div className="answer-reveal" aria-live="polite">
          <div className="reveal-top"><h2>{r.points===100 ? 'Perfect round' : r.points>=75 ? 'Well read' : r.points>0 ? 'Partial credit' : 'Missed it'}</h2>
            <span className="round-score"><Count value={r.points}/><small> pts</small></span></div>
          <dl className="reveal-values">
            <div><dt>Your guess</dt><dd>{r.playedClass && <Badge label={r.playedClass}/>} {formatGuess(q.mode,r.guess)}</dd></div>
            <div><dt>{captions[q.mode]}</dt><dd>{q.mode==='judge' && <Badge label={String(r.answer)}/>} {formatGuess(q.mode,r.answer)}</dd></div>
          </dl>
          {typeof r.answer==='number' && <p className="difference">Off by {Number(Math.abs(+r.guess-r.answer).toFixed(2))} {q.mode==='evaluation'?'pawns':isMate?'moves':'points'}</p>}
        </div>}
      </div>
      <button type="button" className="button button--primary submit-button"
        onPointerDown={()=>{pointer.current=!r || released}} onPointerCancel={()=>{pointer.current=false}}
        disabled={busy || (r ? !released : invalid)}
        onClick={e=>{
          if (busy || lock.current || (e.detail>0 && !pointer.current) || e.detail>1) return
          pointer.current=false
          if (!r) submit()
          else if (released) {lock.current=true; onNext()}
        }}>{pending ? 'One moment…' : r ? nextText : 'Submit Guess'}<ArrowRight size={18}/></button>
      {error && <div className="error" role="alert">{error} <button className="text-button" onClick={onReload}>Reload round</button></div>}
      {r && <section className="analysis" inert={busy || defence!==null}>
        <p className="explanation">{r.explanation}</p>
        {q.mode==='hunter' && r.before && r.after && <p>{r.playedClass} · {formatEval(r.before)} → {formatEval(r.after)}</p>}
        <div className="solution-links">
          {r.playedLine && view!=='default' && <button className="text-button" onClick={()=>show('default')}>Your move</button>}
          {!!r.playedLine && <button className="text-button" onClick={()=>show('played')}>Your continuation</button>}
          {!!r.line?.length && <button className="text-button" onClick={()=>show('solution')}><Play size={14}/> {q.mode==='judge' ? 'Consequences' : 'Replay solution'}</button>}
          {!!r.alternative?.length && <button className="text-button" onClick={()=>show('alternative')}>Best alternative</button>}
          {isMate && <button className="text-button" onClick={()=>show('explore')}>Try another line</button>}
        </div>
        {isMate && explore && <p>{guide || 'Play a move. Stockfish will defend.'}</p>}
        {['evaluation','hunter'].includes(q.mode) && !hunter && moves.length>0 && <ReplayControls replay={replay} san={frame.san}/>}
        {!hunter && <div className="notation">{frames.slice(1).map((f,i)=>
          <button key={i} type="button" onClick={()=>replay.step(i+1)} aria-current={ply===i+1}>
            {f.san}{ratingAt(i+1) && <Badge label={ratingAt(i+1)!}/>}</button>)}</div>}
      </section>}
    </section>
  </div>
}
