import modes from '../shared/modes.json'
import scoring from '../shared/scoring.json'

export type ModeId = 'evaluation' | 'elo' | 'mate' | 'hunter' | 'opening' | 'judge'
export type Mode = { id: ModeId; name: string; short: string; piece: string; blurb: string; prompt: string; help: string }
export const MODES = modes as Mode[]
export const MODE = Object.fromEntries(MODES.map(mode => [mode.id, mode])) as Record<ModeId, Mode>
export const SCORING = scoring
export const CLASSIFICATIONS = Object.keys(scoring.similar)
export const DAILY_MAX = modes.length * scoring.maxRound

type BaseQuestion<T extends ModeId> = { id: string; mode: T; fen: string; cycleReset?: boolean }
export type Question =
  | BaseQuestion<'evaluation'>
  | (BaseQuestion<'elo'> & { moves: string[]; winner: 'White' | 'Black'; timeControl: string })
  | (BaseQuestion<'mate'> & { matingSide: 'White' | 'Black' })
  | (BaseQuestion<'hunter'> & { target: string })
  | (BaseQuestion<'opening'> & { missing: string[]; options: { id: string; name: string; aliases?: string[] }[] })
  | (BaseQuestion<'judge'> & { played: string })

export type Evaluation = { cp: number | null; mate: number | null }
export type Guess = string | number
export type Result = {
  points: number; mode: ModeId; correct: boolean; guess: Guess; answer: Guess
  explanation: string; line?: string[]; alternative?: string[]
  bestMove?: string; playedClass?: string; ratings?: string[]; aliases?: string[]
  before?: Evaluation; after?: Evaluation
  whitePlayer?: string; blackPlayer?: string; whiteRating?: number; blackRating?: number; outcome?: string
  source?: { name: string; url: string | null; eco?: string; game?: string; ply?: number }
}
export type Daily = {
  date: string; version: string; round: number
  results: Result[]; complete: boolean; question: Question | null
}
export type Overview = Daily & { last: { date: string; score: number } | null }
export type Practice = { seen: string[]; question: Question | null; result: Result | null; rounds: number; points: number; best: number }
