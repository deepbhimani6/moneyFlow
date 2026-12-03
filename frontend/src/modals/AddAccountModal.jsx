import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Dialog,
  DialogTitle,
  DialogContent,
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
  Tabs,
  Tab,
  Grid,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import LoginIcon from '@mui/icons-material/Login';
import HowToRegIcon from '@mui/icons-material/HowToReg';
import PersonAddAlt1Icon from '@mui/icons-material/PersonAddAlt1';
import { useAuth } from '../context/AuthContext';
import { capitalizeName, capitalizeWordsInput } from '../utils/formatters';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const AddAccountModal = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    addAccountModal,
    closeAddAccountModal,
    login,
    register,
    triggerSwitchFeedback,
    maxAccounts,
    accounts,
  } = useAuth();

  const { open, mode, initialIdentifier, infoMessage } = addAccountModal;

  const [tab, setTab] = useState('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});

  const [loginData, setLoginData] = useState({
    identifier: '',
    password: '',
    rememberMe: true,
  });
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [registerData, setRegisterData] = useState({
    fullName: '',
    email: '',
    username: '',
    phoneNumber: '',
    password: '',
    confirmPassword: '',
    rememberMe: true,
  });
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);

  const identifierRef = useRef(null);
  const passwordRef = useRef(null);

  useEffect(() => {
    if (open) {
      setTab(mode === 'register' ? 'register' : 'login');
      setError('');
      setErrors({});
      setLoginData({
        identifier: initialIdentifier || '',
        password: '',
        rememberMe: true,
      });
      setRegisterData({
        fullName: '',
        email: '',
        username: '',
        phoneNumber: '',
        password: '',
        confirmPassword: '',
        rememberMe: true,
      });
      setShowLoginPassword(false);
      setShowRegPassword(false);
      setShowRegConfirm(false);
    }
  }, [open, mode, initialIdentifier]);

  const navigateSafelyAfterSwitch = () => {
    if (/^\/members\/[^/]+/.test(location.pathname) || location.pathname === '/users') {
      navigate('/dashboard', { replace: true });
    }
  };

  const handleClose = () => {
    if (loading) return;
    closeAddAccountModal();
  };

  const handleTabChange = (_, nextTab) => {
    if (loading) return;
    setTab(nextTab);
    setError('');
    setErrors({});
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const newErrors = {};
    if (!loginData.identifier.trim()) {
      newErrors.identifier = 'Email or username is required';
    }
    if (!loginData.password) {
      newErrors.password = 'Password is required';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      if (newErrors.identifier && identifierRef.current) identifierRef.current.focus();
      else if (newErrors.password && passwordRef.current) passwordRef.current.focus();
      return;
    }

    try {
      setLoading(true);
      const res = await login(loginData.identifier.trim(), loginData.password, {
        rememberMe: loginData.rememberMe,
      });

      if (res.success) {
        navigateSafelyAfterSwitch();
        closeAddAccountModal();
        triggerSwitchFeedback(`Switched to ${res.user?.fullName || res.user?.email || 'account'}`);
      } else {
        setError(res.message || 'Invalid email/username or password.');
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const formattedFullName = capitalizeName(registerData.fullName);
    const newErrors = {};

    if (!formattedFullName) {
      newErrors.fullName = 'Full name is required.';
    }
    if (!registerData.email.trim()) {
      newErrors.email = 'Email address is required.';
    } else if (!EMAIL_REGEX.test(registerData.email.trim())) {
      newErrors.email = 'Please enter a valid email address.';
    }
    if (!registerData.password) {
      newErrors.password = 'Password is required.';
    } else if (registerData.password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters.';
    }
    if (!registerData.confirmPassword) {
      newErrors.confirmPassword = 'Confirm password is required.';
    } else if (registerData.password !== registerData.confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match.';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    try {
      setLoading(true);
      const res = await register(
        {
          fullName: formattedFullName,
          email: registerData.email.trim(),
          username: registerData.username.trim(),
          phoneNumber: registerData.phoneNumber.trim(),
          password: registerData.password,
        },
        { rememberMe: registerData.rememberMe }
      );

      if (res.success) {
        navigateSafelyAfterSwitch();
        closeAddAccountModal();
        triggerSwitchFeedback(`Signed in as ${res.user?.fullName || res.user?.email}`);
      } else {
        setError(res.message || 'Could not create account.');
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Could not create account.');
    } finally {
      setLoading(false);
    }
  };

  const atLimit = accounts.length >= maxAccounts;

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      fullWidth
      maxWidth="xs"
      PaperProps={{
        sx: {
          borderRadius: 3,
          overflow: 'hidden',
        },
      }}
    >
      <DialogTitle
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          pb: 1,
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Box
            sx={{
              width: 34,
              height: 34,
              borderRadius: 2,
              bgcolor: 'rgba(25, 118, 210, 0.1)',
              color: 'primary.main',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <PersonAddAlt1Icon fontSize="small" />
          </Box>
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
              Add Another Account
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Switch quickly without losing your current session
            </Typography>
          </Box>
        </Box>
        <IconButton onClick={handleClose} size="small" disabled={loading} aria-label="Close">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <Box sx={{ borderBottom: 1, borderColor: 'divider', px: 2 }}>
        <Tabs value={tab} onChange={handleTabChange} variant="fullWidth">
          <Tab label="Sign In" value="login" sx={{ textTransform: 'none', fontWeight: 600 }} />
          <Tab label="Create Account" value="register" sx={{ textTransform: 'none', fontWeight: 600 }} />
        </Tabs>
      </Box>

      <DialogContent sx={{ pt: 2.5, pb: 3 }}>
        {infoMessage && (
          <Alert severity="info" sx={{ mb: 2, borderRadius: 2 }}>
            {infoMessage}
          </Alert>
        )}

        {atLimit && !initialIdentifier && (
          <Alert severity="warning" sx={{ mb: 2, borderRadius: 2 }}>
            Up to {maxAccounts} accounts can be saved on this device. Adding a new one will replace the oldest inactive account.
          </Alert>
        )}

        {error && (
          <Alert severity="error" sx={{ mb: 2, borderRadius: 2 }} onClose={() => setError('')}>
            {error}
          </Alert>
        )}

        {tab === 'login' ? (
          <Box component="form" onSubmit={handleLoginSubmit} noValidate>
            <TextField
              fullWidth
              size="small"
              label="Email or Username"
              placeholder="e.g. john@example.com or johndoe"
              value={loginData.identifier}
              inputRef={identifierRef}
              onChange={(e) => {
                setLoginData((prev) => ({ ...prev, identifier: e.target.value }));
                if (errors.identifier) setErrors((prev) => ({ ...prev, identifier: '' }));
                if (error) setError('');
              }}
              error={Boolean(errors.identifier)}
              helperText={errors.identifier || ''}
              autoComplete="username"
              autoFocus={!initialIdentifier}
              disabled={loading}
              sx={{ mb: 2 }}
            />

            <TextField
              fullWidth
              size="small"
              type={showLoginPassword ? 'text' : 'password'}
              label="Password"
              placeholder="Enter your password"
              value={loginData.password}
              inputRef={passwordRef}
              onChange={(e) => {
                setLoginData((prev) => ({ ...prev, password: e.target.value }));
                if (errors.password) setErrors((prev) => ({ ...prev, password: '' }));
                if (error) setError('');
              }}
              error={Boolean(errors.password)}
              helperText={errors.password || ''}
              autoComplete="current-password"
              autoFocus={Boolean(initialIdentifier)}
              disabled={loading}
              sx={{ mb: 1.5 }}
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      aria-label="toggle password visibility"
                      onClick={() => setShowLoginPassword((s) => !s)}
                      edge="end"
                      size="small"
                    >
                      {showLoginPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />

            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={loginData.rememberMe}
                  onChange={(e) => setLoginData((prev) => ({ ...prev, rememberMe: e.target.checked }))}
                  disabled={loading}
                />
              }
              label={
                <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.84rem' }}>
                  Save account for quick switching on this device
                </Typography>
              }
              sx={{ mb: 2 }}
            />

            <Button
              type="submit"
              fullWidth
              variant="contained"
              disabled={loading}
              startIcon={loading ? <CircularProgress size={18} color="inherit" /> : <LoginIcon />}
              sx={{ py: 1.1, fontWeight: 700, borderRadius: 2, textTransform: 'none' }}
            >
              {loading ? 'Signing In...' : 'Sign In & Switch'}
            </Button>
          </Box>
        ) : (
          <Box component="form" onSubmit={handleRegisterSubmit} noValidate>
            <Grid container spacing={1.5}>
              <Grid item xs={12}>
                <TextField
                  fullWidth
                  size="small"
                  label="Full Name"
                  required
                  value={registerData.fullName}
                  onChange={(e) => {
                    setRegisterData((prev) => ({ ...prev, fullName: capitalizeWordsInput(e.target.value) }));
                    if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: '' }));
                  }}
                  onBlur={() =>
                    setRegisterData((prev) => ({ ...prev, fullName: capitalizeName(prev.fullName) }))
                  }
                  error={Boolean(errors.fullName)}
                  helperText={errors.fullName || ''}
                  disabled={loading}
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  fullWidth
                  size="small"
                  label="Email Address"
                  type="email"
                  required
                  value={registerData.email}
                  onChange={(e) => {
                    setRegisterData((prev) => ({ ...prev, email: e.target.value }));
                    if (errors.email) setErrors((prev) => ({ ...prev, email: '' }));
                  }}
                  error={Boolean(errors.email)}
                  helperText={errors.email || ''}
                  disabled={loading}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Username (Optional)"
                  value={registerData.username}
                  onChange={(e) => setRegisterData((prev) => ({ ...prev, username: e.target.value }))}
                  disabled={loading}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Phone (Optional)"
                  value={registerData.phoneNumber}
                  onChange={(e) => setRegisterData((prev) => ({ ...prev, phoneNumber: e.target.value }))}
                  disabled={loading}
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  fullWidth
                  size="small"
                  type={showRegPassword ? 'text' : 'password'}
                  label="Password"
                  required
                  value={registerData.password}
                  onChange={(e) => {
                    setRegisterData((prev) => ({ ...prev, password: e.target.value }));
                    if (errors.password) setErrors((prev) => ({ ...prev, password: '' }));
                  }}
                  error={Boolean(errors.password)}
                  helperText={errors.password || ''}
                  disabled={loading}
                  InputProps={{
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          aria-label="toggle password visibility"
                          onClick={() => setShowRegPassword((s) => !s)}
                          edge="end"
                          size="small"
                        >
                          {showRegPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  }}
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  fullWidth
                  size="small"
                  type={showRegConfirm ? 'text' : 'password'}
                  label="Confirm Password"
                  required
                  value={registerData.confirmPassword}
                  onChange={(e) => {
                    setRegisterData((prev) => ({ ...prev, confirmPassword: e.target.value }));
                    if (errors.confirmPassword) setErrors((prev) => ({ ...prev, confirmPassword: '' }));
                  }}
                  error={Boolean(errors.confirmPassword)}
                  helperText={errors.confirmPassword || ''}
                  disabled={loading}
                  InputProps={{
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          aria-label="toggle confirm password visibility"
                          onClick={() => setShowRegConfirm((s) => !s)}
                          edge="end"
                          size="small"
                        >
                          {showRegConfirm ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  }}
                />
              </Grid>
            </Grid>

            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={registerData.rememberMe}
                  onChange={(e) => setRegisterData((prev) => ({ ...prev, rememberMe: e.target.checked }))}
                  disabled={loading}
                />
              }
              label={
                <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.84rem' }}>
                  Save account for quick switching on this device
                </Typography>
              }
              sx={{ mt: 1, mb: 2 }}
            />

            <Button
              type="submit"
              fullWidth
              variant="contained"
              disabled={loading}
              startIcon={loading ? <CircularProgress size={18} color="inherit" /> : <HowToRegIcon />}
              sx={{ py: 1.1, fontWeight: 700, borderRadius: 2, textTransform: 'none' }}
            >
              {loading ? 'Creating Account...' : 'Create & Switch'}
            </Button>
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default AddAccountModal;
