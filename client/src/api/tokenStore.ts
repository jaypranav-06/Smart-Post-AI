const TOKEN_KEY = 'smartpost_token';

let _token: string | null = null;

try {
  if (typeof window !== 'undefined' && window.localStorage) {
    _token = window.localStorage.getItem(TOKEN_KEY);
  }
} catch {
  // localStorage disabled or in private mode
}

export function setToken(token: string): void {
  _token = token;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TOKEN_KEY, token);
    }
  } catch {
    // Ignore storage error
  }
}

export function getToken(): string | null {
  if (!_token) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        _token = window.localStorage.getItem(TOKEN_KEY);
      }
    } catch {
      // Ignore
    }
  }
  return _token;
}

export function clearToken(): void {
  _token = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore
  }
}
