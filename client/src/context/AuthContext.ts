import { createContext } from 'react';
import type { User } from '../api/auth';

export type AuthContextValue = {
  user: User | null;
  isLoading: boolean;
  login: (token: string, user: User) => void;
  logout: () => void;
  updateUser: (user: User, token: string) => void;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export { useAuth } from './useAuth';
export { AuthProvider } from './AuthProvider';
