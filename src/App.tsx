import { useState, useEffect, useCallback, useRef } from 'react'
import type { Session } from '@supabase/supabase-js'
import Auth from './components/Auth'
import Dashboard from './components/Dashboard'
import { IconSprite } from './components/Win95'
import { supabase } from './lib/supabase'
import { isRemembered, setRemembered } from './lib/authStorage'
import { inFrame, reportActivity, requestParentLogout, requestSso } from './lib/sso'

/** Po tylu ms bez aktywności użytkownik jest wylogowywany (chyba że zaznaczył „Zapamiętaj sesję”). */
const IDLE_MS = 15 * 60 * 1000
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | undefined>()
  const lastActivity = useRef(Date.now())

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { data } = await supabase.auth.getSession()
      let current = data.session
      if (!current) {
        // W pulpicie „A” najpierw odtwórz sesję z tokenów; hasło jest fallbackiem.
        const creds = await requestSso()
        if (creds) {
          setRemembered(false)
          if (creds.accessToken && creds.refreshToken) {
            const result = await supabase.auth.setSession({
              access_token: creds.accessToken,
              refresh_token: creds.refreshToken,
            })
            current = result.data.session
            if (result.error) {
              setNotice('Automatyczne logowanie z pulpitu nie powiodło się – zaloguj się kontem inwestycyjnym.')
            }
          } else if (creds.email && creds.password) {
            const result = await supabase.auth.signInWithPassword({ email: creds.email, password: creds.password })
            current = result.data.session
            if (result.error) {
              setNotice('Automatyczne logowanie z pulpitu nie powiodło się – zaloguj się kontem inwestycyjnym.')
            }
          }
        }
      }
      if (cancelled) return
      setSession(current)
      setLoading(false)
    })()

    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
      if (newSession) setNotice(undefined)
    })

    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [])

  const signOut = useCallback(async (reason?: string) => {
    // Wylogowanie zawsze kasuje też „zapamiętanie” – kolejne logowanie wymaga świadomego wyboru.
    setRemembered(false)
    setNotice(reason)
    requestParentLogout() // pulpit wyloguje też pozostałe aplikacje
    await supabase.auth.signOut()
  }, [])

  // Wylogowanie po bezczynności (tylko dla sesji niezapamiętanych).
  const signedIn = Boolean(session)
  useEffect(() => {
    if (!signedIn) return
    // W ramce bezczynność liczy pulpit – tu tylko zgłaszamy aktywność.
    if (inFrame) {
      const report = () => reportActivity()
      ACTIVITY_EVENTS.forEach((type) => window.addEventListener(type, report, { passive: true }))
      return () => ACTIVITY_EVENTS.forEach((type) => window.removeEventListener(type, report))
    }
    if (isRemembered()) return
    lastActivity.current = Date.now()
    const onActivity = () => {
      lastActivity.current = Date.now()
    }
    ACTIVITY_EVENTS.forEach((type) => window.addEventListener(type, onActivity, { passive: true }))
    const timer = setInterval(() => {
      if (Date.now() - lastActivity.current > IDLE_MS) {
        void signOut('Sesja została zakończona po 15 minutach bezczynności.')
      }
    }, 15000)
    return () => {
      clearInterval(timer)
      ACTIVITY_EVENTS.forEach((type) => window.removeEventListener(type, onActivity))
    }
  }, [signedIn, signOut])

  return (
    <>
      <IconSprite />
      {loading ? (
        <div className="desktop" id="desktop">
          <div className="boot" role="status" aria-live="polite">
            Ładowanie…
          </div>
        </div>
      ) : session ? (
        <Dashboard onLogout={() => signOut()} userEmail={session.user.email ?? null} />
      ) : (
        <Auth notice={notice} />
      )}
    </>
  )
}

export default App
