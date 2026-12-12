import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Chess, type Square } from 'chess.js'
import { FILES, SQUARES, pieceImage, pieceName, uci, type Frame } from './chess'

type Props = { frame: Frame; fen: string; onMove?: (move: string) => void; preview?: string }
type Gesture = { from: Square; x0: number; y0: number; active: boolean }
const col = (square: Square) => FILES.indexOf(square[0])
const row = (square: Square) => 8 - Number(square[1])

export function Board({ frame, fen, onMove, preview }: Props) {
  const game = useMemo(() => new Chess(fen), [fen])
  const root = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const suppressClick = useRef(false)
  const [drag, setDrag] = useState<{ from: Square; x: number; y: number } | null>(null)
  const [focus, setFocus] = useState<Square>(preview?.slice(0, 2) as Square || 'e2')
  const [selected, setSelected] = useState<Square | null>(null)
  const [promotion, setPromotion] = useState<{ from: Square; to: Square; options: string[] } | null>(null)
  const legal = game.moves({ verbose: true })
  const canStart = (square: Square) => legal.some(move => move.from === square)
  const targets = new Set(legal.filter(move => move.from === selected).map(move => move.to))
  const bySquare = new Map(frame.pieces.map(piece => [piece.square, piece]))
  const interactive = Boolean(onMove)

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
    gesture.current = { from: square, x0: event.clientX, y0: event.clientY, active: false }
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current
    if (!current || !event.isPrimary) return
    if (!current.active && Math.hypot(event.clientX - current.x0, event.clientY - current.y0) < 8) return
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
    if (x >= 0 && x < 8 && y >= 0 && y < 8) move(current.from, SQUARES[y * 8 + x])
  }

  function key(event: KeyboardEvent, square: Square) {
    const shifts: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const shift = shifts[event.key]
    if (!shift) return
    event.preventDefault()
    const x = Math.max(0, Math.min(7, col(square) + shift[0]))
    const y = Math.max(0, Math.min(7, row(square) + shift[1]))
    const next = SQUARES[y * 8 + x]
    setFocus(next)
    root.current?.querySelector<HTMLButtonElement>(`[data-square="${next}"]`)?.focus()
  }

  return (
    <div
      className={`board ${interactive ? 'board--interactive' : ''}`}
      role="group" aria-label="Chessboard" ref={root}
      onPointerMove={interactive ? pointerMove : undefined}
      onPointerUp={interactive ? pointerUp : undefined}
      onPointerCancel={interactive ? () => { gesture.current = null; setDrag(null); setSelected(null) } : undefined}
      onPointerLeave={interactive ? () => { if (!gesture.current?.active) gesture.current = null } : undefined}
    >
      {SQUARES.map(square => {
        const x = col(square)
        const y = row(square)
        const piece = bySquare.get(square)
        const label = piece ? `${square}, ${pieceName(piece.color, piece.type)}` : `${square}, empty`
        const className = [
          'board-square', (x + y) % 2 ? 'board-square--dark' : 'board-square--light',
          frame.last.includes(square) ? 'board-square--last' : '', selected === square ? 'board-square--selected' : '',
          frame.check === square ? 'board-square--check' : '', targets.has(square) ? (piece ? 'board-square--capture' : 'board-square--target') : '',
        ].join(' ')
        const notation = <>{x === 0 && <span className="rank">{8 - y}</span>}{y === 7 && <span className="file">{FILES[x]}</span>}</>
        return interactive ? <button
          key={square} type="button" aria-label={label} aria-pressed={selected === square}
          data-square={square} tabIndex={focus === square ? 0 : -1} className={className}
          onPointerDown={event => pointerDown(event, square)} onClick={() => select(square)}
          onKeyDown={event => key(event, square)}
        >{notation}</button> : <div key={square} className={className} aria-label={label} role="img">{notation}</div>
      })}
      {frame.pieces.map(piece => {
        const floating = drag?.from === piece.square
        const x = floating ? drag.x - 6.25 : col(piece.square) * 12.5
        const y = floating ? drag.y - 6.25 : row(piece.square) * 12.5
        return <img key={piece.id} className={`board-piece ${floating ? 'board-piece--drag' : ''}`} alt="" draggable={false}
          src={pieceImage(piece.color, piece.type)} style={{ left: `${x}%`, top: `${y}%` }} />
      })}
      {promotion && <div className="promotion" role="group" aria-label="Choose a promotion piece">
        {promotion.options.map(option =>
          <button type="button" key={option} aria-label={`Promote to ${pieceName(game.turn(), option)}`} onClick={() => {
            onMove?.(uci(promotion.from, promotion.to, option)); setPromotion(null)
          }}><img src={pieceImage(game.turn(), option)} alt="" /></button>,
        )}
        <button type="button" onClick={() => setPromotion(null)}>Cancel</button>
      </div>}
    </div>
  )
}
