import { useCallback, useEffect, useState } from 'react'

export function useReplay(length: number, autoplay: boolean) {
  const [ply, setPly] = useState(0)
  const [playing, setPlaying] = useState(autoplay && length > 1)
  const last = length - 1

  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      if (ply < last) setPly(ply + 1)
      if (ply >= last - 1) setPlaying(false)
    }, ply === 0 ? 620 : 530)
    return () => window.clearTimeout(timer)
  }, [playing, ply, last])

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
