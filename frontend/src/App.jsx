import React, { useState, useEffect, Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import {
  Box,
  CssBaseline,
  ThemeProvider,
  AppBar,
  Toolbar,
  Typography,
  Button,
  IconButton,
  Tooltip,
  CircularProgress,
} from '@mui/material';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import GetAppIcon from '@mui/icons-material/GetApp';
import theme from './theme';
import Sidebar from './components/Sidebar';
import OnlineDetector from './components/OnlineDetector';
import ServerWakeBanner from './components/ServerWakeBanner';
import HeaderProfileMenu from './components/HeaderProfileMenu';
import NotificationBell from './components/NotificationBell';
import MobileBottomNav from './components/MobileBottomNav';
import InstallAppModal from './components/InstallAppModal';
import AddAccountModal from './modals/AddAccountModal';
import AppToast from './components/AppToast';
import { useIsStandaloneApp, usePwaInstallPrompt } from './utils/pwa';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ProfileProvider } from './context/ProfileContext';
import { RealtimeProvider } from './context/RealtimeContext';
import ProtectedRoute from './components/ProtectedRoute';
import PublicOnlyRoute from './components/PublicOnlyRoute';

// Auth Pages (lazy-loaded)
const LoginPage = lazy(() => import('./pages/auth/LoginPage'));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage'));

// Main App Pages (lazy-loaded)
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ForSelfPage = lazy(() => import('./pages/ForSelfPage'));
const ToReceivePage = lazy(() => import('./pages/ToReceivePage'));
const ToPayPage = lazy(() => import('./pages/ToPayPage'));
const MembersPage = lazy(() => import('./pages/MembersPage'));
const MemberDetailPage = lazy(() => import('./pages/MemberDetailPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));

const PageSuspenseFallback = () => (
  <Box
    sx={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '50vh',
      width: '100%',
    }}
  >
    <CircularProgress size={32} thickness={4} />
  </Box>
);

const drawerWidth = 240;

function MainAppLayout() {
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const isStandalone = useIsStandaloneApp();
  const { triggerNativeInstall } = usePwaInstallPrompt();
  const navigate = useNavigate();

  // Close install instructions if browser window transitions into installed app mode
  useEffect(() => {
    if (isStandalone) {
      setShowInstallGuide(false);
    }
  }, [isStandalone]);

  const handleInstallClick = async () => {
    const prompted = await triggerNativeInstall();
    if (!prompted) {
      setShowInstallGuide(true);
    }
  };

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      {/* Navigation Sidebar (Desktop permanent drawer) */}
      <Sidebar />

      {/* Main Content Area */}
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          width: { lg: `calc(100% - ${drawerWidth}px)` },
          maxWidth: '100%',
          overflowX: 'clip',
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Top Header Bar */}
        <AppBar
          position="sticky"
          elevation={0}
          sx={{
            top: 0,
            zIndex: (t) => t.zIndex.appBar,
            bgcolor: 'background.paper',
            color: 'text.primary',
            borderBottom: '1px solid #e2e8f0',
          }}
        >
          <Toolbar
            sx={{
              justifyContent: 'space-between',
              px: { xs: 1.5, sm: 2.5 },
              minHeight: { xs: 56, sm: 64 },
            }}
          >
            {/* Logo on responsive (where page name used to be) */}
            <Box
              onClick={() => navigate('/dashboard')}
              sx={{
                display: { xs: 'flex', lg: 'none' },
                alignItems: 'center',
                gap: 1.25,
                cursor: 'pointer',
                userSelect: 'none',
                minWidth: 0,
                flexShrink: 0,
              }}
            >
              <Box
                sx={{
                  width: 34,
                  height: 34,
                  borderRadius: 2,
                  bgcolor: 'primary.main',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#ffffff',
                  boxShadow: '0 2px 6px rgba(25, 118, 210, 0.28)',
                  flexShrink: 0,
                }}
              >
                <AccountBalanceWalletIcon sx={{ fontSize: 20 }} />
              </Box>
              <Typography
                variant="h6"
                sx={{
                  fontWeight: 800,
                  letterSpacing: '-0.5px',
                  fontSize: { xs: '1.05rem', sm: '1.15rem' },
                  color: '#1e293b',
                  whiteSpace: 'nowrap',
                }}
              >
                MoneyFlow
              </Typography>
            </Box>

            {/* Desktop spacer: page title removed on all pages */}
            <Box sx={{ display: { xs: 'none', lg: 'block' } }} />

            <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 1, sm: 1.5 }, flexShrink: 0 }}>
              {/* App Download/Install Button - Visible only in browsers, hidden inside installed app */}
              {!isStandalone && (
                <>
                  {/* Mobile Compact Icon Button */}
                  <Tooltip title="Download / Install App">
                    <IconButton
                      color="primary"
                      onClick={handleInstallClick}
                      aria-label="Download / Install App"
                      sx={{
                        display: { xs: 'inline-flex', sm: 'none' },
                        bgcolor: 'primary.main',
                        color: '#ffffff',
                        width: 36,
                        height: 36,
                        borderRadius: 2,
                        '&:hover': { bgcolor: 'primary.dark' },
                        boxShadow: '0 2px 6px rgba(25, 118, 210, 0.28)',
                        flexShrink: 0,
                      }}
                    >
                      <GetAppIcon sx={{ fontSize: 20 }} />
                    </IconButton>
                  </Tooltip>

                  {/* Tablet & Desktop Button with Text */}
                  <Button
                    variant="contained"
                    size="small"
                    startIcon={<GetAppIcon />}
                    onClick={handleInstallClick}
                    sx={{
                      display: { xs: 'none', sm: 'inline-flex' },
                      textTransform: 'none',
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      borderRadius: 2,
                      boxShadow: '0 2px 6px rgba(25, 118, 210, 0.28)',
                      flexShrink: 0,
                    }}
                  >
                    Download App
                  </Button>
                </>
              )}

              {/* Notification Bell */}
              <NotificationBell />

              {/* Header Right Profile Icon & Menu */}
              <HeaderProfileMenu />
            </Box>
          </Toolbar>
        </AppBar>

        {/* Active Screen Routes */}
        <Box sx={{ flexGrow: 1, pb: { xs: 9, lg: 2 } }}>
          <Suspense fallback={<PageSuspenseFallback />}>
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/for-self" element={<ForSelfPage />} />
              <Route path="/to-receive" element={<ToReceivePage />} />
              <Route path="/entries" element={<Navigate to="/to-receive" replace />} />
              <Route path="/to-pay" element={<ToPayPage />} />
              <Route path="/borrowed" element={<Navigate to="/to-pay" replace />} />
              <Route path="/members" element={<MembersPage />} />
              <Route path="/members/:id" element={<MemberDetailPage />} />
              <Route path="/users" element={<UsersPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </Box>

        {/* Mobile Bottom Navigation Bar */}
        <MobileBottomNav />

        {/* PWA Install Instructions Modal (only shown in browsers) */}
        {!isStandalone && (
          <InstallAppModal
            open={showInstallGuide}
            onClose={() => setShowInstallGuide(false)}
          />
        )}
      </Box>
    </Box>
  );
}

