import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate, useLocation, Link as RouterLink } from 'react-router-dom';
import {
  Box,
  TextField,
  Button,
  Typography,
  InputAdornment,
  IconButton,
  FormControlLabel,
  Checkbox,
  Alert,
  CircularProgress,
  Link,
  Divider,
  Avatar,
  Tooltip,
} from '@mui/material';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import LoginIcon from '@mui/icons-material/Login';
import CloseIcon from '@mui/icons-material/Close';
import AuthLayout from './AuthLayout';
import { useAuth } from '../../context/AuthContext';
import DeleteConfirmModal from '../../modals/DeleteConfirmModal';

const getInitials = (name) => {
  if (!name) return 'MF';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, accounts, switchAccount, removeAccount } = useAuth();
  const [quickSigningId, setQuickSigningId] = useState(null);
  const [accountToRemove, setAccountToRemove] = useState(null);
  const [removingAccount, setRemovingAccount] = useState(false);

  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const emailParam = searchParams.get('email') || '';

  const [formData, setFormData] = useState({
    identifier: emailParam || '',
    password: '',
    rememberMe: true,
  });

  const [errors, setErrors] = useState({});
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(location.state?.error || '');
  const [successMsg, setSuccessMsg] = useState(
    location.state?.successMsg ||
      (location.state?.message && !location.state?.error ? location.state.message : '')
  );

  useEffect(() => {
    if (emailParam) {
      setFormData((prev) => ({
        ...prev,
        identifier: emailParam,
      }));
      if (passwordRef.current) {
        passwordRef.current.focus();
      }
    }
  }, [emailParam]);

  // Clear browser history state immediately after reading so page refresh will remove the message
  useEffect(() => {
    if (location.state?.successMsg || location.state?.message || location.state?.error) {
      window.history.replaceState({}, document.title, location.pathname);
    }
  }, [location.pathname, location.state]);

  const identifierRef = useRef(null);
  const passwordRef = useRef(null);

  const handleChange = (e) => {
    const { name, value, checked, type } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (error) setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const newErrors = {};
    if (!formData.identifier || !formData.identifier.trim()) {
      newErrors.identifier = 'Email or username is required';
    }
    if (!formData.password) {
      newErrors.password = 'Password is required';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      if (newErrors.identifier && identifierRef.current) {
        identifierRef.current.focus();
      } else if (newErrors.password && passwordRef.current) {
        passwordRef.current.focus();
      }
      return;
    }

    try {
      setLoading(true);
      setError('');
      const res = await login(formData.identifier.trim(), formData.password, {
        rememberMe: formData.rememberMe,
      });

      if (res.success) {
        const origin =
          location.state?.from?.pathname && location.state.from.pathname !== '/login'
            ? location.state.from.pathname
            : '/dashboard';
        navigate(origin, { replace: true });
        return;
      } else {
        const msg = res.message || 'Invalid email/username or password.';
        const lower = msg.toLowerCase();
        if (lower.includes('invalid') || lower.includes('password') || lower.includes('email') || lower.includes('username') || lower.includes('credential')) {
          setErrors({ identifier: msg, password: msg });
          if (identifierRef.current) identifierRef.current.focus();
        } else {
          setError(msg);
        }
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Unable to sign in. Please try again.';
      if (msg.toLowerCase().includes('password') || msg.toLowerCase().includes('email') || msg.toLowerCase().includes('username') || msg.toLowerCase().includes('credential')) {
        setErrors({ identifier: msg, password: msg });
        if (identifierRef.current) identifierRef.current.focus();
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleQuickSignIn = async (accountId) => {
    if (loading || quickSigningId) return;
    setError('');
    setQuickSigningId(accountId);
    const res = await switchAccount(accountId, { openModalOnReauth: false });
    setQuickSigningId(null);

    if (res?.success) {
      const origin =
        location.state?.from?.pathname && location.state.from.pathname !== '/login'
          ? location.state.from.pathname
          : '/dashboard';
      navigate(origin, { replace: true });
      return;
    }

    if (res?.requiresReauth && res?.identifier) {
      setFormData((prev) => ({ ...prev, identifier: res.identifier, password: '' }));
      setError(res.message || 'Session expired. Please enter your password.');
      if (passwordRef.current) passwordRef.current.focus();
    } else if (res?.message) {
      setError(res.message);
    }
  };

  return (
    <AuthLayout
      title="Welcome Back"
      subtitle="Sign in to your MoneyFlow account to continue"
      maxWidth={620}
    >
      {error && (
        <Alert severity="error" sx={{ mb: 2.5, borderRadius: 2 }} onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      {successMsg && (
        <Alert severity="success" sx={{ mb: 2.5, borderRadius: 2 }} onClose={() => setSuccessMsg('')}>
          {successMsg}
        </Alert>
      )}

      {accounts && accounts.length > 0 && (
        <Box sx={{ mb: 3 }}>
          <Typography
            variant="caption"
            sx={{
              display: 'block',
              fontWeight: 700,
              color: 'text.secondary',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              mb: 1,
            }}
          >
            Quick Sign In (Saved Accounts)
          </Typography>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {accounts.map((acc) => {
              const accName = acc.user?.fullName || acc.user?.username || 'User';
              const accEmail = acc.user?.email || '';
              const isSigning = quickSigningId === acc.id;
              return (
                <Box
                  key={acc.id}
                  onClick={() => handleQuickSignIn(acc.id)}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.25,
                    p: 1.25,
                    borderRadius: 2,
                    border: '1px solid #e2e8f0',
                    bgcolor: 'rgba(25, 118, 210, 0.03)',
                    cursor: quickSigningId ? 'wait' : 'pointer',
                    transition: 'all 0.15s ease',
                    '&:hover': {
                      bgcolor: 'rgba(25, 118, 210, 0.08)',
                      borderColor: 'rgba(25, 118, 210, 0.35)',
                    },
                  }}
                >
                  <Avatar
                    sx={{
                      width: 36,
                      height: 36,
                      bgcolor: acc.user?.avatarColor || 'primary.main',
                      color: '#ffffff',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      flexShrink: 0,
                    }}
                  >
                    {getInitials(accName)}
                  </Avatar>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700, textTransform: 'capitalize' }} noWrap>
                      {accName}
                    </Typography>
                    {accEmail && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                        {accEmail}
                      </Typography>
                    )}
                  </Box>
                  {isSigning ? (
                    <CircularProgress size={18} />
                  ) : (
                    <Tooltip title="Remove saved account">
                        <IconButton
                          size="small"
                          aria-label={`Remove ${accName}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setAccountToRemove(acc);
                          }}
                          sx={{ color: 'text.secondary', '&:hover': { color: 'error.main' } }}
                        >
                          <CloseIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                  )}
                </Box>
              );
            })}
          </Box>
          <Divider sx={{ mt: 2.5 }}>
            <Typography variant="caption" sx={{ color: 'text.secondary', px: 1 }}>
              OR SIGN IN WITH CREDENTIALS
            </Typography>
          </Divider>
        </Box>
      )}

      <Box component="form" onSubmit={handleSubmit} noValidate>
        {/* Email or Username */}
        <TextField
          fullWidth
          label="Email or Username"
          name="identifier"
          placeholder="e.g. john@example.com or johndoe"
          value={formData.identifier}
          onChange={handleChange}
          inputRef={identifierRef}
          error={Boolean(errors.identifier)}
          helperText={errors.identifier || ''}
          autoComplete="username"
          autoFocus={!emailParam}
          required
          disabled={loading}
          sx={{ mb: 2.5 }}
        />

        {/* Password */}
        <TextField
          fullWidth
          type={showPassword ? 'text' : 'password'}
          label="Password"
          name="password"
          placeholder="Enter your password"
          value={formData.password}
          onChange={handleChange}
          inputRef={passwordRef}
          error={Boolean(errors.password)}
          helperText={errors.password || ''}
          autoComplete="current-password"
          required
          disabled={loading}
          sx={{ mb: 1.5 }}
          InputProps={{
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  aria-label="toggle password visibility"
                  onClick={() => setShowPassword(!showPassword)}
                  edge="end"
                  size="small"
                >
                  {showPassword ? <VisibilityOff /> : <Visibility />}
                </IconButton>
              </InputAdornment>
            ),
          }}
        />

        {/* Remember Me & Forgot Password Row */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            mb: 2.5,
          }}
        >
          <FormControlLabel
            control={
              <Checkbox
                name="rememberMe"
                checked={formData.rememberMe}
                onChange={handleChange}
                color="primary"
                size="small"
              />
            }
            label={
              <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.875rem' }}>
                Remember me
              </Typography>
            }
          />

          <Link
            component={RouterLink}
            to="/forgot-password"
            variant="body2"
            sx={{
              fontWeight: 600,
              fontSize: '0.875rem',
              color: 'primary.main',
              textDecoration: 'none',
              '&:hover': { textDecoration: 'underline' },
            }}
          >
            Forgot password?
          </Link>
        </Box>

        {/* Submit Button */}
        <Button
          type="submit"
          fullWidth
          variant="contained"
          size="large"
          disabled={loading}
          startIcon={loading ? <CircularProgress size={20} color="inherit" /> : <LoginIcon />}
          sx={{
            py: 1.3,
            fontSize: '1rem',
            fontWeight: 700,
            borderRadius: 2,
            boxShadow: '0 4px 12px rgba(25, 118, 210, 0.3)',
          }}
        >
          {loading ? 'Signing In...' : 'Sign In'}
        </Button>

        <Divider sx={{ my: 3 }}>
          <Typography variant="caption" sx={{ color: 'text.secondary', px: 1 }}>
            OR
          </Typography>
        </Divider>

        {/* Register / Sign Up Link */}
        <Box sx={{ textAlign: 'center' }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Don't have an account yet?{' '}
            <Link
              component={RouterLink}
              to="/register"
              sx={{
                fontWeight: 700,
                color: 'primary.main',
                textDecoration: 'none',
                '&:hover': { textDecoration: 'underline' },
              }}
            >
              Sign Up
            </Link>
          </Typography>
        </Box>
      </Box>

      <DeleteConfirmModal
        open={Boolean(accountToRemove)}
        onClose={() => !removingAccount && setAccountToRemove(null)}
        onConfirm={async () => {
          if (!accountToRemove || removingAccount) return;
          setRemovingAccount(true);
          await removeAccount(accountToRemove.id);
          setRemovingAccount(false);
          setAccountToRemove(null);
        }}
        loading={removingAccount}
        title="Remove Saved Account"
        message={
          <>
            Are you sure you want to remove{' '}
            <strong>
              {accountToRemove?.user?.fullName ||
                accountToRemove?.user?.username ||
                accountToRemove?.user?.email ||
                'this account'}
            </strong>
            {accountToRemove?.user?.email ? ` (${accountToRemove.user.email})` : ''} from quick sign in on this device?
          </>
        }
        confirmText="Remove"
        confirmColor="error"
      />
    </AuthLayout>
  );
};

export default LoginPage;
