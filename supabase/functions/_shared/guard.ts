// Wspólna ochrona funkcji Edge (wdrażanych z --no-verify-jwt, bo przeglądarka
// wysyła preflight CORS bez nagłówka Authorization).
//
//  * CORS: tylko zaufane originy (domyślnie GitHub Pages właściciela + dev).
//    Własna lista: sekret ALLOWED_ORIGINS="https://a.example,https://b.example".
//  * Autoryzacja: wymagany ważny JWT ZALOGOWANEGO użytkownika. Sam klucz anon
//    (publiczny) jest tokenem bez `sub`, więc zostaje odrzucony.
//  * Wywołania z crona/serwera: nagłówek x-cron-secret zgodny z sekretem CRON_SECRET.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8'

const DEFAULT_ORIGINS = [
  'https://susiemay.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]

function allowedOrigins(): string[] {
  const fromEnv = Deno.env.get('ALLOWED_ORIGINS')
  if (!fromEnv) return DEFAULT_ORIGINS
  return fromEnv.split(',').map((s) => s.trim()).filter(Boolean)
}

export function corsHeadersFor(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') ?? ''
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin',
  }
  if (allowedOrigins().includes(origin)) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

export function jsonResponse(body: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

/** Porównanie w stałym czasie (sekret crona). */
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const x = enc.encode(a)
  const y = enc.encode(b)
  let diff = x.length ^ y.length
  const len = Math.max(x.length, y.length)
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

/**
 * Zwraca Response z błędem (401/403), gdy żądanie jest niedozwolone,
 * albo null, gdy można kontynuować.
 */
export async function requireUser(
  request: Request,
  cors: Record<string, string>,
): Promise<Response | null> {
  const origin = request.headers.get('Origin')
  if (origin && !allowedOrigins().includes(origin)) {
    return jsonResponse({ error: 'Forbidden origin' }, 403, cors)
  }

  const cronSecret = Deno.env.get('CRON_SECRET')
  const provided = request.headers.get('x-cron-secret')
  if (cronSecret && provided && safeEqual(provided, cronSecret)) return null

  const header = request.headers.get('Authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) return jsonResponse({ error: 'Unauthorized' }, 401, cors)

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return jsonResponse({ error: 'Server misconfigured' }, 500, cors)

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await admin.auth.getUser(token)
  if (error || !data?.user || data.user.is_anonymous) {
    return jsonResponse({ error: 'Unauthorized' }, 401, cors)
  }
  return null
}
