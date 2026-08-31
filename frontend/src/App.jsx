import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AppShell } from './components/AppShell.jsx'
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

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/donate" replace />} />
          <Route path="/donate" element={<DonorNew />} />
          <Route path="/donations" element={<DonorDonations />} />
          <Route path="/donations/:id" element={<DonationDetail />} />
          <Route path="/offers" element={<OfferInbox />} />
          <Route path="/register" element={<RecipientRegister />} />
          <Route path="/dashboard" element={
            <Suspense fallback={<div className="skeleton" style={{ height: 300 }} aria-busy="true" aria-label="Loading dashboard" />}>
              <AdminDashboard />
            </Suspense>
          } />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

function NotFound() {
  return (
    <div className="empty">
      <h1>Page not found</h1>
      <p><a href="/donate">Go to the donation form</a></p>
    </div>
  )
}
