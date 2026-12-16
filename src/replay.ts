import { useCallback, useEffect, useState } from 'react'

export function useReplay(length: number, autoplay: boolean, locked=false, start=0) {
  const [ply, setPly] = useState(start)
  const [playing, setPlaying] = useState(autoplay && length > 1)
  const last = length - 1

  useEffect(() => {
    if (!playing || locked) return
    const timer = window.setTimeout(() => {
      if (ply < last) setPly(ply + 1)
      if (ply >= last - 1) setPlaying(false)
    }, ply === 0 ? 620 : 530)
    return () => window.clearTimeout(timer)
  }, [playing, ply, last, locked])

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (locked || last<1 || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey ||
        (e.target instanceof HTMLElement && e.target.closest('input,select,textarea,[contenteditable],dialog,[role="slider"]'))) return
      if (e.key==='ArrowLeft' || e.key==='ArrowRight') {
        e.preventDefault()
        step(ply+(e.key==='ArrowLeft' ? -1 : 1))
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[ply,last,locked])
  function step(next: number) {
    setPlaying(false)
    setPly(Math.max(0, Math.min(last, next)))
  }

  function play() {
    if (playing) return setPlaying(false)
    if (ply === last) setPly(0)
    setPlaying(true)
  }

  const replay = useCallback(() => {
    setPly(0)
    setPlaying(true)
  }, [])

  return { ply, playing, step, play, replay, last }
}
