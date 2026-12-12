import { Chess, type Square } from 'chess.js'
import type { Evaluation, ModeId } from './contracts'

export const FILES = 'abcdefgh'
export const SQUARES = Array.from({ length: 64 }, (_, index) =>
  `${FILES[index % 8]}${8 - Math.floor(index / 8)}` as Square,
)
const NAMES: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' }
export const side = (turn: string) => turn === 'w' ? 'White' : 'Black'
export const pieceName = (color: string, type: string) => `${side(color)} ${NAMES[type]}`
export const pieceImage = (color: string, type: string) => `/pieces/${color}${type.toUpperCase()}.svg`
export const turnName = (fen: string) => side(fen.split(' ')[1])
export const uci = (from: string, to: string, promotion = '') => from + to + promotion

export type Piece = { id: string; color: string; type: string; square: Square }
export type Frame = { pieces: Piece[]; last: Square[]; san?: string; check?: Square }

function makeFrame(chess: Chess, ids: Map<Square, string>, last: Square[], san?: string): Frame {
  const pieces = chess.board().flat().flatMap(piece => piece && ids.has(piece.square) ?
    [{ id: ids.get(piece.square)!, color: piece.color, type: piece.type, square: piece.square }] : [],
  )
  return {
    pieces, last, san,
    check: chess.isCheck() ? pieces.find(piece => piece.type === 'k' && piece.color === chess.turn())?.square : undefined,
  }
}

export function makeFrames(fen: string, moves: string[] = [], missing: string[] = []) {
  const chess = new Chess(fen)
  const ids = new Map<Square, string>()
  for (const piece of chess.board().flat()) if (piece) ids.set(piece.square, piece.square)
  const frames = [makeFrame(chess, ids, [])]
  if (missing.length) frames[0].pieces = frames[0].pieces.filter(piece => !missing.includes(piece.square))
  for (const uci of moves) {
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    const id = ids.get(move.from)!
    ids.delete(move.from)
    ids.set(move.to, id)
    if (move.isEnPassant()) ids.delete((move.to[0] + move.from[1]) as Square)
    if (move.isKingsideCastle() || move.isQueensideCastle()) {
      const rank = move.from[1]
      const from = ((move.isKingsideCastle() ? 'h' : 'a') + rank) as Square
      const to = ((move.isKingsideCastle() ? 'f' : 'd') + rank) as Square
      ids.set(to, ids.get(from)!)
      ids.delete(from)
    }
    frames.push(makeFrame(chess, ids, [move.from, move.to], move.san))
  }
  return frames
}

export const evaluationLabel = (value: number) =>
  `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}`

export function formatGuess(mode: ModeId, value: string | number) {
  if (mode === 'evaluation' && typeof value === 'number') return evaluationLabel(value)
  if (mode === 'mate' && typeof value === 'number') return `Mate in ${value}`
  return String(value)
}

export function formatEval(value: Evaluation) {
  if (value.mate !== null) return `M${value.mate > 0 ? '+' : '−'}${Math.abs(value.mate)}`
  return value.cp === null ? '—' : evaluationLabel(value.cp / 100)
}

export function timeControl(time: string) {
  const [seconds, increment] = time.split('+').map(Number)
  const base = seconds % 60 ? `${seconds}s` : `${seconds / 60} min`
  return increment ? `${base} + ${increment}s` : base
}
