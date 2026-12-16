import { useEffect, useState } from 'react'
import { animate } from 'motion/react'
import { useSettings } from './audio'

export function Count({ value }: { value: number }) {
  const [number, setNumber] = useState(0)
  const {reduced} = useSettings()
  useEffect(() => {
    if (reduced) return
    const controls = animate(0, value, { duration: 0.65, ease: 'easeOut', onUpdate: next => setNumber(Math.round(next)) })
    return () => controls.stop()
  }, [value, reduced])
  return <>{reduced ? value : number}</>
}

export function StateMessage({ error, retry }: { error?: string; retry?: () => void }) {
  return <main className="state-message" aria-live="polite">
    <h1>{error ? 'Couldn’t load the game' : 'Setting up the board'}</h1>
    {error && <p role="alert">{error}</p>}
    {retry && <button className="button button--primary" onClick={retry}>Try again</button>}
  </main>
}
