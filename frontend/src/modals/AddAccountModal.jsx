import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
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
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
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
  const fullNameRef = useRef(null);
  const emailRef = useRef(null);
  const regPasswordRef = useRef(null);
  const regConfirmRef = useRef(null);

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
      if (newErrors.fullName && fullNameRef.current) fullNameRef.current.focus();
      else if (newErrors.email && emailRef.current) emailRef.current.focus();
      else if (newErrors.password && regPasswordRef.current) regPasswordRef.current.focus();
      else if (newErrors.confirmPassword && regConfirmRef.current) regConfirmRef.current.focus();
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
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <form
        onSubmit={tab === 'login' ? handleLoginSubmit : handleRegisterSubmit}
        noValidate
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          minHeight: 0,
          overflow: 'hidden',
          flex: '1 1 auto',
        }}
      >
        <DialogTitle
          sx={{
            fontWeight: 700,
            pb: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>Add Another Account</span>
          <IconButton
            aria-label="close"
            onClick={handleClose}
            disabled={loading}
            size="small"
            sx={{
              color: (theme) => theme.palette.grey[500],
              '&:hover': { color: 'text.primary' },
            }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 2 }}>
          <Box sx={{ borderBottom: 1, borderColor: 'divider', mt: -1 }}>
            <Tabs value={tab} onChange={handleTabChange} variant="fullWidth">
              <Tab label="Sign In" value="login" sx={{ textTransform: 'none', fontWeight: 600 }} />
              <Tab label="Create Account" value="register" sx={{ textTransform: 'none', fontWeight: 600 }} />
            </Tabs>
          </Box>

          {infoMessage && <Alert severity="info">{infoMessage}</Alert>}

          {atLimit && !initialIdentifier && (
            <Alert severity="warning">
              Up to {maxAccounts} accounts can be saved on this device. Adding a new one will replace the oldest inactive account.
            </Alert>
          )}

          {error && <Alert severity="error">{error}</Alert>}

          {tab === 'login' ? (
            <>
              <TextField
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
                fullWidth
                required
              />

              <TextField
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
                fullWidth
                required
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
                    color="primary"
                    checked={loginData.rememberMe}
                    onChange={(e) => setLoginData((prev) => ({ ...prev, rememberMe: e.target.checked }))}
                    disabled={loading}
                  />
                }
                label={
                  <Typography variant="body2" color="text.secondary">
                    Save account for quick switching on this device
                  </Typography>
                }
              />
            </>
          ) : (
            <>
              <TextField
                label="Full Name"
                placeholder="e.g. John Doe"
                value={registerData.fullName}
                inputRef={fullNameRef}
                onChange={(e) => {
                  setRegisterData((prev) => ({ ...prev, fullName: capitalizeWordsInput(e.target.value) }));
                  if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: '' }));
                  if (error) setError('');
                }}
                onBlur={() =>
                  setRegisterData((prev) => ({ ...prev, fullName: capitalizeName(prev.fullName) }))
                }
                inputProps={{ style: { textTransform: 'capitalize' } }}
                error={Boolean(errors.fullName)}
                helperText={errors.fullName || ''}
                disabled={loading}
                fullWidth
                required
              />

              <TextField
                label="E-mail"
                type="email"
                placeholder="e.g. john@example.com"
                value={registerData.email}
                inputRef={emailRef}
                onChange={(e) => {
                  setRegisterData((prev) => ({ ...prev, email: e.target.value }));
                  if (errors.email) setErrors((prev) => ({ ...prev, email: '' }));
                  if (error) setError('');
                }}
                error={Boolean(errors.email)}
                helperText={errors.email || ''}
                disabled={loading}
                fullWidth
                required
              />

              <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2 }}>
                <TextField
                  label="Username (optional)"
                  placeholder="e.g. johndoe"
                  value={registerData.username}
                  onChange={(e) => setRegisterData((prev) => ({ ...prev, username: e.target.value }))}
                  disabled={loading}
                  fullWidth
                />
                <TextField
                  label="Phone Number (optional)"
                  placeholder="e.g. +91 9876543210"
                  value={registerData.phoneNumber}
                  onChange={(e) => setRegisterData((prev) => ({ ...prev, phoneNumber: e.target.value }))}
                  disabled={loading}
                  fullWidth
                />
              </Box>

              <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2 }}>
                <TextField
                  type={showRegPassword ? 'text' : 'password'}
                  label="Password"
                  placeholder="Min. 6 characters"
                  value={registerData.password}
                  inputRef={regPasswordRef}
                  onChange={(e) => {
                    setRegisterData((prev) => ({ ...prev, password: e.target.value }));
                    if (errors.password) setErrors((prev) => ({ ...prev, password: '' }));
                    if (error) setError('');
                  }}
                  error={Boolean(errors.password)}
                  helperText={errors.password || ''}
                  disabled={loading}
                  fullWidth
                  required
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

                <TextField
                  type={showRegConfirm ? 'text' : 'password'}
                  label="Confirm Password"
                  placeholder="Re-enter password"
                  value={registerData.confirmPassword}
                  inputRef={regConfirmRef}
                  onChange={(e) => {
                    setRegisterData((prev) => ({ ...prev, confirmPassword: e.target.value }));
                    if (errors.confirmPassword) setErrors((prev) => ({ ...prev, confirmPassword: '' }));
                    if (error) setError('');
                  }}
                  error={Boolean(errors.confirmPassword)}
                  helperText={errors.confirmPassword || ''}
                  disabled={loading}
                  fullWidth
                  required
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
              </Box>

              <FormControlLabel
                control={
                  <Checkbox
                    color="primary"
                    checked={registerData.rememberMe}
                    onChange={(e) => setRegisterData((prev) => ({ ...prev, rememberMe: e.target.checked }))}
                    disabled={loading}
                  />
                }
                label={
                  <Typography variant="body2" color="text.secondary">
                    Save account for quick switching on this device
                  </Typography>
                }
              />
            </>
          )}
        </DialogContent>

        <DialogActions sx={{ p: 2 }}>
          <Button onClick={handleClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={loading}
            startIcon={loading && <CircularProgress size={18} color="inherit" />}
          >
            {loading
              ? tab === 'login'
                ? 'Signing In...'
                : 'Creating...'
              : tab === 'login'
              ? 'Add Account'
              : 'Create Account'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export default AddAccountModal;
