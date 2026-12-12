import { useEffect, useState, type CSSProperties } from 'react'
import { animate, useReducedMotion } from 'motion/react'
import { pieceImage } from './chess'
import { MODES, SCORING, type Result } from './contracts'

export function Count({ value }: { value: number }) {
  const [number, setNumber] = useState(0)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (reduced) return
    const controls = animate(0, value, { duration: 0.65, ease: 'easeOut', onUpdate: next => setNumber(Math.round(next)) })
    return () => controls.stop()
  }, [value, reduced])
  return <>{reduced ? value : number}</>
}

export function Collection({ results, current }: { results: Result[]; current?: number }) {
  return <ol className="collection" aria-label="Points earned by round">
    {MODES.map((mode, index) => {
      const result = results[index]
      return <li key={mode.id} className={`collection-slot ${index === current ? 'collection-slot--current' : ''}`}
        aria-current={index === current ? 'step' : undefined}
        aria-label={`${mode.name}: ${result ? `${result.points} points` : 'unplayed'}`}
      >
        <span className="piece-token" style={{ '--earned': `${(result?.points ?? 0) / SCORING.maxRound * 100}%` } as CSSProperties}>
          <img className="piece-token-base" src={pieceImage('w', mode.piece)} alt="" />
          <img className="piece-token-earned" src={pieceImage('w', mode.piece)} alt="" />
        </span>
        <span className="collection-caption">{result ? result.points : mode.short}</span>
      </li>
    })}
  </ol>
}

export function StateMessage({ error, retry }: { error?: string; retry?: () => void }) {
  return <main className="state-message" aria-live="polite">
    <h1>{error ? 'Couldn’t load the game' : 'Setting up the board'}</h1>
    {error && <p role="alert">{error}</p>}
    {retry && <button className="button button--primary" onClick={retry}>Try again</button>}
  </main>
}
