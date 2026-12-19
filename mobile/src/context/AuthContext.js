import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, session } from '../api';
import { registerForPush } from '../notifications';

const AuthContext = createContext(null);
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
  }, []);

  useEffect(() => {
    session.onUnauthorized(() => {
      session.set(null);
      setUser(null);
    });
    (async () => {
      if (await session.load()) {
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
