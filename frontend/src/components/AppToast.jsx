import React from 'react';
import { Snackbar, Alert, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';

/**
 * Condenses verbose error messages into a short phrase for compact mobile toasts.
 */
const formatShortErrorMessage = (rawMessage) => {
  if (!rawMessage || typeof rawMessage !== 'string') return 'Error';
  const cleaned = rawMessage
    .replace(/\s+from MongoDB\.?/i, '')
    .replace(/\s*Please try again\.?/i, '')
    .trim()
    .replace(/[.!]+$/, '');

  if (!cleaned) return 'Error';
  if (/unsettled balance/i.test(cleaned)) return 'Unsettled balance';
  if (/own (logged-in )?account/i.test(cleaned)) return 'Cannot edit own account';
  if (/joined user/i.test(cleaned)) return 'Cannot edit joined user';
  if (/does not have an email|no email/i.test(cleaned)) return 'Email missing';
  if (/email.*already exists/i.test(cleaned)) return 'Email already exists';
  if (/failed to load/i.test(cleaned)) return 'Load failed';
  if (/failed to delete|failed bulk deletion/i.test(cleaned)) return 'Delete failed';
  if (/failed to update/i.test(cleaned)) return 'Update failed';
  if (/failed to (create|add|save)/i.test(cleaned)) return 'Save failed';
  if (/failed to send invite/i.test(cleaned)) return 'Invite failed';
  if (/network error/i.test(cleaned)) return 'Network error';

  const firstClause = cleaned.split(/\s*(?:because|[.,;:])\s*/i)[0].trim();
  if (firstClause.length <= 28) return firstClause;

  const words = firstClause.split(/\s+/);
  let shortText = '';
  for (const word of words) {
    const candidate = shortText ? `${shortText} ${word}` : word;
    if (candidate.length > 26) break;
    shortText = candidate;
  }
  return shortText || firstClause.slice(0, 26);
};

/**
 * Standardized bottom-left toast notification.
 * When the mobile/tablet bottom navigation bar is visible (< lg), positions above
 * the bottom menu and displays compact messages (check + "Success", or cross + short error).
 */
const AppToast = ({
  open,
  message,
  severity = 'success',
  onClose,
  autoHideDuration = 4000,
}) => {
  const theme = useTheme();
  const hasBottomMenu = useMediaQuery(theme.breakpoints.down('lg'));

  let displayMessage = message;
  if (hasBottomMenu) {
    if (severity === 'success') {
      displayMessage = 'Success';
    } else if (severity === 'error') {
      displayMessage = formatShortErrorMessage(message);
    }
  }

  return (
    <Snackbar
      open={open}
      autoHideDuration={autoHideDuration}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      sx={{
        '&.MuiSnackbar-root': {
          bottom: {
            xs: 'calc(72px + env(safe-area-inset-bottom, 0px))',
            sm: 'calc(72px + env(safe-area-inset-bottom, 0px))',
            lg: '24px',
          },
          left: { xs: '12px', sm: '16px', lg: '24px' },
          right: 'auto',
          width: 'auto',
          maxWidth: { xs: 'calc(100vw - 24px)', lg: '480px' },
        },
      }}
    >
      <Alert
        severity={severity}
        iconMapping={{
          success: <CheckCircleOutlineIcon fontSize="small" />,
          error: <CancelOutlinedIcon fontSize="small" />,
        }}
        sx={{
          width: 'auto',
          alignItems: 'center',
          py: { xs: 0.5, lg: 0.75 },
          px: { xs: 1.5, lg: 2 },
          borderRadius: 2,
          fontWeight: hasBottomMenu ? 600 : 500,
          boxShadow: '0 4px 14px rgba(0, 0, 0, 0.12)',
          '& .MuiAlert-icon': {
            mr: 1,
            py: 0,
            alignItems: 'center',
          },
          '& .MuiAlert-message': {
            py: 0.25,
          },
        }}
      >
        {displayMessage}
      </Alert>
    </Snackbar>
  );
};

export default AppToast;
