import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { isRemembered, setRemembered } from '../lib/authStorage'
import { clearFailures, lockedUntil as storedLockedUntil, recordFailure } from '../lib/loginLock'

const USER_KEY = 'invest.user'

function readUser() {
  try {
    return localStorage.getItem(USER_KEY) || ''
  } catch {
    return ''
  }
}

function writeUser(v: string) {
  try {
    if (v) localStorage.setItem(USER_KEY, v)
    else localStorage.removeItem(USER_KEY)
  } catch {
    /* storage niedostępny */
  }
}

interface AuthProps {
  /** Komunikat nad formularzem, np. o wygaśnięciu sesji po bezczynności. */
  notice?: string
}

/** Ekran logowania jak w agregatorze A: pełny teal + małe okno „Logowanie”. */
function Auth({ notice }: AuthProps) {
  const [email, setEmail] = useState(readUser)
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(isRemembered)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [lockedUntil, setLockedUntil] = useState(storedLockedUntil)
  const [now, setNow] = useState(Date.now())
  const emailRef = useRef<HTMLInputElement>(null)
  const passRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    (readUser() ? passRef.current : emailRef.current)?.focus()
  }, [])

  // Odliczanie blokady po zbyt wielu nieudanych próbach (ochrona przed zgadywaniem z poziomu UI;
  // właściwy limit prób wymusza Supabase Auth po stronie serwera).
  useEffect(() => {
    if (lockedUntil <= Date.now()) return
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [lockedUntil])

  const locked = lockedUntil > 0 && now < lockedUntil
  const secondsLeft = Math.max(0, Math.ceil((lockedUntil - now) / 1000))

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (loading) return
    const stillLocked = storedLockedUntil()
    if (stillLocked > Date.now()) {
      setLockedUntil(stillLocked)
      setError(`Zbyt wiele nieudanych prób. Spróbuj za ${Math.ceil((stillLocked - Date.now()) / 1000)} s.`)
      return
    }
    if (!email.trim()) return setError('Podaj adres e-mail.')
    if (!password) return setError('Wpisz hasło.')

    setLoading(true)
    setError('')
    // Opcja musi być zapisana PRZED logowaniem – od niej zależy, gdzie trafi token sesji.
    setRemembered(remember)
    writeUser(email.trim())
    const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (authError) {
      recordFailure()
      const until = storedLockedUntil()
      if (until) {
        setLockedUntil(until)
        setNow(Date.now())
      }
      // Jeden, ogólny komunikat – nie zdradza, czy konto istnieje.
      setError('Nieprawidłowy e-mail lub hasło.')
      setPassword('')
      passRef.current?.focus()
    } else {
      clearFailures()
    }
    setLoading(false)
  }

  return (
    <div className="login-screen" id="login-screen">
      <section className={`window dialog active${loading ? ' busy' : ''}`} role="dialog" aria-modal="true" aria-labelledby="login-title">
        <div className="title-bar">
          <div className="title-bar-text" id="login-title">
            Logowanie
          </div>
        </div>
        <form className={`window-body login-form${loading ? ' busy' : ''}`} onSubmit={handleSubmit} noValidate autoComplete="on">
          {notice ? <p className="login-notice">{notice}</p> : null}
          <label htmlFor="login-user">Użytkownik:</label>
          <input
            ref={emailRef}
            id="login-user"
            type="email"
            name="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            spellCheck={false}
            maxLength={254}
          />
          <label htmlFor="login-pass">Hasło:</label>
          <input
            ref={passRef}
            id="login-pass"
            type="password"
            name="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            maxLength={256}
          />
          <label className="checkbox">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Zapamiętaj hasło
          </label>
          {error ? (
            <p className="dialog-error" role="alert">
              {error}
            </p>
          ) : null}
          {locked ? <p className="login-notice">Logowanie wstrzymane na {secondsLeft} s.</p> : null}
          <div className="login-actions">
            <button type="submit" className="primary" disabled={loading || locked}>
              {loading ? 'Logowanie…' : 'Zaloguj'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

export default Auth
