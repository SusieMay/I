/**
 * Jedno logowanie z pulpitu „A” (gdy aplikacja działa w ramce iframe).
 *
 * Pulpit odpowiada wyłącznie ramce, którą sam utworzył, i podaje dane tylko jej originowi.
 * Tu przyjmujemy odpowiedź wyłącznie od window.parent i tylko z dozwolonego originu.
 * Hasło nigdzie nie jest zapisywane.
 */

const PARENT_ORIGINS = ['https://susiemay.github.io', 'http://localhost', 'http://127.0.0.1']

export interface SsoCredentials {
  email?: string
  password?: string
  accessToken?: string
  refreshToken?: string
}

export const inFrame: boolean = (() => {
  try {
    return window.self !== window.top
  } catch {
    return true
  }
})()

function parentAllowed(origin: string): boolean {
  return PARENT_ORIGINS.some((o) => origin === o || origin.startsWith(`${o}:`))
}

function tellParent(type: string): void {
  if (!inFrame) return
  try {
    window.parent.postMessage({ type }, '*')
  } catch {
    /* brak rodzica */
  }
}

/** Prosi pulpit o dane logowania. Zwraca null, gdy ich nie ma, nie jesteśmy w ramce albo minął czas. */
export function requestSso(timeoutMs = 1500): Promise<SsoCredentials | null> {
  return new Promise((resolve) => {
    if (!inFrame) {
      resolve(null)
      return
    }
    let timer = 0
    const done = (value: SsoCredentials | null) => {
      window.clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve(value)
    }
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !parentAllowed(event.origin)) return
      const data = event.data as {
        type?: unknown
        email?: unknown
        password?: unknown
        accessToken?: unknown
        refreshToken?: unknown
      } | null
      if (!data || data.type !== 'a-sso') return
      if (typeof data.accessToken === 'string' && typeof data.refreshToken === 'string') {
        done({ accessToken: data.accessToken, refreshToken: data.refreshToken })
        return
      }
      const ok = typeof data.email === 'string' && typeof data.password === 'string' && data.email && data.password
      done(ok ? { email: data.email as string, password: data.password as string } : null)
    }
    window.addEventListener('message', onMessage)
    timer = window.setTimeout(() => done(null), timeoutMs)
    tellParent('a-sso-request')
  })
}

let lastReport = 0

/** Informuje pulpit o aktywności użytkownika (bezczynność liczy pulpit). */
export function reportActivity(): void {
  if (!inFrame || Date.now() - lastReport < 5000) return
  lastReport = Date.now()
  tellParent('a-activity')
}

/** Prosi pulpit o wylogowanie ze wszystkich aplikacji. */
export function requestParentLogout(): void {
  tellParent('a-logout-request')
}

/** Pulpit (Start → Odśwież dane) prosi o odświeżenie danych. Zwraca funkcję wyrejestrowującą. */
export function onParentRefresh(callback: () => void): () => void {
  if (!inFrame) return () => {}
  const handler = (event: MessageEvent) => {
    if (event.source !== window.parent || !parentAllowed(event.origin)) return
    const data = event.data as { type?: unknown } | null
    if (data && data.type === 'a-refresh') callback()
  }
  window.addEventListener('message', handler)
  return () => window.removeEventListener('message', handler)
}