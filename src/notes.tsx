import { useEffect, useState, type PointerEvent } from 'react'
import { SQUARES } from './chess'

type Mark = { from: number; to: number; color: string }

function indexAt(event: PointerEvent<HTMLDivElement>) {
  const rect = event.currentTarget.getBoundingClientRect()
  const x = Math.floor(8 * (event.clientX - rect.left) / rect.width)
  const y = Math.floor(8 * (event.clientY - rect.top) / rect.height)
  return x >= 0 && x < 8 && y >= 0 && y < 8 ? y * 8 + x : -1
}

function Shape({ from, to, color }: Mark) {
  const x = from % 8 + .5, y = Math.floor(from / 8) + .5
  const u = to % 8 + .5, v = Math.floor(to / 8) + .5
  if (from === to) return <rect x={x-.5} y={y-.5} width="1" height="1" fill={color} opacity=".55"/>
  const dx = Math.abs(x-u), dy = Math.abs(y-v)
  const knight = dx * dy === 2
  const a = knight && dx === 2 ? u : x
  const b = knight && dy === 2 ? v : y
  const angle = Math.atan2(v-b, u-a)
  const end = [u - .32*Math.cos(angle), v - .32*Math.sin(angle)]
  return <g opacity=".85" fill={color} data-arrow={SQUARES[from]+SQUARES[to]}>
    <path d={`M${x} ${y} L${a} ${b} L${end.join(' ')}`} fill="none" stroke={color} strokeWidth=".16" strokeLinejoin="round"/>
    <path transform={`translate(${u} ${v}) rotate(${angle*180/Math.PI})`} d="M.09 0 L-.36 -.25 V.25 Z"/>
  </g>
}

export function useNotes(drawing: boolean, position: string) {
  const [marks, setMarks] = useState<Mark[]>([])
  const [draft, setDraft] = useState<Mark | null>(null)
  useEffect(() => {
    setMarks([])
    setDraft(null)
  }, [position])
  function down(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (event.button !== 2 && event.button !== 0)) return
    if (!drawing && event.button === 0) {
      setMarks([])
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const from = indexAt(event)
    if (from < 0) return
    const color = event.ctrlKey ? '#ec3535' : event.altKey ? '#1885ff' : event.shiftKey ? '#16aa56'
      : '#ffab0a'
    setDraft({ from, to: from, color })
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!draft || !event.isPrimary) return
    const to = indexAt(event)
    if (to >= 0 && draft.to !== to) setDraft({ ...draft, to })
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    if (!draft || !event.isPrimary) return
    setDraft(null)
    const to = indexAt(event)
    if (to < 0) return
    const mark = { ...draft, to }
    if (mark.from === to && mark.color === '#ffab0a') mark.color = '#ec3535'
    const others = marks.filter(m => m.from !== draft.from || m.to !== to)
    setMarks(marks.some(m => m.from === draft.from && m.to === to && m.color === mark.color)
      ? others : [...others, mark])
  }
  return {
    down, move, up, cancel: () => setDraft(null),
    overlay: <svg className="annotations" viewBox="0 0 8 8" aria-hidden="true">
      {marks.map(mark => <Shape key={mark.from * 64 + mark.to} {...mark}/>)}
      {draft && <Shape {...draft}/>}
    </svg>,
  }
}
