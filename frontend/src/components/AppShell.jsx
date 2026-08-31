import { NavLink, Outlet } from 'react-router-dom'
import { NotificationBell } from './NotificationBell.jsx'
import { apiMode } from '../api/client.js'

const TABS = [
  { to: '/donate', label: 'Donate', icon: 'M12 5v14M5 12h14' },
  { to: '/donations', label: 'My donations', icon: 'M4 6h16M4 12h16M4 18h10' },
  { to: '/offers', label: 'Offers', icon: 'M4 4h16v12H7l-3 3V4z' },
  { to: '/dashboard', label: 'Impact', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
]

export function AppShell() {
  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true">FB</span>
          FoodBridge
        </span>
        {apiMode === 'mock' && <span className="mode-chip" title="Serving fixture data — no backend connected">mock data</span>}
        <NotificationBell />
      </header>

      <nav className="tabs" aria-label="Main">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} className="tab">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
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
