import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api } from '../api/client.js'

/**
 * Who is using the app right now, and in what capacity.
 *
 * Nearly every screen behaves differently for a donor, a recipient organisation
 * and an administrator — which tabs exist, which actions a donation offers, and
 * even which fields the API returns. Reading that from one place keeps the rule
 * in a single file instead of scattered role checks.
 *
 * Until Person B's authentication is wired up, the session comes from the mock.
 * The role switcher in the header is a development affordance and is labelled as
 * one; in production the role arrives with the auth token and cannot be changed
 * from the client.
 */
const SessionContext = createContext(null)

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    api.getSession()
      .then((s) => alive && setSession(s))
      .catch(() => alive && setSession(null))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [])

  const switchRole = useCallback(async (role, recipientId) => {
    const next = await api.setSessionRole(role, recipientId)
    setSession(next)
  }, [])

  if (loading) return <div className="skeleton" style={{ height: 200, margin: 16 }} aria-busy="true" />

  return (
    <SessionContext.Provider value={{ session, switchRole }}>
      {children}
    </SessionContext.Provider>
  )
}

export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession must be used inside a SessionProvider')
  return ctx
}

export const ROLES = [
  { value: 'donor', label: 'Donor' },
  { value: 'recipient', label: 'Recipient' },
  { value: 'admin', label: 'Admin' },
]
