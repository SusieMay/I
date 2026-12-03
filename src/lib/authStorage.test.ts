import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authStorage, isRemembered, setRemembered } from './authStorage'

/** Prosty magazyn w pamięci – niezależny od wersji Node/jsdom (Node ≥ 25 ma własny, przesłaniający localStorage). */
class MemoryStorage {
  private data = new Map<string, string>()
  getItem(key: string) {
    return this.data.has(key) ? (this.data.get(key) as string) : null
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value))
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
  clear() {
    this.data.clear()
  }
}

describe('authStorage', () => {
  let local: MemoryStorage
  let session: MemoryStorage

  beforeEach(() => {
    local = new MemoryStorage()
    session = new MemoryStorage()
    vi.stubGlobal('localStorage', local)
    vi.stubGlobal('sessionStorage', session)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('domyślnie trzyma sesję tylko w sessionStorage', () => {
    authStorage.setItem('k', 'token')
    expect(session.getItem('k')).toBe('token')
    expect(local.getItem('k')).toBeNull()
    expect(authStorage.getItem('k')).toBe('token')
  })

  it('po zaznaczeniu „Zapamiętaj sesję” zapisuje w localStorage i czyści sessionStorage', () => {
    session.setItem('k', 'stary')
    setRemembered(true)
    expect(isRemembered()).toBe(true)
    authStorage.setItem('k', 'nowy')
    expect(local.getItem('k')).toBe('nowy')
    expect(session.getItem('k')).toBeNull()
  })

  it('removeItem usuwa token z obu magazynów', () => {
    local.setItem('k', 'a')
    session.setItem('k', 'b')
    authStorage.removeItem('k')
    expect(local.getItem('k')).toBeNull()
    expect(session.getItem('k')).toBeNull()
    expect(authStorage.getItem('k')).toBeNull()
  })

  it('setRemembered(false) kasuje flagę', () => {
    setRemembered(true)
    setRemembered(false)
    expect(isRemembered()).toBe(false)
  })
})