function AuthenticatedAppShell() {
  const { user, switchFeedback, clearSwitchFeedback } = useAuth();

  return (
    <>
      <MainAppLayout key={user?._id || 'active'} />
      <AddAccountModal />
      <AppToast
        open={switchFeedback.open}
        message={switchFeedback.message}
        severity={switchFeedback.severity}
        onClose={clearSwitchFeedback}
      />
    </>
  );
}

function App() {
  return (
    <ThemeProvider theme={theme}>
      <AuthProvider>
        <RealtimeProvider>
          <ProfileProvider>
            <CssBaseline />

            {/* Online only alert indicator */}
            <OnlineDetector />
            <ServerWakeBanner />

            <Suspense fallback={<PageSuspenseFallback />}>
              <Routes>
              {/* Public Auth Routes */}
              <Route
                path="/login"
                element={
                  <PublicOnlyRoute>
                    <LoginPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/register"
                element={
                  <PublicOnlyRoute>
                    <RegisterPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/signup"
                element={<Navigate to="/register" replace />}
              />
              <Route
                path="/forgot-password"
                element={
                  <PublicOnlyRoute>
                    <ForgotPasswordPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/reset-password"
                element={
                  <PublicOnlyRoute>
                    <ResetPasswordPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/reset-password/:token"
                element={
                  <PublicOnlyRoute>
                    <ResetPasswordPage />
                  </PublicOnlyRoute>
                }
              />

              {/* Protected App Routes */}
                <Route
                  path="/*"
                  element={
                    <ProtectedRoute>
                      <AuthenticatedAppShell />
                    </ProtectedRoute>
                  }
                />
              </Routes>
            </Suspense>
          </ProfileProvider>
        </RealtimeProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
