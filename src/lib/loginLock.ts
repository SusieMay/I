/**
 * Blokada przed zgadywaniem hasła z poziomu interfejsu: 10 nieudanych prób → 30 s przerwy,
 * każda kolejna blokada trwa dwa razy dłużej (maks. 15 min). Stan jest w localStorage,
 * więc odświeżenie strony go nie zeruje. Prawdziwy limit prób wymusza Supabase Auth po stronie serwera.
 */

const KEY = 'invest.lock'
export const MAX_FAILS = 10
const BASE_SECONDS = 30
const MAX_SECONDS = 15 * 60

interface LockState {
  fails?: number
  level?: number
  until?: number
}

function read(): LockState {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}') as LockState | null
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function write(state: LockState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* storage niedostępny */
  }
}

/** Czas końca blokady (ms od epoki) albo 0, gdy blokady nie ma. */
export function lockedUntil(): number {
  const until = read().until ?? 0
  return until > Date.now() ? until : 0
}

export function recordFailure(): void {
  const s = read()
  s.fails = (s.fails ?? 0) + 1
  if (s.fails >= MAX_FAILS) {
    s.level = (s.level ?? 0) + 1
    s.until = Date.now() + Math.min(BASE_SECONDS * 2 ** (s.level - 1), MAX_SECONDS) * 1000
    s.fails = 0
  }
  write(s)
}

export function clearFailures(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* storage niedostępny */
  }
}
