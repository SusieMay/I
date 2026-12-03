/**
 * Magazyn sesji Supabase zależny od opcji „Zapamiętaj sesję”.
 *
 * - domyślnie sesja żyje w sessionStorage (znika razem z kartą),
 * - po zaznaczeniu opcji trafia do localStorage (przeżywa restart przeglądarki),
 * - gdy przeglądarka blokuje storage (tryb prywatny) – tylko pamięć procesu.
 *
 * Token dostępowy jest i tak ograniczony przez RLS po stronie bazy; to jedynie
 * ogranicza, jak długo leży na dysku.
 */

const REMEMBER_KEY = 'invest.remember'
export const AUTH_STORAGE_KEY = 'invest.auth'

const memoryStore = new Map<string, string>()

export function isRemembered(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) === '1'
  } catch {
    return false
  }
}

export function setRemembered(on: boolean): void {
  try {
    if (on) localStorage.setItem(REMEMBER_KEY, '1')
    else localStorage.removeItem(REMEMBER_KEY)
  } catch {
    /* tryb prywatny – ignorujemy */
  }
}

export const authStorage = {
  getItem(key: string): string | null {
    try {
      return sessionStorage.getItem(key) ?? localStorage.getItem(key)
    } catch {
      return memoryStore.get(key) ?? null
    }
  },
  setItem(key: string, value: string): void {
    try {
      const [keep, drop] = isRemembered() ? [localStorage, sessionStorage] : [sessionStorage, localStorage]
      keep.setItem(key, value)
      drop.removeItem(key)
    } catch {
      memoryStore.set(key, value)
    }
  },
  removeItem(key: string): void {
    try {
      sessionStorage.removeItem(key)
      localStorage.removeItem(key)
    } catch {
      /* j.w. */
    }
    memoryStore.delete(key)
  },
}
