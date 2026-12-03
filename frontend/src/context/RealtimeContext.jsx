import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { authService } from '../services/api';

const RealtimeContext = createContext(null);

const showBrowserNotification = async (notification) => {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;

  const title = notification?.title || 'MoneyFlow Update';
  const body = notification?.message || 'You have a new update.';
  const options = {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: notification?._id ? `mf-${notification._id}` : undefined,
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return;
      }
    }
    new window.Notification(title, options);
  } catch {
    // Ignore notification permission / platform errors
  }
};

export const RealtimeProvider = ({ children }) => {
  const { token, user, isAuthenticated, clearActiveSession, triggerSwitchFeedback } = useAuth();
  const [connected, setConnected] = useState(false);

  const subscribersRef = useRef(new Set());
  const seenNotificationIdsRef = useRef(new Set());
  const lastResumeSyncRef = useRef(0);
  const hasConnectedOnceRef = useRef(false);
  const sseConnectedRef = useRef(false);
  const reconnectTriggerRef = useRef(null);

  const userIdStr = user?._id ? String(user._id) : '';

  const dispatchToSubscribers = useCallback((incomingScopes = ['all'], detail = {}) => {
    const scopeList = Array.isArray(incomingScopes) && incomingScopes.length > 0 ? incomingScopes : ['all'];
    const isAll = scopeList.includes('all');

    for (const sub of Array.from(subscribersRef.current)) {
      const subScopes = sub.scopes;
      const matches =
        isAll ||
        !subScopes ||
        subScopes.length === 0 ||
        subScopes.includes('all') ||
        subScopes.some((s) => scopeList.includes(s));

      if (matches) {
        try {
          sub.callback(detail);
        } catch (err) {
          console.warn('[Realtime Subscriber Error]:', err?.message);
        }
      }
    }
  }, []);

  const subscribe = useCallback((scopes, callback) => {
    const entry = {
      scopes: Array.isArray(scopes) ? scopes : [scopes],
      callback,
    };
    subscribersRef.current.add(entry);
    return () => {
      subscribersRef.current.delete(entry);
    };
  }, []);

  const triggerSync = useCallback(
    (scopes = ['all'], detail = { type: 'manual' }) => {
      dispatchToSubscribers(scopes, detail);
    },
    [dispatchToSubscribers]
  );

  // Main SSE connection lifecycle (restarts automatically on account switch / token change)
  useEffect(() => {
    if (!isAuthenticated || !token) {
      sseConnectedRef.current = false;
      setConnected(false);
      hasConnectedOnceRef.current = false;
      return;
    }

    let cancelled = false;
    let activeController = null;
    let retryTimeout = null;
    let attempt = 0;

    const handleIncomingEvent = (eventName, rawData) => {
      if (!rawData) return;
      let data = null;
      try {
        data = JSON.parse(rawData);
      } catch {
        return;
      }

      if (eventName === 'connected') {
        attempt = 0;
        sseConnectedRef.current = true;
        setConnected(true);
        if (hasConnectedOnceRef.current) {
          dispatchToSubscribers(['all'], { type: 'reconnect' });
        }
        hasConnectedOnceRef.current = true;
        return;
      }

      if (data?.type === 'session-revoked') {
        cancelled = true;
        clearActiveSession();
        triggerSwitchFeedback('Your session ended because your account access was removed.', 'warning');
        return;
      }

      if (data?.type === 'notification' && data?.notification) {
        const notif = data.notification;
        const notifId = notif._id ? String(notif._id) : '';
        const isFromOtherUser =
          notif.creatorUserId && userIdStr && String(notif.creatorUserId) !== userIdStr;

        if (isFromOtherUser && (!notifId || !seenNotificationIdsRef.current.has(notifId))) {
          if (notifId) {
            seenNotificationIdsRef.current.add(notifId);
            if (seenNotificationIdsRef.current.size > 200) {
              const first = seenNotificationIdsRef.current.values().next().value;
              seenNotificationIdsRef.current.delete(first);
            }
          }

          const amountText = Number(notif.amount) > 0 ? ` (₹${notif.amount})` : '';
          const actorText = notif.creatorName ? ` from ${notif.creatorName}` : '';
          triggerSwitchFeedback(`${notif.title || 'New Update'}${amountText}${actorText}`, 'info');

          if (typeof document !== 'undefined' && document.hidden) {
            showBrowserNotification(notif);
          }
        }
      }

      dispatchToSubscribers(data?.scopes || ['all'], data);
    };

    const connect = async () => {
      if (cancelled) return;
      if (activeController) {
        activeController.abort();
      }
      activeController = new AbortController();

      try {
        const response = await fetch('/api/events/stream', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
          },
          cache: 'no-store',
          signal: activeController.signal,
        });

        if (response.status === 401) {
          sseConnectedRef.current = false;
          setConnected(false);
          try {
            await authService.getMe();
          } catch (authErr) {
            if (authErr?.response?.status === 401) {
              clearActiveSession();
              cancelled = true;
              return;
            }
          }
          throw new Error('Unauthorized SSE stream');
        }

        if (!response.ok || !response.body) {
          throw new Error(`SSE stream failed with status ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

          let boundaryIdx;
          while ((boundaryIdx = buffer.indexOf('\n\n')) !== -1) {
            const rawBlock = buffer.slice(0, boundaryIdx);
            buffer = buffer.slice(boundaryIdx + 2);

            if (!rawBlock.trim()) continue;

            let eventName = 'message';
            const dataLines = [];
            for (const line of rawBlock.split('\n')) {
              if (line.startsWith(':')) continue; // heartbeat comment
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trimStart());
              }
            }

            if (dataLines.length > 0) {
              handleIncomingEvent(eventName, dataLines.join('\n'));
            }
          }
        }
      } catch (err) {
        if (err?.name === 'AbortError' || cancelled) return;
      } finally {
        sseConnectedRef.current = false;
        if (!cancelled) {
          setConnected(false);
          const delay = Math.min(15000, 1500 * Math.pow(1.6, Math.min(attempt, 5)));
          attempt += 1;
          clearTimeout(retryTimeout);
          retryTimeout = setTimeout(() => {
            if (!cancelled) connect();
          }, delay);
        }
      }
    };

    reconnectTriggerRef.current = () => {
      if (cancelled || sseConnectedRef.current) return;
      clearTimeout(retryTimeout);
      attempt = 0;
      connect();
    };

    connect();

    return () => {
      cancelled = true;
      reconnectTriggerRef.current = null;
      sseConnectedRef.current = false;
      setConnected(false);
      clearTimeout(retryTimeout);
      if (activeController) {
        activeController.abort();
      }
    };
  }, [isAuthenticated, token, userIdStr, clearActiveSession, triggerSwitchFeedback, dispatchToSubscribers]);

  // Resume sync on tab visibility, window focus, network reconnect, plus fallback polling when SSE is down
  useEffect(() => {
    if (!isAuthenticated || !token) return;

    const triggerResumeSync = (reason) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastResumeSyncRef.current < 2000) return;
      lastResumeSyncRef.current = now;

      if (!sseConnectedRef.current && reconnectTriggerRef.current) {
        reconnectTriggerRef.current();
      }
      dispatchToSubscribers(['all'], { type: reason });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerResumeSync('visibility');
      }
    };
    const handleFocus = () => triggerResumeSync('focus');
    const handleOnline = () => triggerResumeSync('online');

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);

    // Fallback polling only while SSE is disconnected (e.g. restrictive network/proxy)
    const fallbackInterval = setInterval(() => {
      if (
        !sseConnectedRef.current &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        dispatchToSubscribers(['all'], { type: 'fallback-poll' });
      }
    }, 12000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      clearInterval(fallbackInterval);
    };
  }, [isAuthenticated, token, dispatchToSubscribers]);

  return (
    <RealtimeContext.Provider
      value={{
        connected,
        subscribe,
        triggerSync,
      }}
    >
      {children}
    </RealtimeContext.Provider>
  );
};

export const useRealtime = () => {
  return useContext(RealtimeContext);
};
