import type { Daily, Guess, ModeId, Overview, Question, Result } from './contracts'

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

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

export async function request<T>(path: string, data: object = {}): Promise<T> {
  const response = await fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Chesstle': '1' },
    body: JSON.stringify(data), cache: 'no-store',
  })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The local game server returned an unexpected response.')
  }
  const result = await response.json()
  if (!response.ok) throw new ApiError(result.error || 'Request failed.', response.status)
  return result
}

export const api = {
  overview: () => request<Overview>('/api/overview'),
  daily: () => request<Daily>('/api/daily'),
  dailyAnswer: (id: string, guess: Guess) => request<Daily>('/api/daily/answer', { id, guess }),
  dailyNext: (id: string) => request<Daily>('/api/daily/next', { id }),
  practice: (mode: ModeId) => request<Question>('/api/practice', { mode }),
  practiceAnswer: (id: string, guess: Guess) => request<Result>('/api/practice/answer', { id, guess }),
  mate: (id: string, moves: string[]) => request<{line: string[]; status: string}>('/api/mate', {id, moves}),
}
