import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/api';

const AuthContext = createContext(null);

const TOKEN_KEY = 'moneyflow_token';
const USER_KEY = 'moneyflow_user';
const PROFILE_KEY = 'moneyflow_profile';
const ACCOUNTS_KEY = 'moneyflow_accounts';
export const MAX_SAVED_ACCOUNTS = 5;

const getAccountId = (userObj) => {
  if (!userObj) return '';
  return String(userObj._id || userObj.id || '').trim();
};

const readSavedAccounts = () => {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const cleaned = [];
    for (const item of parsed) {
      if (!item || !item.token || !item.user) continue;
      const id = String(item.id || getAccountId(item.user) || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      cleaned.push({
        id,
        token: item.token,
        user: item.user,
        lastUsedAt: Number(item.lastUsedAt) || Date.now(),
      });
    }
    return cleaned.slice(0, MAX_SAVED_ACCOUNTS);
  } catch {
    return [];
  }
};

const writeSavedAccounts = (accounts) => {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage quota errors
  }
};

const upsertSavedAccount = (accounts, token, user) => {
  const id = getAccountId(user);
  if (!id || !token) return accounts;

  const now = Date.now();
  const existingIndex = accounts.findIndex((acc) => acc.id === id);

  if (existingIndex !== -1) {
    const next = [...accounts];
    next[existingIndex] = {
      id,
      token,
      user,
      lastUsedAt: now,
    };
    return next;
  }

  let next = [...accounts, { id, token, user, lastUsedAt: now }];
  if (next.length > MAX_SAVED_ACCOUNTS) {
    // Drop the oldest-used account that is not the newly added one
    const oldest = next
      .filter((acc) => acc.id !== id)
      .sort((a, b) => (a.lastUsedAt || 0) - (b.lastUsedAt || 0))[0];
    if (oldest) {
      next = next.filter((acc) => acc.id !== oldest.id);
    } else {
      next = next.slice(-MAX_SAVED_ACCOUNTS);
    }
  }
  return next;
};

const syncActiveSessionStorage = (token, user) => {
  try {
    if (token && user) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
      localStorage.setItem(PROFILE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem(PROFILE_KEY);
    }
  } catch {
    // ignore storage errors
  }
};

const isMailQuery = (search) => {
  const urlParams = new URLSearchParams(search || '');
  return (
    urlParams.get('from') === 'mail' ||
    urlParams.get('source') === 'mail' ||
    urlParams.get('mail') === 'true' ||
    urlParams.get('invited') === 'true' ||
    urlParams.get('invite') === 'true'
  );
};

const getInitialSessionState = () => {
  let savedAccounts = readSavedAccounts();
  let activeToken = null;
  let activeUser = null;

  try {
    activeToken = localStorage.getItem(TOKEN_KEY) || null;
    const rawUser = localStorage.getItem(USER_KEY);
    activeUser = rawUser ? JSON.parse(rawUser) : null;
  } catch {
    activeToken = null;
    activeUser = null;
  }

  // Migrate pre-existing single-account session into saved accounts list
  if (activeToken && activeUser && getAccountId(activeUser)) {
    const exists = savedAccounts.some((acc) => acc.id === getAccountId(activeUser));
    if (!exists) {
      savedAccounts = upsertSavedAccount(savedAccounts, activeToken, activeUser);
      writeSavedAccounts(savedAccounts);
    }
  }

  if (typeof window !== 'undefined' && isMailQuery(window.location.search)) {
    const urlParams = new URLSearchParams(window.location.search);
    const emailParam = (urlParams.get('email') || '').toLowerCase().trim();
    const isInvite = urlParams.get('invited') === 'true' || urlParams.get('invite') === 'true';

    if (!isInvite && emailParam) {
      const matched = savedAccounts.find(
        (acc) => (acc.user?.email || '').toLowerCase().trim() === emailParam
      );
      if (matched) {
        syncActiveSessionStorage(matched.token, matched.user);
        return {
          accounts: savedAccounts,
          token: matched.token,
          user: matched.user,
        };
      }
    }

    // Clear only the active session so the user lands on auth page, keeping saved accounts intact
    syncActiveSessionStorage(null, null);
    return {
      accounts: savedAccounts,
      token: null,
      user: null,
    };
  }

  return {
    accounts: savedAccounts,
    token: activeToken,
    user: activeUser,
  };
};

