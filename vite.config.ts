import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Domyślny projekt Supabase – musi zgadzać się z fallbackiem w src/lib/supabase.ts.
const DEFAULT_SUPABASE_URL = 'https://swrpjlcnkrkzbwrmezwf.supabase.co'

// Zewnętrzne API wołane z przeglądarki (kursy walut). Dodając nowe, uzupełnij też tę listę,
// inaczej CSP je zablokuje.
const EXTERNAL_CONNECT = ['https://open.er-api.com', 'https://api.frankfurter.app']

/**
 * Wstrzykuje Content-Security-Policy do zbudowanego index.html.
 * GitHub Pages nie pozwala ustawiać nagłówków, więc używamy <meta>.
 * W trybie dev pomijamy: Vite wstrzykuje inline-skrypty HMR, które CSP by zablokowało.
 */
function cspPlugin(supabaseUrl: string): Plugin {
  return {
    name: 'invest-csp',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (ctx.server) return html
        const host = new URL(supabaseUrl).host
        const csp = [
          "default-src 'none'",
          "script-src 'self'",
          "style-src 'self'",
          // React/recharts ustawiają style="" przez CSSOM i atrybuty SVG; elementy <style> nie są używane.
          "style-src-attr 'unsafe-inline'",
          "img-src 'self' data:",
          "font-src 'self'",
          `connect-src 'self' https://${host} wss://${host} ${EXTERNAL_CONNECT.join(' ')}`,
          "base-uri 'none'",
          "form-action 'none'",
          "object-src 'none'",
        ].join('; ')
        return html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`
        )
      },
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const supabaseUrl = env.VITE_SUPABASE_URL ?? DEFAULT_SUPABASE_URL
  return {
    plugins: [react(), cspPlugin(supabaseUrl)],
    base: process.env.VITE_BASE_PATH ?? '/',
    build: {
      // recharts to duży, ale współdzielony i leniwie ładowany chunk vendorowy —
      // podnosimy próg ostrzeżenia zamiast dublować go między chunkami wykresów.
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom'],
            recharts: ['recharts'],
            supabase: ['@supabase/supabase-js'],
          },
        },
      },
    },
  }
})
