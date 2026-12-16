import '@mantine/core/styles.css'
import '@mantine/dates/styles.css'
import '@mantine/notifications/styles.css'
import './styles.css'

import { MantineProvider, createTheme } from '@mantine/core'
import { ModalsProvider } from '@mantine/modals'
import { Notifications } from '@mantine/notifications'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router'
import { ApiError } from './api'
import { EnvironmentBanner } from './components/EnvironmentBanner'
import { AdminOnly, Home, OfficerOnly, RequireLogin } from './components/RouteGuards'
import { Loading } from './components/common'
import { ChangePasswordPage, ForgotPasswordPage, LoginPage, ResetPasswordPage } from './pages/AuthPages'
import { useMe } from './auth'
import { LandingPage, PublicPage } from './pages/LandingPage'

// Signed-in screens load after sign-in, so the landing and sign-in pages stay light.
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const Layout = lazy(() => import('./components/Layout').then(m => ({ default: m.Layout })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const ChangelogPage = lazy(() => import('./pages/ChangelogPage').then(m => ({ default: m.ChangelogPage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const LeavePage = lazy(() => import('./pages/LeavePage').then(m => ({ default: m.LeavePage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const MyOnCallPage = lazy(() => import('./pages/MyOnCallPage').then(m => ({ default: m.MyOnCallPage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const OverviewPage = lazy(() => import('./pages/OverviewPage').then(m => ({ default: m.OverviewPage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const RotaPage = lazy(() => import('./pages/RotaPage').then(m => ({ default: m.RotaPage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const TimetablePage = lazy(() => import('./pages/TimetablePage').then(m => ({ default: m.TimetablePage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const LeaveRequestsPage = lazy(() => import('./pages/LeaveRequestsPage').then(m => ({ default: m.LeaveRequestsPage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const PrivacyPage = lazy(() => import('./pages/PrivacyPage').then(m => ({ default: m.PrivacyPage })))
const HelpPage = lazy(() => import('./pages/HelpPage').then(m => ({ default: m.HelpPage })))

/** Help: in the app's layout when signed in, otherwise as a public page (the phone app and the landing page link here). */
function HelpRoute() {
  const me = useMe()
  // Wait for the first answer only: if the API is down, the guide still shows.
  if (me.isLoading && me.failureCount === 0) return <Loading />
  if (me.data && !me.data.mustChangePassword) return <Suspense fallback={<Loading />}><Layout /></Suspense>
  return <PublicPage><Outlet /></PublicPage>
}
// Admin screens are only needed by the admin, so they load on demand.
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const AdminPage = lazy(() => import('./pages/admin/AdminPage').then(m => ({ default: m.AdminPage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const ProfilePage = lazy(() => import('./pages/ProfilePage').then(m => ({ default: m.ProfilePage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const EtapPage = lazy(() => import('./pages/EtapPage').then(m => ({ default: m.EtapPage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const CaseLogPage = lazy(() => import('./pages/CasesPage').then(m => ({ default: m.CaseLogPage })))
// oxlint-disable-next-line react/only-export-components -- entry file, not hot-reloaded
const NewCasePage = lazy(() => import('./pages/CasesPage').then(m => ({ default: m.NewCasePage })))

// Clinical teal. Shade 7 is the default so white button text keeps 4.5:1 contrast.
const theme = createTheme({
  colors: {
    brand: ['#ecfeff', '#cffafe', '#a5f3fc', '#67e8f9', '#22d3ee', '#06b6d4', '#0891b2', '#0e7490', '#155e75', '#164e63'],
  },
  primaryColor: 'brand',
  primaryShade: 7,
  fontFamily: "'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif",
  // One step up from Mantine's defaults (12/14/16/18/20): most text uses xs and sm, which read too small.
  fontSizes: { xs: '13px', sm: '15px', md: '16px', lg: '18px', xl: '20px' },
  radius: { xs: '4px', sm: '6px', md: '8px', lg: '12px', xl: '16px' },
  defaultRadius: 'md',   // controls: 8px; Paper/Card: 12px
  headings: {
    fontWeight: '500',
    sizes: {
      h1: { fontSize: '32px', lineHeight: '1.25' },
      h2: { fontSize: '27px', lineHeight: '1.25' },
      h3: { fontSize: '21px', lineHeight: '1.3' },
      h4: { fontSize: '17px', lineHeight: '1.35' },
    },
  },
  components: {
    Paper: { defaultProps: { radius: 'lg' } },
    Card: { defaultProps: { radius: 'lg' } },
    // Mantine draws badges in tracked capitals; sentence case reads calmer and matches the rest of the app.
    Badge: { styles: { root: { textTransform: 'none', letterSpacing: 0, fontWeight: 500 } } },
  },
})

// A 401 anywhere means the session ended (logged out, disabled, password changed elsewhere): back to sign in.
const signedOut = (e: unknown) => {
  if (e instanceof ApiError && e.status === 401) queryClient.setQueryData(['me'], null)
}
const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: signedOut }),
  mutationCache: new MutationCache({
    onError: signedOut,
    // Any change (a swap, a rota edit, publishing, a rename) may show on the Timetable and Home's on-call cards.
    onSuccess: () => { for (const key of ['timetable', 'oncall-now']) queryClient.invalidateQueries({ queryKey: [key] }) },
  }),
  defaultOptions: { queries: { retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 1, refetchOnWindowFocus: false, staleTime: 60_000 } },   // as the app: back to a page within a minute, no refetch; changes invalidate
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="light">
      <EnvironmentBanner />
      <Notifications position="top-right" />
      <ModalsProvider>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            {/* Who may open what: see components/RouteGuards.tsx. */}
            <Routes>
              <Route index element={<LandingPage />} />
              <Route path="login" element={<LoginPage />} />
              <Route path="forgot-password" element={<ForgotPasswordPage />} />
              <Route path="reset-password" element={<ResetPasswordPage />} />
              <Route path="privacy" element={<Suspense fallback={<Loading />}><PrivacyPage /></Suspense>} />
              {/* Help is public: signed out it shows in the landing page's header and footer (the phone app links here). */}
              <Route path="help" element={<HelpRoute />}>
                <Route index element={<Suspense fallback={<Loading />}><HelpPage /></Suspense>} />
              </Route>
              <Route element={<RequireLogin />}>
                <Route path="account/password" element={<ChangePasswordPage />} />
                <Route element={<Suspense fallback={<Loading />}><Layout /></Suspense>}>
                  <Route path="home" element={<Home />} />
                  <Route path="hospitals" element={<Navigate to="/home" replace />} />
                  <Route path="overview" element={<Suspense fallback={<Loading />}><OverviewPage /></Suspense>} />
                  <Route path="rota" element={<Suspense fallback={<Loading />}><RotaPage /></Suspense>} />
                  <Route path="timetable" element={<Suspense fallback={<Loading />}><TimetablePage /></Suspense>} />
                  <Route path="rules" element={<Navigate to="/help" replace />} />
                  <Route path="changelog" element={<Suspense fallback={<Loading />}><ChangelogPage /></Suspense>} />
                  <Route path="cases" element={<Suspense fallback={<Loading />}><CaseLogPage /></Suspense>} />
                  <Route path="cases/new" element={<Suspense fallback={<Loading />}><NewCasePage /></Suspense>} />
                  <Route element={<OfficerOnly />}>
                    <Route path="my-leave" element={<Suspense fallback={<Loading />}><LeavePage /></Suspense>} />
                    <Route path="leave-requests" element={<Suspense fallback={<Loading />}><LeaveRequestsPage /></Suspense>} />
                    <Route path="my-oncall" element={<Suspense fallback={<Loading />}><MyOnCallPage /></Suspense>} />
                    <Route path="profile" element={<Suspense fallback={<Loading />}><ProfilePage /></Suspense>} />
                    <Route path="etap" element={<Suspense fallback={<Loading />}><EtapPage /></Suspense>} />
                  </Route>
                  <Route element={<AdminOnly />}>
                    <Route path="leave" element={<Suspense fallback={<Loading />}><LeavePage /></Suspense>} />
                    <Route path="admin/*" element={<Suspense fallback={<Loading />}><AdminPage /></Suspense>} />
                  </Route>
                </Route>
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </QueryClientProvider>
      </ModalsProvider>
    </MantineProvider>
  </StrictMode>,
)
