import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { api, peek } from './api';

const DEFAULT_MINUTES = 5; // until the store's own setting has been loaded once

/**
 * Calls goHome() when the customer comes back after being away (other app, locked phone) for at least the
 * number of minutes the Super Admin set. A shorter absence leaves them on the screen they were on.
 * Only navigation changes: the login, the cart and the chosen branch are kept elsewhere.
 */
export default function useReturnHome(enabled, goHome) {
  const leftAt = useRef(null);
  const go = useRef(goHome);
  go.current = goHome;

  useEffect(() => {
    leftAt.current = null;
    if (!enabled) return undefined;
    const sub = AppState.addEventListener('change', (state) => {
      // 'inactive' (iOS: notification shade, incoming call banner) does not count as leaving.
      if (state === 'background') {
        if (leftAt.current === null) leftAt.current = Date.now();
      } else if (state === 'active' && leftAt.current !== null) {
        const away = Date.now() - leftAt.current;
        leftAt.current = null;
        const minutes = Number(peek('/store')?.returnHomeMinutes) || DEFAULT_MINUTES;
        if (away >= minutes * 60000) go.current();
        api('/store').catch(() => {}); // pick up a changed setting for next time
      }
    });
    return () => sub.remove();
  }, [enabled]);
}
