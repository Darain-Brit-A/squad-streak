import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// A backstop if a script injection ever got in: only our own code runs, and data only goes to Supabase.
// Built site only; the dev server needs inline scripts. 'wasm-unsafe-eval' is for the demo database.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob: https://*.supabase.co wss://*.supabase.co",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')

export default defineConfig({
  base: './',
  plugins: [react(), {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' }],
  }],
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
})
