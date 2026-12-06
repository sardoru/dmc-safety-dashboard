import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './index.css';
import ErrorBoundary from './components/ErrorBoundary';
import RequireAuth from './components/auth/RequireAuth';
import RequireRole from './components/auth/RequireRole';
import RequireSuperAdmin from './components/auth/RequireSuperAdmin';
import ActivityTrackerBridge from './components/ActivityTrackerBridge';
import { LoadingScreen } from './components/auth/AuthStates';
import AppShell from './components/layout/AppShell';
import HomeGate from './components/auth/HomeGate';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { ProfileProvider } from './context/ProfileContext';
import { ToastProvider } from './context/ToastContext';
import { IncidentProvider } from './context/IncidentContext';
import { BoloProvider } from './context/BoloContext';
import { VoiceProvider } from './context/VoiceContext';
import { RadioProvider } from './context/RadioContext';

// After a redeploy, an open tab may ask for chunk files that no longer exist.
// Reload once to pick up the new build instead of showing an error screen.
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(sessionStorage.getItem('dt-chunk-reload') ?? 0);
    if (Date.now() - last < 30_000) return;
    sessionStorage.setItem('dt-chunk-reload', String(Date.now()));
  } catch {
    /* storage unavailable: still try one reload */
  }
  event.preventDefault();
  window.location.reload();
});

const Landing = lazy(() => import('./pages/Landing'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const AuthCallback = lazy(() => import('./pages/AuthCallback'));
const QrPasskeyApprove = lazy(() => import('./pages/QrPasskeyApprove'));
const JoinPage = lazy(() => import('./pages/JoinPage'));
const LiveMap = lazy(() => import('./pages/LiveMap'));
const WallDisplay = lazy(() => import('./pages/WallDisplay'));
const BusinessHome = lazy(() => import('./pages/BusinessHome'));
const ReportCenter = lazy(() => import('./pages/ReportCenter'));
const OpsCenter = lazy(() => import('./pages/OpsCenter'));
const BoloBoard = lazy(() => import('./pages/BoloBoard'));
const Insights = lazy(() => import('./pages/Insights'));
const AdminPortal = lazy(() => import('./pages/AdminPortal'));
const SuperAdminAuditPage = lazy(() => import('./pages/SuperAdminAuditPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const LegalPage = lazy(() => import('./pages/LegalPage'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <ThemeProvider>
          <AuthProvider>
            <ActivityTrackerBridge />
            <ProfileProvider>
              <ToastProvider>
                <IncidentProvider>
                  <BoloProvider>
                    <VoiceProvider>
                      <RadioProvider>
                        <Suspense fallback={<LoadingScreen />}>
                          <Routes>
                            <Route path="/" element={<HomeGate />} />
                            <Route path="/welcome" element={<Landing />} />
                            <Route path="/login" element={<LoginPage />} />
                            <Route path="/auth/callback" element={<AuthCallback />} />
                            <Route path="/auth/qr" element={<QrPasskeyApprove />} />
                            <Route path="/join" element={<JoinPage />} />
                            <Route path="/live" element={<LiveMap />} />
                            <Route path="/legal" element={<LegalPage />} />
                            <Route path="/terms" element={<Navigate to="/legal#terms" replace />} />
                            <Route path="/privacy" element={<Navigate to="/legal#privacy" replace />} />
                            <Route path="/disclaimer" element={<Navigate to="/legal#disclaimer" replace />} />
                            {/* The wall display: a private link (/tv#key=…) for a TV on an office wall. */}
                            <Route path="/tv" element={<WallDisplay />} />
                            <Route
                              element={
                                <RequireAuth>
                                  <AppShell />
                                </RequireAuth>
                              }
                            >
                              <Route
                                path="/home"
                                element={
                                  <RequireRole roles={['business']} redirect>
                                    <BusinessHome />
                                  </RequireRole>
                                }
                              />
                              <Route path="/report" element={<ReportCenter />} />
                              <Route path="/bolo" element={<BoloBoard />} />
                              <Route
                                path="/ops"
                                element={
                                  <RequireRole roles={['officer', 'admin']} redirect>
                                    <OpsCenter />
                                  </RequireRole>
                                }
                              />
                              <Route
                                path="/insights"
                                element={
                                  <RequireRole roles={['officer', 'admin']}>
                                    <Insights />
                                  </RequireRole>
                                }
                              />
                              <Route
                                path="/admin"
                                element={
                                  <RequireRole roles={['admin']}>
                                    <AdminPortal />
                                  </RequireRole>
                                }
                              />
                              <Route
                                path="/audit"
                                element={
                                  <RequireSuperAdmin>
                                    <SuperAdminAuditPage />
                                  </RequireSuperAdmin>
                                }
                              />
                              <Route path="/account" element={<AccountPage />} />
                            </Route>
                            {/* Earlier URLs */}
                            <Route path="/officer" element={<Navigate to="/report" replace />} />
                            <Route path="*" element={<Navigate to="/" replace />} />
                          </Routes>
                        </Suspense>
                      </RadioProvider>
                    </VoiceProvider>
                  </BoloProvider>
                </IncidentProvider>
              </ToastProvider>
            </ProfileProvider>
          </AuthProvider>
        </ThemeProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
