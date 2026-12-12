import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react'
import { ArrowDown, ArrowLeft, ArrowRight, CalendarDays, CircleHelp, Copy, RotateCcw, X } from 'lucide-react'
import { api, readLocal, writeLocal } from './api'
import { formatGuess, pieceImage } from './chess'
import { DAILY_MAX, MODE, MODES, type Daily, type Guess, type ModeId, type Overview, type Practice } from './contracts'
import { Round } from './Round'
import { Collection, Count, StateMessage } from './ui'

const EMPTY_PRACTICE: Practice = { seen: [], question: null, result: null, rounds: 0, points: 0, best: 0 }
const practiceKey = (mode: ModeId) => `chesstle.practice.v1.${mode}`
const total = (daily: Daily) => daily.results.reduce((score, result) => score + result.points, 0)
const readableDate = (iso: string) => new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
}).format(new Date(`${iso}T12:00:00Z`))
const message = (error: unknown) => error instanceof Error ? error.message : 'An unexpected error occurred.'

function useRoute() {
  const [route, setRoute] = useState(location.hash.slice(1))
  useEffect(() => {
    function change() {
      setRoute(location.hash.slice(1))
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  return route
}

function useRemote<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    load().then(value => { if (live) setData(value) }).catch(error => { if (live) setError(message(error)) })
    return () => { live = false }
  }, [load, attempt])
  return { data, setData, error, retry: () => { setError(''); setAttempt(previous => previous + 1) } }
}

function Brand() {
  return <a className="brand" href="#home" aria-label="Chesstle home"><span className="brand-mark"><i /><i /><i /><i /></span>chesstle<span>.</span></a>
}

function Header({ route }: { route: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return <>
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <nav aria-label="Game">
          <a href="#daily" aria-current={route === 'daily' ? 'page' : undefined}>Daily challenge</a>
          <a href="#practice" aria-current={route.startsWith('practice') ? 'page' : undefined}>Practice</a>
        </nav>
        <button className="icon-button help-button" type="button" aria-label="How to play" onClick={() => dialog.current?.showModal()}>
          <CircleHelp size={21} />
        </button>
      </div>
    </header>
    <dialog className="help-dialog" ref={dialog} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close() }}>
      <div className="help-inner">
        <button type="button" className="icon-button" aria-label="Close instructions" onClick={() => dialog.current?.close()}><X size={21} /></button>
        <h2>How to play</h2>
        <p>Read each board and make your guess. Every round is worth up to 100 points, with partial credit for close estimates.</p>
        <dl>
          <div><dt>Daily challenge</dt><dd>Six rounds, one of each puzzle type. A new set arrives at midnight UTC, and your progress is saved on this device.</dd></div>
          <div><dt>Practice</dt><dd>Pick a puzzle type and play as many rounds as you like. Your stats are saved locally.</dd></div>
        </dl>
        <form method="dialog"><button className="button button--primary">Got it</button></form>
      </div>
    </dialog>
  </>
}

function ModeList() {
  return <ol className="mode-list">
    {MODES.map(mode => <li key={mode.id}>
      <a href={`#practice/${mode.id}`}>
        <span className="mode-piece"><img src={pieceImage('w', mode.piece)} alt="" /></span>
        <span className="mode-name">{mode.name}</span>
        <span className="mode-blurb">{mode.blurb}</span>
        <ArrowRight className="mode-arrow" size={22} aria-hidden="true" />
      </a>
    </li>)}
  </ol>
}

