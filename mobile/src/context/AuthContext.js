import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, clearApiCache, session, warmCache } from '../api';
import { registerForPush } from '../notifications';

const AuthContext = createContext(null);
const USER_KEY = 'fm_user';
const ADMIN_KEY = 'fm_admin';
const ADMIN_PUSH = '/admin/me/push-token';
const CUSTOMER_PUSH = '/auth/me/push-token';
export const useAuth = () => useContext(AuthContext);

/**
 * One signed-in person at a time: either a customer (`user`) or a store admin (`admin`).
 * Both use the same saved token; the server checks which role the token was issued for.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [admin, setAdmin] = useState(null);
  const [ready, setReady] = useState(false);

  const clear = useCallback(async () => {
    await session.set(null);
    setUser(null);
    setAdmin(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      if (session.token) await api(admin ? ADMIN_PUSH : CUSTOMER_PUSH, { method: 'PUT', body: { token: null } });
    } catch {
      /* ignore */
    }
    await clear();
    clearApiCache().catch(() => {});
  }, [admin, clear]);

  // Keep a copy of who is signed in on the phone so the next app start can open instantly.
  useEffect(() => {
    if (!ready) return;
    if (user) AsyncStorage.setItem(USER_KEY, JSON.stringify(user)).catch(() => {});
    else AsyncStorage.removeItem(USER_KEY).catch(() => {});
    if (admin) AsyncStorage.setItem(ADMIN_KEY, JSON.stringify(admin)).catch(() => {});
    else AsyncStorage.removeItem(ADMIN_KEY).catch(() => {});
  }, [user, admin, ready]);

  useEffect(() => {
    session.onUnauthorized(() => {
      session.set(null);
      setUser(null);
      setAdmin(null);
    });
    (async () => {
      const [token, savedUser, savedAdmin] = await Promise.all([
        session.load(),
        AsyncStorage.getItem(USER_KEY),
        AsyncStorage.getItem(ADMIN_KEY),
        warmCache(),
      ]);
      const onFail = async (e) => { if (e.status === 401) await clear(); };
      if (token && savedAdmin) {
        // Optimistic start: open with the saved profile, confirm with the server in the background.
        setAdmin(JSON.parse(savedAdmin));
        setReady(true);
        api('/admin/me').then((d) => { setAdmin(d.admin); registerForPush(ADMIN_PUSH); }).catch(onFail);
        return;
      }
      if (token && savedUser) {
        setUser(JSON.parse(savedUser));
        setReady(true);
        api('/auth/me').then((d) => { setUser(d.user); registerForPush(CUSTOMER_PUSH); }).catch(onFail);
        return;
      }
      if (token) {
        try {
          const d = await api('/auth/me');
          setUser(d.user);
          registerForPush(CUSTOMER_PUSH);
        } catch (e) {
          if (e.status === 401) await session.set(null);
        }
      }
      setReady(true);
    })();
  }, [clear]);

  const signIn = useCallback(async (path, body) => {
    const d = await api(path, { method: 'POST', body });
    await session.set(d.token);
    setAdmin(null);
    setUser(d.user);
    registerForPush(CUSTOMER_PUSH);
    return d.user;
  }, []);

  const adminLogin = useCallback(async (email, password) => {
    const d = await api('/admin/login', { method: 'POST', body: { email, password } });
    await session.set(d.token);
    setUser(null);
    setAdmin(d.admin);
    registerForPush(ADMIN_PUSH);
    return d.admin;
  }, []);

  const value = useMemo(
    () => ({
      user,
      admin,
      ready,
      login: (mobile, password) => signIn('/auth/login', { mobile, password }),
      register: (data) => signIn('/auth/register', data),
      adminLogin,
      setUser,
      updateProfile: async (data) => {
        const d = await api('/auth/me', { method: 'PUT', body: data });
        setUser(d.user);
        return d.user;
      },
      logout,
    }),
    [user, admin, ready, signIn, adminLogin, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
