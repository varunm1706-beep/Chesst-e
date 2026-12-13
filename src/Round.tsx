import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Chess } from 'chess.js'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Crosshair, Pencil, Pause, Play, RotateCcw, Search } from 'lucide-react'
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
        {Array.from({ length: SCORING.range.mate[1] }, (_, index) => index + 1).map(count =>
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
          <button type="button" key={label} aria-pressed={guess === label} onClick={() => setGuess(label)}>{label}</button>,
        )}
      </div>
  }
}

export function Round({ question, result, pending, nextText, onSubmit, onNext, onReload, error }: Props) {
  const [guess, setGuess] = useState<Guess | null>(question.mode === 'evaluation' ? 0 : question.mode === 'elo' ? 1500 : null)
  const [view, setView] = useState<'default' | 'solution' | 'alternative'>('default')
  const [drawing, setDrawing] = useState(false)
  const [sequence, setSequence] = useState(0)
  const reduced = useReducedMotion()
  const resultTitle = useRef<HTMLHeadingElement>(null)
  const mode = MODE[question.mode]
  const positionTurn = turnName(question.fen)
  const showForced = Boolean(result && (question.mode === 'mate' || question.mode === 'opening'))
  const judgedMove = question.mode === 'judge' ? question.played : null
  const primary = useMemo(() => question.mode === 'elo' ? question.moves : judgedMove ? [judgedMove] : EMPTY, [question, judgedMove])
  const moves = view === 'alternative' ? result?.alternative ?? EMPTY
    : view === 'solution' || showForced ? result?.line ?? EMPTY : primary
  const missing = question.mode === 'opening' && !result ? question.missing : EMPTY
  const hunterPreview = useMemo(() => {
    if (question.mode !== 'hunter' || view !== 'default') return ''
    if (result) {
      const move = new Chess(question.fen).move(String(result.guess))
      return move.from + move.to + (move.promotion ?? '')
    }
    return typeof guess === 'string' ? guess : ''
  }, [question, result, guess, view])
  const frames = useMemo(() => makeFrames(question.fen, hunterPreview ? [hunterPreview] : moves, missing), [question.fen, hunterPreview, moves, missing])
  const replay = useReplay(hunterPreview ? 1 : frames.length, judgedMove !== null)
  const startReplay = replay.replay
  useEffect(() => {
    if (showForced || sequence > 0) startReplay()
  }, [showForced, sequence, startReplay])

  useEffect(() => { if (result) resultTitle.current?.focus({ preventScroll: true }) }, [result])
  const frame = frames[Math.min(hunterPreview ? 1 : replay.ply, frames.length - 1)]
  function moveRating() {
    if (!result || !frame.last.length) return
    switch (question.mode) {
      case 'elo': return result.ratings?.[replay.ply - 1]
      case 'opening': return 'Book'
      case 'mate': return 'Best'
      case 'evaluation': return 'Best'
      case 'judge': return view === 'alternative' ? (replay.ply === 1 ? 'Best' : undefined) : String(result.answer)
      case 'hunter': return hunterPreview ? result.playedClass ?? (result.correct ? question.target : undefined)
        : replay.ply === 1 ? question.target : undefined
    }
  }
  const rating = moveRating()
  const turnCaption = question.mode === 'opening' ? 'Starting squares'
    : question.mode === 'elo' ? `${question.winner} won · ${timeControl(question.timeControl)}`
    : question.mode === 'mate' ? `${positionTurn} to move · ${question.matingSide} can force mate`
    : question.mode === 'judge' ? `${positionTurn} played ${moveLabel(question.fen, question.played)}`
    : `${positionTurn} to move`
  const prompt = question.mode === 'hunter' ? `Find the ${question.target.toLowerCase()} move.` : mode.prompt
  const invalidElo = question.mode === 'elo' && (Number(guess) < SCORING.range.elo[0] || Number(guess) > SCORING.range.elo[1] || !Number.isInteger(guess))
  const showResult = (next: 'default' | 'solution' | 'alternative') => {
    setView(next)
    setSequence(previous => previous + 1)
  }

  return <motion.div className="round-layout" initial={reduced ? false : { opacity: 0, y: 9 }}
    animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
    <div className="round-intro">
      <p className="eyebrow"><span className="side-dot" data-side={question.mode === 'opening' ? 'none' : positionTurn} />{mode.name}</p>
      <h1>{prompt}</h1>
      <p className="muted round-help">{mode.help}</p>
    </div>
    <section className="round-board" aria-label="Position and replay">
      <div className="board-heading"><span>{turnCaption}</span>{question.mode === 'opening' && !result && <span>{question.missing.length} missing</span>}
        {rating && <strong className="rating-caption">{rating}</strong>}
        <button type="button" className="text-button draw-toggle" aria-label="Draw on board" aria-pressed={drawing}
          title="Draw arrows or mark squares. Right-drag also works." onClick={() => setDrawing(!drawing)}>
          <Pencil size={15}/>{drawing ? 'Done' : 'Draw'}
        </button>
      </div>
      <div className="board-row">
        {question.mode === 'evaluation' && <EvaluationBar value={result ? Number(result.answer) : Number(guess)}
          adjust={result || pending ? undefined : setGuess} />}
        <Board drawing={drawing} rating={rating} frame={frame} fen={question.fen} preview={hunterPreview}
          onMove={question.mode === 'hunter' && !result && !pending && !hunterPreview ? setGuess : undefined} />
      </div>
      {moves.length > 0 && <ReplayControls replay={replay} san={frame.san} compact={moves.length < 2} />}
    </section>
    <section className="round-actions" aria-label={result ? 'Round result' : 'Answer'}>
      {result ? <motion.div className="answer-reveal" initial={reduced ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26 }}>
        <div className="reveal-top">
          <h2 tabIndex={-1} ref={resultTitle}>{result.points === 100 ? 'Perfect round' : result.points >= 75 ? 'Well read' : result.points > 0 ? 'Some points on the board' : 'A tough one'}</h2>
          <span className="round-score"><Count value={result.points} /><small> pts</small></span>
        </div>
        <dl className="reveal-values">
          <div><dt>Your guess</dt><dd>{formatGuess(question.mode, result.guess)}</dd></div>
          <div><dt>{captions[question.mode]}</dt><dd>{formatGuess(question.mode, result.answer)}</dd></div>
        </dl>
        {question.mode === 'elo' && <dl className="head-to-head">
          <div><dt>White</dt><dd>{result.whitePlayer} <strong>{result.whiteRating}</strong></dd></div>
          <div><dt>Black</dt><dd>{result.blackPlayer} <strong>{result.blackRating}</strong></dd></div>
        </dl>}
        {(question.mode === 'judge' || question.mode === 'hunter') && result.before && result.after &&
          <p className="eval-change">{question.mode === 'hunter' && !result.correct ? 'Solution eval' : 'Position'} {formatEval(result.before)} <ArrowRight size={15} aria-hidden="true" /> {formatEval(result.after)}
            {question.mode === 'hunter' && result.playedClass && <span> · {result.guess} ({result.playedClass})</span>}</p>}
        <p className="explanation">{result.outcome || result.explanation}</p>
        {result.aliases && result.aliases.length > 0 && <p className="muted aliases">Also called {result.aliases.join(' or ')}.</p>}
        <div className="solution-links">
          {question.mode === 'hunter' && view !== 'default' && <button type="button" className="text-button" onClick={() => setView('default')}><RotateCcw size={14} /> Your move</button>}
          {question.mode === 'judge' && <button type="button" className="text-button" onClick={() => showResult('default')}><RotateCcw size={14} /> Replay move</button>}
          {result.alternative && result.alternative.length > 0 && <button type="button" className="text-button" onClick={() => showResult('alternative')}><Play size={14} /> Best alternative</button>}
          {question.mode !== 'judge' && result.line && result.line.length > 0 && <button type="button" className="text-button" onClick={() => showResult('solution')}><Play size={14} /> {question.mode === 'evaluation' ? 'Show best move' : 'Replay solution'}</button>}
          {result.source?.url && <a className="text-button" href={result.source.url} target="_blank" rel="noreferrer">{result.source.name}</a>}
        </div>
      </motion.div> : <form id="guess-form" onSubmit={event => {
        event.preventDefault()
        if (!pending && guess !== null && !invalidElo) onSubmit(guess)
      }}>
        <fieldset disabled={pending}>
          <legend className="sr-only">Your answer</legend>
          <AnswerFields question={question} guess={guess} setGuess={setGuess} />
          {judgedMove && <button className="text-button judge-replay" type="button" onClick={replay.replay}><RotateCcw size={15} /> Replay move</button>}
        </fieldset>
      </form>}
      {error && <div className="error" role="alert">{error} <button className="text-button" type="button" onClick={onReload}>Reload round</button></div>}
      {result
        ? <button type="button" className="button button--primary submit-button" onClick={onNext} disabled={pending}>{pending ? 'Loading…' : nextText}<ArrowRight size={18} /></button>
        : <button type="submit" form="guess-form" className="button button--primary submit-button" disabled={pending || guess === null || invalidElo}>
          {pending ? 'Checking…' : question.mode === 'hunter' ? 'Submit move' : 'Submit guess'}<ArrowRight size={18} />
        </button>}
    </section>
  </motion.div>
}
