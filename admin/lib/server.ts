import { supabase, SUPABASE_URL } from '@/lib/supabase'

const SERVER_URL = `${SUPABASE_URL}/functions/v1/make-server-eb0bde5e`

export class ServerError extends Error {
  constructor(path: string, readonly status: number) {
    super(`${path} failed (${status})`)
  }
}

export async function callServer(path: string, init?: { method: string; body?: unknown }) {
  const { data: { session } } = await supabase.auth.getSession()
  const response = await fetch(`${SERVER_URL}${path}`, {
    method: init?.method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    body: init && JSON.stringify(init.body),
  })
  if (!response.ok) throw new ServerError(path, response.status)
  return response.json()
}