function Home() {
  const { data, error, retry } = useRemote(api.overview)
  const reduced = useReducedMotion()
  const played = Boolean(data?.results.length)
  const button = data?.complete ? 'View today’s result' : played ? 'Resume daily challenge' : 'Play daily challenge'
  return <main id="main" className="home">
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-image" aria-hidden="true" />
      <div className="hero-shade" aria-hidden="true" />
      <div className="wide hero-inner">
        <motion.div className="hero-copy" initial={reduced ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.44, ease: 'easeOut' }}>
          <p className="eyebrow hero-eyebrow"><span />The daily chess game</p>
          <h1 id="hero-title">Chesstle<span>.</span></h1>
          <p className="hero-line">How well do you read the board?</p>
          <p className="hero-description">Six chess puzzles. One score. No match to play.</p>
          <div className="hero-actions">
            <a className="button button--primary" href="#daily">{button}<ArrowRight size={19} aria-hidden="true" /></a>
            <a className="button button--secondary" href="#practice">Practice</a>
          </div>
          {error && <p className="hero-error" role="alert">{error} <button className="text-button" type="button" onClick={retry}>Retry</button></p>}
        </motion.div>
      </div>
      <div className="hero-caption wide">
        <span className="hero-date"><CalendarDays size={16} aria-hidden="true" />
          {data ? `${readableDate(data.date)} UTC · ${data.complete ? `${total(data)}/${DAILY_MAX} pts` : played ? `Round ${data.round + 1} of 6` : 'Daily challenge ready'}` : 'Daily challenge'}
        </span>
        <a href="#practice-room" onClick={event => {
          event.preventDefault()
          document.getElementById('practice-room')?.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth' })
        }} className="explore-link">Explore the puzzles <ArrowDown size={16} /></a>
      </div>
    </section>

    <section id="practice-room" className="roster">
      <div className="wide roster-inner">
        <div className="roster-heading">
          <h2>Practice room</h2>
          <p>Pick a puzzle and play at your own pace.</p>
          {data?.last && <p className="last-score">Last daily · {readableDate(data.last.date)} <strong>{data.last.score}/{DAILY_MAX}</strong></p>}
        </div>
        <ModeList />
      </div>
    </section>
    <Footer />
  </main>
}

function Footer() {
  return <footer className="site-footer"><div className="wide"><Brand /><a href="/pieces/NOTICE.txt" target="_blank" rel="noreferrer">Piece art credits</a></div></footer>
}

function PracticeMenu() {
  const rounds = MODES.reduce((count, mode) => count + readLocal(practiceKey(mode.id), EMPTY_PRACTICE).rounds, 0)
  return <main id="main" className="practice-menu">
    <div className="wide roster-inner">
      <div className="roster-heading">
        <a className="back-link" href="#home"><ArrowLeft size={16} /> Home</a>
        <h1>Practice room</h1>
        <p>Pick a puzzle. Play as many rounds as you like.</p>
        {rounds > 0 && <p className="last-score">{rounds} practice {rounds === 1 ? 'round' : 'rounds'} played</p>}
      </div>
      <ModeList />
    </div>
    <Footer />
  </main>
}

function DailyResults({ daily }: { daily: Daily }) {
  const [share, setShare] = useState<'idle' | 'copied' | 'manual'>('idle')
  const score = total(daily)
  const marks = daily.results.map(result => result.points >= 85 ? '🟨' : result.points >= 40 ? '🟫' : '⬛').join('')
  const shareText = `Chesstle · ${daily.date}\n${marks}\n${score}/${DAILY_MAX} points\n${daily.results.map(result => result.points).join(' · ')}`
  async function copy() {
    try {
      await navigator.clipboard.writeText(shareText)
      setShare('copied')
    } catch {
      setShare('manual')
    }
  }
  return <main id="main" className="game-page results-page">
    <a className="back-link" href="#home"><ArrowLeft size={16} /> Home</a>
    <div className="results-intro">
      <p className="eyebrow">Daily challenge · {readableDate(daily.date)} UTC</p>
      <h1>Daily results</h1>
      <div className="total-score"><span><Count value={score} /></span><small>/{DAILY_MAX}</small></div>
      <p>{score === DAILY_MAX ? 'A perfect read of the board.' : score >= 455 ? 'You read the board well today.' : score >= 265 ? 'A solid read. Here’s how each round went.' : 'Every position gives you something to take into the next game.'}</p>
    </div>
    <Collection results={daily.results} />
    <ol className="results-list" aria-label="Daily round breakdown">
      {daily.results.map(result => <li key={result.mode}>
        <span className="breakdown-mode"><img src={pieceImage('w', MODE[result.mode].piece)} alt="" />{MODE[result.mode].name}</span>
        <span className="breakdown-answers"><span>Guess <strong>{formatGuess(result.mode, result.guess)}</strong></span><span>Answer <strong>{formatGuess(result.mode, result.answer)}</strong></span></span>
        <span className="breakdown-score">{result.points}<small> / 100</small></span>
      </li>)}
    </ol>
    <div className="results-actions">
      <button className="button button--primary" type="button" onClick={copy}><Copy size={17} /> {share === 'copied' ? 'Copied results' : 'Copy results'}</button>
      <a className="button button--secondary" href="#practice">Go to practice</a>
    </div>
    {share === 'manual' && <textarea className="share-text" readOnly value={shareText} aria-label="Shareable results" onFocus={event => event.currentTarget.select()} />}
  </main>
}

