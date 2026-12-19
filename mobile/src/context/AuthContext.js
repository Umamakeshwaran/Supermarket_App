import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, clearApiCache, session, warmCache } from '../api';
import { registerForPush } from '../notifications';

const AuthContext = createContext(null);
const USER_KEY = 'fm_user';
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  const logout = useCallback(async () => {
    try {
      if (session.token) await api('/auth/me/push-token', { method: 'PUT', body: { token: null } });
    } catch {
      /* ignore */
    }
    await session.set(null);
    setUser(null);
    clearApiCache().catch(() => {});
  }, []);

  // Keep a copy of the signed-in user on the phone so the next app start can open instantly.
  useEffect(() => {
    if (!ready) return;
    if (user) AsyncStorage.setItem(USER_KEY, JSON.stringify(user)).catch(() => {});
    else AsyncStorage.removeItem(USER_KEY).catch(() => {});
  }, [user, ready]);

  useEffect(() => {
    session.onUnauthorized(() => {
      session.set(null);
      setUser(null);
    });
    (async () => {
      const [token, saved] = await Promise.all([session.load(), AsyncStorage.getItem(USER_KEY), warmCache()]);
      if (token && saved) {
        // Optimistic start: open the app with the saved profile, confirm with the server in the background.
        setUser(JSON.parse(saved));
        setReady(true);
        api('/auth/me')
          .then((d) => { setUser(d.user); registerForPush(); })
          .catch(async (e) => { if (e.status === 401) { await session.set(null); setUser(null); } });
        return;
      }
      if (token) {
        try {
          const d = await api('/auth/me');
          setUser(d.user);
          registerForPush();
        } catch (e) {
          if (e.status === 401) await session.set(null);
        }
      }
      setReady(true);
    })();
  }, []);

  const signIn = useCallback(async (path, body) => {
    const d = await api(path, { method: 'POST', body });
    await session.set(d.token);
    setUser(d.user);
    registerForPush();
    return d.user;
  }, []);

  const value = useMemo(
    () => ({
      user,
      ready,
      login: (mobile, password) => signIn('/auth/login', { mobile, password }),
      register: (data) => signIn('/auth/register', data),
      updateProfile: async (data) => {
        const d = await api('/auth/me', { method: 'PUT', body: data });
        setUser(d.user);
        return d.user;
      },
      logout,
    }),
    [user, ready, signIn, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
