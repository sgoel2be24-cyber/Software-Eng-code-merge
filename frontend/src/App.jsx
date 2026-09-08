import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AppShell } from './components/AppShell.jsx'
import { SessionProvider, useSession } from './context/Session.jsx'
import { RecipientCollections } from './pages/RecipientCollections.jsx'
import { DonorNew } from './pages/DonorNew.jsx'
import { DonorDonations } from './pages/DonorDonations.jsx'
import { DonationDetail } from './pages/DonationDetail.jsx'
import { OfferInbox } from './pages/OfferInbox.jsx'
import { RecipientRegister } from './pages/RecipientRegister.jsx'

/**
 * The dashboard is the only screen that needs a charting library, and that
 * library is roughly two-thirds of the bundle. Loading it lazily keeps the
 * donor path — the one that has to work on a cheap phone on mobile data —
 * small. See the proposal's operational constraints.
 */
const AdminDashboard = lazy(() =>
  import('./pages/AdminDashboard.jsx').then((m) => ({ default: m.AdminDashboard }))
)

// Vite sets BASE_URL to "/" in development and to the repository subpath in a
// production build, so the router works in both without a second config knob.
const BASENAME = import.meta.env.BASE_URL.replace(/\/$/, '')

export function App() {
  return (
    <BrowserRouter basename={BASENAME}>
      <SessionProvider>
        <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="/donate" element={<DonorNew />} />
          <Route path="/donations" element={<DonorDonations />} />
          <Route path="/donations/:id" element={<DonationDetail />} />
          <Route path="/offers" element={<OfferInbox />} />
          <Route path="/collections" element={<RecipientCollections />} />
          <Route path="/register" element={<RecipientRegister />} />
          <Route path="/dashboard" element={
            <Suspense fallback={<div className="skeleton" style={{ height: 300 }} aria-busy="true" aria-label="Loading dashboard" />}>
              <AdminDashboard />
            </Suspense>
          } />
          <Route path="*" element={<NotFound />} />
        </Route>
        </Routes>
      </SessionProvider>
    </BrowserRouter>
  )
}

/** Each role lands on the screen it actually starts from. */
function Home() {
  const { session } = useSession()
  const to = { recipient: '/offers', admin: '/dashboard' }[session?.role] ?? '/donate'
  return <Navigate to={to} replace />
}

function NotFound() {
  return (
    <div className="empty">
      <h1>Page not found</h1>
      <p><a href="/">Back to the start</a></p>
    </div>
  )
}