function DailyGame() {
  const { data, setData, error, retry } = useRemote(api.daily)
  const [failure, setFailure] = useState('')
  const [pending, setPending] = useState(false)
  function reload() {
    setFailure('')
    retry()
  }
  if (!data) return <StateMessage error={error} retry={error ? reload : undefined} />
  if (data.complete) return <DailyResults daily={data} />
  const question = data.question!
  const result = data.results[data.round] ?? null
  async function act(action: 'answer' | 'next', guess?: Guess) {
    if (pending) return
    setFailure('')
    setPending(true)
    try {
      const updated = action === 'answer' ? await api.dailyAnswer(question.id, guess!) : await api.dailyNext(question.id)
      setData(updated)
      if (action === 'next') window.scrollTo(0, 0)
    } catch (error) {
      setFailure(message(error))
    } finally {
      setPending(false)
    }
  }
  return <main id="main" className="game-page">
    <div className="game-top">
      <a className="back-link" href="#home"><ArrowLeft size={16} /> Home</a>
      <p>Daily challenge <span>·</span> Round {data.round + 1} of {MODES.length}</p>
      <span className="game-points"><strong>{total(data)}</strong> / {DAILY_MAX} pts</span>
    </div>
    <Collection results={data.results} current={data.round} />
    <Round key={question.id} question={question} result={result} error={failure || error} pending={pending}
      onSubmit={guess => act('answer', guess)} onNext={() => act('next')} onReload={reload}
      nextText={data.round === MODES.length - 1 ? 'See daily results' : 'Next round'} />
  </main>
}

function PracticeGame({ mode }: { mode: ModeId }) {
  const [state, setState] = useState(() => readLocal(practiceKey(mode), EMPTY_PRACTICE))
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    if (!state.question) void next()
    return () => { live.current = false }
    // Load once for this mounted mode. The parent keys the session by mode.
  }, [mode])

  function save(updated: Practice) {
    writeLocal(practiceKey(mode), updated)
    if (live.current) setState(updated)
  }
  async function next() {
    if (lock.current) return
    lock.current = true
    setError('')
    setPending(true)
    try {
      const question = await api.practice(mode, state.seen)
      save({ ...state, question, result: null,
        seen: question.cycleReset ? [question.id] : [question.id, ...state.seen].slice(0, 250) })
      if (state.question && live.current) window.scrollTo(0, 0)
    } catch (error) {
      if (live.current) setError(message(error))
    } finally {
      lock.current = false
      if (live.current) setPending(false)
    }
  }
  async function submit(guess: Guess) {
    if (!state.question || lock.current) return
    lock.current = true
    setError('')
    setPending(true)
    try {
      const result = await api.practiceAnswer(state.question.id, guess)
      save({ ...state, result, rounds: state.rounds + 1, points: state.points + result.points,
        best: Math.max(state.best, result.points) })
    } catch (error) {
      if (live.current) setError(message(error))
    } finally {
      lock.current = false
      if (live.current) setPending(false)
    }
  }
  if (!state.question) return <StateMessage error={error} retry={error ? next : undefined} />
  return <main id="main" className="game-page practice-game">
    <div className="game-top">
      <a className="back-link" href="#practice"><ArrowLeft size={16} /> All puzzles</a>
      <p>Practice <span>·</span> Round {state.rounds + (state.result ? 0 : 1)}</p>
      <span className="game-points"><strong>{state.points}</strong> pts</span>
    </div>
    <div className="practice-stats">
      <span><strong>{state.rounds}</strong> played</span>
      <span><strong>{state.rounds ? Math.round(state.points / state.rounds) : '—'}</strong> avg</span>
      <span><strong>{state.rounds ? state.best : '—'}</strong> best</span>
      <button type="button" className="text-button" onClick={next} disabled={pending}><RotateCcw size={14} /> New position</button>
    </div>
    <Round key={state.question.id} question={state.question} result={state.result} error={error} pending={pending}
      onSubmit={submit} onNext={next} onReload={next} nextText="Next puzzle" />
  </main>
}

export function App() {
  const route = useRoute()
  const mode = route.startsWith('practice/') ? route.split('/')[1] : ''
  const practice = MODES.find(candidate => candidate.id === mode)
  const content = route === 'daily' ? <DailyGame /> : practice ? <PracticeGame key={practice.id} mode={practice.id} />
    : route === 'practice' ? <PracticeMenu /> : <Home />
  return <MotionConfig reducedMotion="user">
    <Header route={route} />
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={route || 'home'} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
        exit={{ opacity: 0 }} transition={{ duration: 0.14 }}>
        {content}
      </motion.div>
    </AnimatePresence>
  </MotionConfig>
}
