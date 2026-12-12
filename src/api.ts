import type { Daily, Guess, ModeId, Overview, Question, Result } from './contracts'

const playerKey = 'chesstle.player.v1'
let currentPlayer: string | undefined

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? JSON.parse(value) as T : fallback
  } catch {
    return fallback
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // The current session can still be played if storage is unavailable.
  }
}

function player() {
  if (currentPlayer) return currentPlayer
  currentPlayer = readLocal<string | null>(playerKey, null) || crypto.randomUUID()
  writeLocal(playerKey, currentPlayer)
  return currentPlayer
}

async function request<T>(path: string, data?: object): Promise<T> {
  const response = await fetch(path, data ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  } : undefined)
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The local game server returned an unexpected response.')
  }
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'The local game server could not complete that request.')
  return result
}

export const api = {
  overview: () => request<Overview>(`/api/overview?player=${player()}`),
  daily: () => request<Daily>(`/api/daily?player=${player()}`),
  dailyAnswer: (id: string, guess: Guess) => request<Daily>('/api/daily/answer', { player: player(), id, guess }),
  dailyNext: (id: string) => request<Daily>('/api/daily/next', { player: player(), id }),
  practice: (mode: ModeId, exclude: string[]) =>
    request<Question>(`/api/practice?mode=${mode}&exclude=${encodeURIComponent(exclude.join(','))}`),
  practiceAnswer: (id: string, guess: Guess) => request<Result>('/api/practice/answer', { id, guess }),
}
