import { NavLink, Outlet } from 'react-router-dom'
import { NotificationBell } from './NotificationBell.jsx'
import { api, apiMode } from '../api/client.js'
import { useApi } from '../hooks/useApi.js'
import { useSession, ROLES } from '../context/Session.jsx'

const ICONS = {
  plus: 'M12 5v14M5 12h14',
  list: 'M4 6h16M4 12h16M4 18h10',
  inbox: 'M4 4h16v12H7l-3 3V4z',
  box: 'M3 8l9-4 9 4v8l-9 4-9-4z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
}

/** Each role gets only the screens that belong to it. */
const TABS_BY_ROLE = {
  donor: [
    { to: '/donate', label: 'Donate', icon: ICONS.plus },
    { to: '/donations', label: 'My donations', icon: ICONS.list },
  ],
  recipient: [
    { to: '/offers', label: 'Offers', icon: ICONS.inbox },
    { to: '/collections', label: 'Collections', icon: ICONS.box },
  ],
  admin: [
    { to: '/dashboard', label: 'Impact', icon: ICONS.chart },
    { to: '/donations', label: 'All donations', icon: ICONS.list },
  ],
}

export function AppShell() {
  const { session, switchRole } = useSession()
  const tabs = TABS_BY_ROLE[session?.role] ?? TABS_BY_ROLE.donor

  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true">FB</span>
          FoodBridge
        </span>

        {apiMode === 'mock' && <RoleSwitcher session={session} switchRole={switchRole} />}

        <NotificationBell />
      </header>

      <nav className="tabs" aria-label="Main">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} className="tab">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={t.icon} />
            </svg>
            {t.label}
          </NavLink>
        ))}
      </nav>

      <main className="main"><Outlet /></main>
    </div>
  )
}

/**
 * Development affordance: view the app as any role, and as any registered
 * organisation. Lets one browser walk both sides of a handover, which is the
 * only way to exercise the pickup-code exchange without two accounts.
 *
 * Present only in mock mode. Under real authentication the role and the
 * organisation both arrive with the token and are not settable here.
 */
function RoleSwitcher({ session, switchRole }) {
  const { data } = useApi(() => api.listRecipients(), [], session?.role === 'recipient')
  const orgs = data?.items ?? []

  return (
    <div className="role-switch" title="Development only — role and organisation come from the auth token in production">
      <span className="role-switch-label">Viewing as</span>
      <select value={session?.role ?? 'donor'} onChange={(e) => switchRole(e.target.value)}
        aria-label="Switch role (development only)">
        {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
      </select>
      {session?.role === 'recipient' && orgs.length > 0 && (
        <select value={session.recipient_id} onChange={(e) => switchRole('recipient', e.target.value)}
          aria-label="Switch organisation (development only)">
          {orgs.map((o) => <option key={o.id} value={o.id}>{o.org_name}</option>)}
        </select>
      )}
    </div>
  )
}
