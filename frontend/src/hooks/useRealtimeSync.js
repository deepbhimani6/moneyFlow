import { useEffect, useRef } from 'react';
import { useRealtime } from '../context/RealtimeContext';

/**
 * Subscribes a component/page to real-time sync updates for the given scopes.
 * Debounces bursts of events so each mutation triggers at most one silent refresh.
 */
export const useRealtimeSync = (
  scopes,
  callback,
  { enabled = true, debounceMs = 180, listenLocalEntryEvent = true } = {}
) => {
  const realtime = useRealtime();
  const callbackRef = useRef(callback);
  const timerRef = useRef(null);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const scopesKey = Array.isArray(scopes) ? scopes.join('|') : String(scopes || 'all');

  useEffect(() => {
    if (!enabled) return;

    const scheduleCallback = (detail) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (typeof callbackRef.current === 'function') {
          callbackRef.current(detail);
        }
      }, debounceMs);
    };

    const scopeList = scopesKey.split('|').filter(Boolean);
    const unsubscribe = realtime ? realtime.subscribe(scopeList, scheduleCallback) : () => {};

    const handleLocalEvent = () => {
      scheduleCallback({ type: 'local-event' });
    };

    if (listenLocalEntryEvent && typeof window !== 'undefined') {
      window.addEventListener('moneyflow-entry-created', handleLocalEvent);
    }

    return () => {
      unsubscribe();
      if (listenLocalEntryEvent && typeof window !== 'undefined') {
        window.removeEventListener('moneyflow-entry-created', handleLocalEvent);
      }
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [enabled, scopesKey, debounceMs, listenLocalEntryEvent, realtime]);
};

export default useRealtimeSync;
