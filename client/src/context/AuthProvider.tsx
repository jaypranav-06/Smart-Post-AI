import { useState, useEffect, type ReactNode } from 'react';
import { AuthContext } from './AuthContext';
import type { AuthContextValue } from './AuthContext';
import type { User } from '../api/auth';
import { fetchMe } from '../api/auth';
import { setToken, getToken, clearToken } from '../api/tokenStore';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(() => Boolean(getToken()));

  // Rehydrate session from stored token on mount
  useEffect(() => {
    const token = getToken();
    if (!token) return;

    fetchMe()
      .then(setUser)
      .catch(() => clearToken())
      .finally(() => setIsLoading(false));
  }, []);

  const login: AuthContextValue['login'] = (token, u) => {
    setToken(token);
    setUser(u);
  };

  const logout: AuthContextValue['logout'] = () => {
    clearToken();
    setUser(null);
  };

  const updateUser: AuthContextValue['updateUser'] = (u, token) => {
    setToken(token);
    setUser(u);
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, login, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

