import { useSyncExternalStore } from 'react'
import { readLocal, writeLocal } from './api'
import type { Frame } from './chess'

const defaults = { mute: false, moves: .95, effects: .65, music: .5, cinema: true,
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches }
const storage = 'chesstle.preferences'
export type Settings = typeof defaults
let prefs = { ...defaults, ...readLocal<Partial<Settings>>(storage, {}) }
const listeners = new Set<() => void>()
export function useSettings() {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => prefs)
}
export function change(delta: Partial<Settings>) {
  prefs = { ...prefs, ...delta }
  if (prefs.mute) stopAudio()
  writeLocal(storage, prefs)
  listeners.forEach(fn => fn())
}

const files = { promote: 'promote.mp3', end: 'game-end.webm', check: 'move-check.mp3',
  castle: 'castle.mp3', capture: 'capture.mp3', move: 'move-self.mp3' }
type EventName = keyof typeof files
export const references = Object.fromEntries(Object.entries(files).map(([name,file]) => [name,
  'https://images.chesscomfiles.com/chess-themes/sounds/' + (file.endsWith('webm') ? '_WEBM_' : '_MP3_') + '/default/' + file]))
const tones: Record<EventName, number[]> = {
  move: [320], capture: [190,130], check: [510,720], promote: [392,494,784],
  castle: [245,330], end: [392,494,587,784],
}
let context: AudioContext | undefined
let silent = false
let loaded = false
const media = new Map<EventName, AudioBuffer>()
const active = new Set<AudioScheduledSourceNode>()
export function unlock() {
  if (prefs.mute || !window.AudioContext) return
  context ??= new AudioContext()
  const ctx = context
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  if (!loaded && import.meta.env.VITE_LICENSED_MOVES === '1') {
    loaded = true
    for (const event of Object.keys(files) as EventName[]) {
      void fetch('/licensed/' + files[event]).then(r => {
        if (!r.ok) throw Error()
        return r.arrayBuffer()
      }).then(bytes => ctx.decodeAudioData(bytes)).then(buffer => media.set(event,buffer))
        .catch(() => console.warn('Using original Chesstle sound for', event))
    }
  }
}

export function stopAudio() {
  active.forEach(source => { source.stop(); source.disconnect() })
  active.clear()
}
export function hush(value: boolean) {
  silent = value
  if (value) stopAudio()
}
function track(source: AudioScheduledSourceNode) {
  active.add(source)
  source.onended = () => { source.disconnect(); active.delete(source) }
}
function chord(notes: number[], volume: number, spacing=.075, delay=0) {
  const ctx = context
  if (!ctx || ctx.state !== 'running' || prefs.mute || !volume || silent) return
  notes.forEach((frequency, i) => {
    const start = ctx.currentTime + i*spacing + delay
    const node = ctx.createOscillator()
    const gain = ctx.createGain()
    node.type = 'triangle'
    node.frequency.value = frequency
    gain.gain.setValueAtTime(.0001,start)
    gain.gain.exponentialRampToValueAtTime(.2*volume,start+.006)
    gain.gain.exponentialRampToValueAtTime(.0001,start+.19)
    node.connect(gain).connect(ctx.destination)
    track(node)
    node.start(start)
    node.stop(start+.2)
  })
}
export function playMove(frame: Frame) {
  const san = frame.san
  if (!san || prefs.mute || silent || !prefs.moves || !context || context.state !== 'running') return
  const name = frame.mate ? 'end' : san.includes('=') ? 'promote' : frame.check ? 'check'
    : san.startsWith('O-O') ? 'castle' : san.includes('x') ? 'capture' : 'move'
  stopAudio()
  const buffer = media.get(name)
  if (!buffer) return chord(tones[name],prefs.moves*2.6,.056)
  const source = context.createBufferSource()
  const gain = context.createGain()
  gain.gain.value = prefs.moves*1.45
  source.buffer = buffer
  source.connect(gain).connect(context.destination)
  track(source)
  source.start()
}
export function cue(name: 'select'|'submit'|'score'|'milestone'|'final', value=0) {
  const scale = [330,415,494,659,831,988,1319]
  if (name === 'select') chord([440],prefs.effects*.35)
  if (name === 'submit') chord([294,392],prefs.effects,.055)
  if (name === 'score') {
    chord(value===100 ? scale : value>=75 ? scale.slice(0,4) : value>=40 ? [330,415,494] : [294,220],
      prefs.effects,.065,.1)
  }
  if (name === 'milestone') chord([scale[value],scale[value+1]],prefs.effects,.045)
  if (name === 'final') chord(value===600 ? scale : [392,494,587,784],prefs.effects)
}


export function uiSound(event: MouseEvent) {
  if (!(event.target instanceof Element)) return
  const target = event.target.closest('a,button,input[type=checkbox]')
  if (!target || target.matches(':disabled,.study,.choices button,.board-square,.submit-button')) return
  unlock()
  if (target.matches('.mode-list a,.play-actions a')) {
    chord([523,784],prefs.effects*.7,.048)
  } else if (target.matches('.back-link,.brand,[aria-label^="Close"]')) {
    chord([659,440],prefs.effects*.5,.04)
  } else if (target.matches('.replay-buttons button')) {
    chord([330],prefs.effects*.48)
  } else {
    chord([620,930],prefs.effects*.42,.025)
  }
}
