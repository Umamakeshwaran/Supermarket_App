import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { io } from 'socket.io-client';
import { BASE_URL, session } from './api';

/**
 * Live updates for one open screen. `on` = { eventName: handler }. `refresh` runs when the connection comes (back) up,
 * when the app returns to the front, and every `pollMs` as a safety net, so nothing is missed while offline.
 */
export default function useLive(active, on, refresh, pollMs = 15000) {
  const cur = useRef({});
  cur.current = { on, refresh };
  const names = Object.keys(on).join();
  useEffect(() => {
    if (!active) return undefined;
    const again = () => { if (AppState.currentState !== 'background') cur.current.refresh(); };
    const socket = io(BASE_URL, { forceNew: true, auth: { token: session.token }, transports: ['websocket', 'polling'], reconnectionDelayMax: 5000, timeout: 10000 });
    socket.on('connect', again);
    names.split(',').forEach((n) => socket.on(n, (d) => cur.current.on[n]?.(d || {})));
    const poll = setInterval(again, pollMs);
    const app = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      again();
      if (!socket.connected) socket.connect();
    });
    return () => { clearInterval(poll); app.remove(); socket.disconnect(); };
  }, [active, names, pollMs]);
}
