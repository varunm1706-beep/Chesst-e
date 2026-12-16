import { Badge } from './Badge'
import { Cinema } from './Cinema'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useNotes } from './notes'
import { Chess, type Square } from 'chess.js'
import { SQUARES, pieceImage, pieceName, uci, type Frame } from './chess'

type Props = { frame: Frame; fen: string; onMove?: (move: string) => void; preview?: string; rating?: string; black?: boolean; effect?: string; finish?: () => void }
type Gesture = { from: Square; x0: number; y0: number; active: boolean }

export function Board({ frame, fen, onMove, preview, rating, black=false, effect, finish }: Props) {
  const notes = useNotes(frame.fen, black)
  const squares = black ? [...SQUARES].reverse() : SQUARES
  const col = (s: Square) => squares.indexOf(s)%8
  const row = (s: Square) => Math.floor(squares.indexOf(s)/8)
  const destination = frame.last[1]
  const game = useMemo(() => new Chess(fen), [fen])
  const root = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const suppressClick = useRef(false)
  const [drag, setDrag] = useState<{ from: Square; x: number; y: number } | null>(null)
  const [focus, setFocus] = useState<Square>(preview?.slice(0, 2) as Square || 'e2')
  const [selected, setSelected] = useState<Square | null>(null)
  const [promotion, setPromotion] = useState<{ from: Square; to: Square; options: string[] } | null>(null)
  useEffect(()=>{
    setSelected(null)
    setPromotion(null)
    setDrag(null)
    gesture.current=null
  },[frame.fen])
  const legal = useMemo(() => onMove ? game.moves({ verbose: true }) : [], [game, !!onMove])
  const canStart = (square: Square) => legal.some(move => move.from === square)
  const targets = new Set(legal.filter(move => move.from === selected).map(move => move.to))
  const bySquare = new Map(frame.pieces.map(piece => [piece.square, piece]))
  const interactive = Boolean(onMove) && !effect

  function move(from: Square, to: Square) {
    const matching = legal.filter(move => move.from === from && move.to === to)
    if (matching.length === 0) return false
    if (matching.length > 1) {
      setPromotion({ from, to, options: matching.map(option => option.promotion!) })
    } else {
      onMove?.(uci(from, to, matching[0].promotion))
    }
    setSelected(null)
    return true
  }

  function select(square: Square) {
    if (suppressClick.current) {
      suppressClick.current = false
      return
    }
    setFocus(square)
    if (selected && move(selected, square)) return
    setSelected(canStart(square) && square !== selected ? square : null)
  }

  function pointerDown(event: PointerEvent, square: Square) {
    suppressClick.current = false
    if (!event.isPrimary || event.button !== 0 || !canStart(square)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current = { from: square, x0: event.clientX, y0: event.clientY, active: false }
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current
    if (!current || !event.isPrimary) return
    if (!current.active && Math.hypot(event.clientX - current.x0, event.clientY - current.y0) < 3) return
    if (!current.active) {
      current.active = true
      event.currentTarget.setPointerCapture(event.pointerId)
      setSelected(current.from)
    }
    const rect = event.currentTarget.getBoundingClientRect()
    setDrag({ from: current.from, x: (event.clientX - rect.left) / rect.width * 100, y: (event.clientY - rect.top) / rect.height * 100 })
  }

  function pointerUp(event: PointerEvent) {
    const current = gesture.current
    gesture.current = null
    setDrag(null)
    if (!current?.active || !root.current) return
    suppressClick.current = true
    const rect = root.current.getBoundingClientRect()
    const x = Math.floor((event.clientX - rect.left) / rect.width * 8)
    const y = Math.floor((event.clientY - rect.top) / rect.height * 8)
    if (x >= 0 && x < 8 && y >= 0 && y < 8) move(current.from, squares[y * 8 + x])
  }

  function key(event: KeyboardEvent, square: Square) {
    const shifts: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const shift = shifts[event.key]
    if (!shift) return
    event.preventDefault()
    event.stopPropagation()
    const x = Math.max(0, Math.min(7, col(square) + shift[0]))
    const y = Math.max(0, Math.min(7, row(square) + shift[1]))
    const next = squares[y * 8 + x]
    setFocus(next)
    root.current?.querySelector<HTMLButtonElement>(`[data-square="${next}"]`)?.focus()
  }

  return (
    <div className="board-stage">
    <div data-effect={effect || undefined} inert={!!effect}
      className={`board ${interactive ? 'board--interactive' : ''}`}
      role="group" aria-label="Chessboard" ref={root}
      onContextMenu={event => event.preventDefault()}
      onPointerDownCapture={promotion ? undefined : notes.down}
      onPointerMove={event => { if (interactive) pointerMove(event) }}
      onPointerUp={event => { notes.up(event); if (interactive) pointerUp(event) }}
      onPointerCancel={() => { notes.cancel(); gesture.current = null; setDrag(null); setSelected(null) }}
      onLostPointerCapture={notes.cancel}
      onPointerLeave={interactive ? () => { if (!gesture.current?.active) gesture.current = null } : undefined}
    >
      {squares.map(square => {
        const x = col(square)
        const y = row(square)
        const piece = bySquare.get(square)
        const label = piece ? `${square}, ${pieceName(piece.color, piece.type)}` : `${square}, empty`
        const className = [
          'board-square', (x + y) % 2 ? 'board-square--dark' : 'board-square--light',
          frame.last.includes(square) ? 'board-square--last' : '', selected === square ? 'board-square--selected' : '',
          frame.check === square ? 'board-square--check' : '', targets.has(square) ? (piece || legal.some(m=>m.from===selected && m.to===square && m.isEnPassant()) ? 'board-square--capture' : 'board-square--target') : '',
        ].join(' ')
        const notation = <>{x === 0 && <span className="rank">{square[1]}</span>}{y === 7 && <span className="file">{square[0]}</span>}</>
        const distance = destination ? Math.hypot(col(destination)-x,row(destination)-y) : 0
        const wave = effect && <i className="wave" style={{animationDelay: (effect==='Brilliant' ? distance : 10-distance)*44+'ms'}}/>
        const end = frame.mate && piece?.type==='k' && <span className="king-end" data-lost={frame.check===square}>{frame.check===square ? 'Mate' : 'Winner'}</span>
        return interactive ? <button
          key={square} type="button" aria-label={label} aria-pressed={selected === square}
          data-square={square} tabIndex={focus === square ? 0 : -1} className={className}
          onPointerDown={event => pointerDown(event, square)} onClick={() => select(square)}
          onKeyDown={event => key(event, square)}
        >{notation}{wave}{end}</button> : <div key={square} data-square={square} className={className} aria-label={label} role="img">{notation}{wave}{end}</div>
      })}
      {frame.pieces.map(piece => {
        const floating = drag?.from === piece.square
        const x = floating ? drag.x - 6.25 : col(piece.square) * 12.5
        const y = floating ? drag.y - 6.25 : row(piece.square) * 12.5
        return <img key={piece.id} className={`board-piece ${floating ? 'board-piece--drag' : ''}`} alt="" draggable={false}
          data-focus={Boolean(effect && piece.square===destination)} src={pieceImage(piece.color, piece.type)} style={{ transform: `translate3d(${x*8}%, ${y*8}%, 0)` }} />
      })}
      {notes.overlay}
      {rating && destination && <Badge label={rating} style={{
        left: Math.min(96.5, (col(destination)+.91)*12.5)+'%',
        top: Math.max(3.5, (row(destination)+.1)*12.5)+'%',
      }}/>}
      {interactive && promotion && <div className="promotion" role="group" aria-label="Choose a promotion piece">
        {promotion.options.map(option =>
          <button type="button" key={option} aria-label={`Promote to ${pieceName(game.turn(), option)}`} onClick={() => {
            onMove?.(uci(promotion.from, promotion.to, option)); setPromotion(null)
          }}><img src={pieceImage(game.turn(), option)} alt="" /></button>,
        )}
        <button type="button" onClick={() => setPromotion(null)}>Cancel</button>
      </div>}
    </div>
    {effect && finish && <Cinema black={black} label={effect} frame={frame} finish={finish}/>}
    </div>
  )
}
