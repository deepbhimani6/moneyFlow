import React, { useEffect, useState } from 'react';
import { Alert, CircularProgress, Snackbar } from '@mui/material';
import { subscribePendingRequests } from '../services/api';

/**
 * Displays a non-intrusive notice if an API request takes longer than 3.5 seconds
 * (for example, when free cloud hosting is waking up from sleep).
 */
const ServerWakeBanner = () => {
  const [pendingCount, setPendingCount] = useState(0);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [showWakeHint, setShowWakeHint] = useState(false);

  useEffect(() => {
    return subscribePendingRequests(setPendingCount);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!isOnline || pendingCount === 0) {
      setShowWakeHint(false);
      return;
    }

    const timer = setTimeout(() => {
      setShowWakeHint(true);
    }, 3500);

    return () => clearTimeout(timer);
  }, [pendingCount, isOnline]);

  return (
    <Snackbar
      open={showWakeHint}
      anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      sx={{
        '&.MuiSnackbar-root': {
          top: { xs: '12px', sm: '16px' },
          zIndex: 1400,
          maxWidth: 'calc(100vw - 24px)',
        },
      }}
    >
      <Alert
        severity="info"
        icon={<CircularProgress size={16} thickness={5} color="primary" />}
        sx={{
          alignItems: 'center',
          borderRadius: 2,
          bgcolor: '#eff6ff',
          color: '#1e3a8a',
          border: '1px solid #bfdbfe',
          boxShadow: '0 4px 16px rgba(25, 118, 210, 0.14)',
          fontWeight: 500,
          fontSize: { xs: '0.8rem', sm: '0.85rem' },
          py: 0.5,
          px: 1.75,
        }}
      >
        Waking up server… first load may take a few seconds.
      </Alert>
    </Snackbar>
  );
};

export default ServerWakeBanner;
