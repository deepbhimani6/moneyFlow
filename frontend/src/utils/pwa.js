import { useState, useEffect, useCallback } from 'react';

const STANDALONE_DISPLAY_MODES = [
  '(display-mode: standalone)',
  '(display-mode: fullscreen)',
  '(display-mode: window-controls-overlay)',
];

const BROWSER_DISPLAY_MODE = '(display-mode: browser)';

let deferredInstallPrompt = null;
let listenerInitialized = false;
const promptSubscribers = new Set();

const notifyPromptSubscribers = () => {
  promptSubscribers.forEach((cb) => cb(deferredInstallPrompt));
};

/**
 * Registers global PWA install listeners once at app startup so
 * `beforeinstallprompt` is never missed while on /login or public routes.
 */
export const initPwaInstallListener = () => {
  if (listenerInitialized || typeof window === 'undefined') return;
  listenerInitialized = true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    notifyPromptSubscribers();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    notifyPromptSubscribers();
  });
};

// Initialize immediately on module load as well
initPwaInstallListener();

/**
 * Returns true ONLY when running inside the installed PWA / standalone app window,
 * and false whenever viewing the app via a browser URL (including links opened
 * from WhatsApp/Gmail/etc. with android-app:// referrer or OEM/in-app browsers).
 */
export const isStandaloneApp = () => {
  if (typeof window === 'undefined') return false;

  // iOS Safari "Add to Home Screen" standalone web app
  if (window.navigator?.standalone === true) {
    return true;
  }

  if (typeof window.matchMedia === 'function') {
    // Explicitly inside a normal browser tab
    if (window.matchMedia(BROWSER_DISPLAY_MODE).matches) {
      return false;
    }

    // Running inside an installed PWA window on Android / Desktop / iOS 16+
    if (STANDALONE_DISPLAY_MODES.some((query) => window.matchMedia(query).matches)) {
      return true;
    }
  }

  return false;
};

/**
 * React hook that reactively tracks whether the app is running in standalone mode,
 * updating immediately if a browser tab transitions into an installed app window.
 */
export const useIsStandaloneApp = () => {
  const [isStandalone, setIsStandalone] = useState(isStandaloneApp);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    const updateStandalone = () => setIsStandalone(isStandaloneApp());
    updateStandalone();

    const queries = [BROWSER_DISPLAY_MODE, ...STANDALONE_DISPLAY_MODES];
    const mediaQueries = queries.map((query) => window.matchMedia(query));
    mediaQueries.forEach((mq) => {
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', updateStandalone);
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(updateStandalone);
      }
    });

    window.addEventListener('pageshow', updateStandalone);

    return () => {
      window.removeEventListener('pageshow', updateStandalone);
      mediaQueries.forEach((mq) => {
        if (typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', updateStandalone);
        } else if (typeof mq.removeListener === 'function') {
          mq.removeListener(updateStandalone);
        }
      });
    };
  }, []);

  return isStandalone;
};

/**
 * React hook exposing the captured `beforeinstallprompt` event and a trigger helper.
 */
export const usePwaInstallPrompt = () => {
  const [promptEvent, setPromptEvent] = useState(() => deferredInstallPrompt);

  useEffect(() => {
    initPwaInstallListener();
    setPromptEvent(deferredInstallPrompt);

    const subscriber = (nextPrompt) => setPromptEvent(nextPrompt);
    promptSubscribers.add(subscriber);
    return () => {
      promptSubscribers.delete(subscriber);
    };
  }, []);

  const triggerNativeInstall = useCallback(async () => {
    const activePrompt = deferredInstallPrompt || promptEvent;
    if (!activePrompt) return false;

    try {
      await activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;
      if (outcome === 'accepted') {
        deferredInstallPrompt = null;
        notifyPromptSubscribers();
      }
      return true;
    } catch {
      deferredInstallPrompt = null;
      notifyPromptSubscribers();
      return false;
    }
  }, [promptEvent]);

  return {
    canNativeInstall: Boolean(promptEvent),
    triggerNativeInstall,
  };
};
