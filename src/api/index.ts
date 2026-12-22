import type { Api } from './types'

declare global {
  interface Window { SQUAD_CONFIG?: { supabaseUrl?: string; supabaseKey?: string; vapidPublicKey?: string } }
}

export async function createApi(): Promise<Api> {
  const { supabaseUrl, supabaseKey } = window.SQUAD_CONFIG ?? {}
  // Each backend is loaded only when it is used.
  if (supabaseUrl && supabaseKey) return (await import('./supabase')).supabaseApi(supabaseUrl, supabaseKey)
  return (await import('./demo')).demoApi()
}