export const AuthProvider = ({ children }) => {
  const [initialState] = useState(() => getInitialSessionState());
  const [accounts, setAccounts] = useState(initialState.accounts);
  const [token, setToken] = useState(initialState.token);
  const [user, setUser] = useState(initialState.user);
  // Render immediately when session is already cached locally (or absent); verify token in background
  const [loading, setLoading] = useState(() => Boolean(initialState.token && !initialState.user));

  const [addAccountModal, setAddAccountModal] = useState({
    open: false,
    mode: 'login',
    initialIdentifier: '',
    infoMessage: '',
  });

  const [switchFeedback, setSwitchFeedback] = useState({
    open: false,
    message: '',
    severity: 'success',
  });

  const triggerSwitchFeedback = useCallback((message, severity = 'success') => {
    setSwitchFeedback({ open: true, message, severity });
  }, []);

  const clearSwitchFeedback = useCallback(() => {
    setSwitchFeedback((prev) => ({ ...prev, open: false }));
  }, []);

  const openAddAccountModal = useCallback((options = {}) => {
    setAddAccountModal({
      open: true,
      mode: options.mode || 'login',
      initialIdentifier: options.initialIdentifier || '',
      infoMessage: options.infoMessage || '',
    });
  }, []);

  const closeAddAccountModal = useCallback(() => {
    setAddAccountModal({
      open: false,
      mode: 'login',
      initialIdentifier: '',
      infoMessage: '',
    });
  }, []);

  const commitActiveAccount = useCallback((nextToken, nextUser, { remember = true } = {}) => {
    syncActiveSessionStorage(nextToken, nextUser);
    setToken(nextToken);
    setUser(nextUser);

    if (remember && nextToken && nextUser) {
      setAccounts((prev) => {
        const updated = upsertSavedAccount(prev, nextToken, nextUser);
        writeSavedAccounts(updated);
        return updated;
      });
    }
  }, []);

  // Verify active session on initial application load
  useEffect(() => {
    let isMounted = true;

    const checkAuth = async () => {
      const storedToken = localStorage.getItem(TOKEN_KEY);
      if (!storedToken) {
        // Silently wake up backend while user is on Login/Register screen
        fetch('/api/health').catch(() => {});
        if (isMounted) setLoading(false);
        return;
      }

      try {
        const res = await authService.getMe();
        if (isMounted && res.success && res.user) {
          syncActiveSessionStorage(storedToken, res.user);
          setUser(res.user);
          setAccounts((prev) => {
            const activeId = getAccountId(res.user);
            if (!prev.some((acc) => acc.id === activeId)) {
              return prev;
            }
            const updated = upsertSavedAccount(prev, storedToken, res.user);
            writeSavedAccounts(updated);
            return updated;
          });
        }
      } catch (err) {
        console.warn('[Auth Verify Error]:', err.response?.data?.message || err.message);
        if (err.response?.status === 401) {
          const expiredId = getAccountId(user);
          syncActiveSessionStorage(null, null);
          if (isMounted) {
            if (expiredId) {
              setAccounts((prev) => {
                const filtered = prev.filter((acc) => acc.id !== expiredId);
                writeSavedAccounts(filtered);
                return filtered;
              });
            }
            setUser(null);
            setToken(null);
          }
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    checkAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  const login = useCallback(async (identifier, password, options = {}) => {
    const rememberMe = options.rememberMe !== false;
    try {
      const res = await authService.login({ identifier, password });
      if (res.success && res.token && res.user) {
        commitActiveAccount(res.token, res.user, { remember: rememberMe });
        return { success: true, user: res.user };
      }
      return { success: false, message: res.message || 'Login failed' };
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Failed to sign in. Please try again.';
      return { success: false, message };
    }
  }, [commitActiveAccount]);

  const register = useCallback(async (userData, options = {}) => {
    const rememberMe = options.rememberMe !== false;
    try {
      const res = await authService.register(userData);
      if (res.success && res.token && res.user) {
        commitActiveAccount(res.token, res.user, { remember: rememberMe });
        return { success: true, user: res.user };
      }
      return { success: false, message: res.message || 'Registration failed' };
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Failed to create account. Please try again.';
      return { success: false, message };
    }
  }, [commitActiveAccount]);

  const switchAccount = useCallback(async (accountId, options = {}) => {
    const { openModalOnReauth = true } = options;
    const targetId = String(accountId || '').trim();
    if (!targetId) {
      return { success: false, message: 'Invalid account.' };
    }

    const currentAccounts = readSavedAccounts();
    const target = currentAccounts.find((acc) => acc.id === targetId);
    if (!target) {
      return { success: false, message: 'Saved account not found.' };
    }

    if (targetId === getAccountId(user) && token) {
      return { success: true, user, alreadyActive: true };
    }

    try {
      const res = await authService.getMeWithToken(target.token);
      if (res.success && res.user) {
        commitActiveAccount(target.token, res.user, { remember: true });
        triggerSwitchFeedback(`Switched to ${res.user.fullName || res.user.email}`);
        return { success: true, user: res.user };
      }
      return { success: false, message: res.message || 'Could not switch account.' };
    } catch (err) {
      if (err.response?.status === 401) {
        const filtered = currentAccounts.filter((acc) => acc.id !== targetId);
        writeSavedAccounts(filtered);
        setAccounts(filtered);

        const targetName = target.user?.fullName || target.user?.email || 'this account';
        const identifier = target.user?.email || target.user?.username || '';
        if (openModalOnReauth) {
          openAddAccountModal({
            mode: 'login',
            initialIdentifier: identifier,
            infoMessage: `Session expired for ${targetName}. Please enter your password to sign back in.`,
          });
        }
        return {
          success: false,
          requiresReauth: true,
          identifier,
          message: `Session expired for ${targetName}. Please sign in again.`,
        };
      }

      // Network / offline fallback: switch using cached user snapshot
      commitActiveAccount(target.token, target.user, { remember: true });
      triggerSwitchFeedback(`Switched to ${target.user?.fullName || target.user?.email || 'account'}`);
      return { success: true, user: target.user, offline: true };
    }
  }, [user, token, commitActiveAccount, triggerSwitchFeedback, openAddAccountModal]);

  const clearActiveSession = useCallback(() => {
    syncActiveSessionStorage(null, null);
    setToken(null);
    setUser(null);
  }, []);

  const logout = useCallback(async () => {
    const activeId = getAccountId(user);
    const activeName = user?.fullName || user?.email || 'account';
    const currentAccounts = readSavedAccounts();
    let remaining = activeId
      ? currentAccounts.filter((acc) => acc.id !== activeId)
      : currentAccounts;

    writeSavedAccounts(remaining);
    setAccounts(remaining);

    // If other saved accounts exist, try switching to the most recently used valid one
    const candidates = [...remaining].sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0));
    for (const candidate of candidates) {
      try {
        const res = await authService.getMeWithToken(candidate.token);
        if (res.success && res.user) {
          commitActiveAccount(candidate.token, res.user, { remember: true });
          triggerSwitchFeedback(
            `Signed out of ${activeName}. Switched to ${res.user.fullName || res.user.email}.`
          );
          return { switched: true, user: res.user };
        }
      } catch (err) {
        if (err.response?.status === 401) {
          remaining = remaining.filter((acc) => acc.id !== candidate.id);
          writeSavedAccounts(remaining);
          setAccounts(remaining);
          continue;
        }
        // Non-401 (e.g. offline): still switch locally to cached account
        commitActiveAccount(candidate.token, candidate.user, { remember: true });
        triggerSwitchFeedback(
          `Signed out of ${activeName}. Switched to ${candidate.user?.fullName || candidate.user?.email}.`
        );
        return { switched: true, user: candidate.user };
      }
    }

    syncActiveSessionStorage(null, null);
    setToken(null);
    setUser(null);
    return { switched: false };
  }, [user, commitActiveAccount, triggerSwitchFeedback]);

  const logoutAll = useCallback(() => {
    writeSavedAccounts([]);
    setAccounts([]);
    syncActiveSessionStorage(null, null);
    setToken(null);
    setUser(null);
  }, []);

  const removeOtherAccounts = useCallback(() => {
    const activeId = getAccountId(user);
    const currentAccounts = readSavedAccounts();
    const otherCount = currentAccounts.filter((acc) => acc.id !== activeId).length;
    const kept = activeId ? currentAccounts.filter((acc) => acc.id === activeId) : [];
    writeSavedAccounts(kept);
    setAccounts(kept);
    if (otherCount > 0) {
      triggerSwitchFeedback(
        `Removed ${otherCount} other ${otherCount === 1 ? 'account' : 'accounts'} from this device.`,
        'info'
      );
    }
    return { success: true, removedCount: otherCount };
  }, [user, triggerSwitchFeedback]);

  const removeAccount = useCallback(async (accountId) => {
    const targetId = String(accountId || '').trim();
    if (!targetId) return { success: false };

    if (targetId === getAccountId(user)) {
      return logout();
    }

    const currentAccounts = readSavedAccounts();
    const target = currentAccounts.find((acc) => acc.id === targetId);
    const updated = currentAccounts.filter((acc) => acc.id !== targetId);
    writeSavedAccounts(updated);
    setAccounts(updated);
    if (target?.user) {
      triggerSwitchFeedback(`Removed ${target.user.fullName || target.user.email} from this device.`, 'info');
    }
    return { success: true };
  }, [user, logout, triggerSwitchFeedback]);

  const forgotPassword = useCallback(async (email) => {
    try {
      const res = await authService.forgotPassword(email);
      return res;
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Error processing password reset request.';
      return { success: false, message };
    }
  }, []);

  const verifyResetToken = useCallback(async (resetToken) => {
    try {
      const res = await authService.verifyResetToken(resetToken);
      return res;
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Invalid or expired reset token.';
      return { success: false, message };
    }
  }, []);

  const resetPassword = useCallback(async (resetToken, newPassword) => {
    try {
      const res = await authService.resetPassword({ token: resetToken, newPassword });
      return res;
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Failed to reset password.';
      return { success: false, message };
    }
  }, []);

  const updateCurrentUser = useCallback((updatedUserData) => {
    setUser((prev) => {
      const updated = { ...prev, ...updatedUserData };
      try {
        localStorage.setItem(USER_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      const activeId = getAccountId(updated);
      if (activeId) {
        setAccounts((prevAccs) => {
          if (!prevAccs.some((acc) => acc.id === activeId)) return prevAccs;
          const nextAccs = prevAccs.map((acc) =>
            acc.id === activeId ? { ...acc, user: { ...acc.user, ...updatedUserData } } : acc
          );
          writeSavedAccounts(nextAccs);
          return nextAccs;
        });
      }
      return updated;
    });
  }, []);

  const isAuthenticated = Boolean(token && user);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        accounts,
        maxAccounts: MAX_SAVED_ACCOUNTS,
        loading,
        isAuthenticated,
        login,
        register,
        switchAccount,
        removeAccount,
        removeOtherAccounts,
        logout,
        logoutAll,
        clearActiveSession,
        forgotPassword,
        verifyResetToken,
        resetPassword,
        updateCurrentUser,
        addAccountModal,
        openAddAccountModal,
        closeAddAccountModal,
        switchFeedback,
        triggerSwitchFeedback,
        clearSwitchFeedback,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
