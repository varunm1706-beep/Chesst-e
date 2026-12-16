import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Chess } from 'chess.js'
import { SQUARES, type Frame } from './chess'
import { hush, useSettings } from './audio'

// Reserve the complete footprint, including the skip button. The video sits
// outside the board if any protected ray or occupied target would be hidden.
function placement(frame: Frame, black: boolean): CSSProperties | undefined {
  const game = new Chess(frame.fen)
  const to = frame.last[1]
  const piece = game.get(to)
  if (!piece) return
  const squares = black ? [...SQUARES].reverse() : SQUARES
  const protectedCells = new Set(squares.filter(s => frame.last.includes(s) || s===frame.check ||
    game.attackers(s,piece.color).includes(to) || game.get(s)?.type==='k'))
  let best = Infinity
  let style: CSSProperties | undefined
  for (let y=0; y<=5; y++) for (let x=0; x<=6; x++) {
    let cost = 0
    for (let dy=0; dy<3; dy++) for (let dx=0; dx<2; dx++) {
      const square = squares[(y+dy)*8+x+dx]
      if (protectedCells.has(square)) cost = Infinity
      if (game.get(square)) cost++
    }
    if (cost < best) {
      style = { left: x*12.5+'%', top: y*12.5+'%' }
      best = cost
    }
  }
  return style
}

type Props = {frame: Frame; black: boolean; label: string; finish: () => void}
export function Cinema({frame,black,label,finish}: Props) {
  const prefs = useSettings()
  const video = useRef<HTMLVideoElement>(null)
  const song = useRef<HTMLAudioElement>(null)
  const [extended,setExtended] = useState(false)
  const [loaded,setLoaded] = useState(false)
  const blunder = label==='Blunder'
  const location = blunder ? {} : placement(frame,black)
  const done = useRef(finish)
  done.current = finish
  useEffect(()=>{
    const timeout = window.setTimeout(()=>{
      if (!prefs.cinema || prefs.reduced) done.current()
      else {
        hush(true)
        setExtended(true)
      }
    },prefs.reduced ? 100 : prefs.cinema ? (blunder ? 5000 : 1050) : 420)
    return ()=> { clearTimeout(timeout); hush(false) }
  },[blunder,prefs.cinema,prefs.reduced])
  useEffect(()=>{
    if (!extended) return
    const clip = video.current
    const music = song.current
    if (!clip || !music) return
    // A blob keeps seeking accurate even with a static server that ignores byte ranges.
    const controller = new AbortController()
    let videoUrl: string | undefined
    let stopped = false
    let deadline = window.setTimeout(()=>done.current(),10000)
    const start = async () => {
      try {
        const response = await fetch('/licensed/brilliant.mp4', {signal:controller.signal})
        if (!response.ok) throw Error('Clip unavailable')
        const blob = await response.blob()
        if (stopped) return
        videoUrl = URL.createObjectURL(blob)
        clip.src = videoUrl
        clip.muted = true
        await new Promise<void>(resolve => {
          clip.onloadedmetadata = () => resolve()
        })
        if (stopped) return
        if (clip.duration <= 6) return done.current()
        clip.currentTime = 6
        await clip.play()
        if (stopped) return
        clearTimeout(deadline)
        deadline = window.setTimeout(()=>done.current(),40000)
        // Silent playback remains available when the separate song is unavailable.
        void music.play().catch(()=>{})
      } catch {
        if (!stopped) done.current()
      }
    }
    void start()
    return ()=>{
      stopped = true
      clearTimeout(deadline)
      controller.abort()
      clip.onloadedmetadata = null
      if (videoUrl) URL.revokeObjectURL(videoUrl)
      clip.pause()
      music.pause()
    }
  },[extended])
  useEffect(()=>{
    if (song.current) {
      song.current.volume = prefs.music
      song.current.muted = prefs.mute
    }
    if (extended && (!prefs.cinema || prefs.reduced)) done.current()
  },[prefs,extended])
  useEffect(()=>{
    if (!extended || !blunder) return
    const timer = setTimeout(()=>done.current(),loaded ? 3000 : 9000)
    return ()=>clearTimeout(timer)
  },[extended,loaded,blunder])
  if (!extended) return blunder && prefs.cinema && !prefs.reduced
    ? <button className="cinema-wait" onClick={finish}>Skip cinematic</button> : null
  return <div className={blunder ? 'cinema full' : location ? 'cinema clip' : 'cinema adjacent'} style={location}>
    {blunder ? <img src="/evil.png" alt="Evil GothamChess" onLoad={()=>setLoaded(true)} onError={finish}/>
      : <>
        <video ref={video} muted playsInline onError={finish}
          onEnded={event=>{
            const clip=event.currentTarget
            clip.currentTime=6
            void clip.play().catch(()=>done.current())
          }}/>
        <audio ref={song} src="/licensed/brilliant.mp3" onEnded={finish}
          onTimeUpdate={event=>{if(event.currentTarget.currentTime>=40) done.current()}}/>
      </>}
    <button type="button" onClick={finish}>Skip</button>
  </div>
}
