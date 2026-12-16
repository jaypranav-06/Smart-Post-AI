import axios from 'axios';
import { getToken, clearToken } from './tokenStore';

// Axios instance — all API calls go through here so the base URL and auth
// header are set in one place rather than repeated across the app.
const apiClient = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
  // A stuck request ends in an error the user can retry instead of an endless spinner.
  timeout: 60_000,
});

// Attach the JWT from the module-level token store on every request.
// The token is held in memory (not localStorage) to reduce XSS exposure.
// Trade-off: the token is lost on page refresh — the user will need to log
// in again. An httpOnly cookie approach would be more robust but adds
// backend complexity; this is revisited in a later sprint.
// HOW IT WORKS - Send token: the browser adds the login token to every request it sends to the server.
apiClient.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    // If the server rejects the token as invalid or expired on protected calls, clear it
    if (error.response?.status === 401 && !error.config?.url?.includes('/auth/login')) {
      clearToken();
    }
    return Promise.reject(error);
  },
);

export default apiClient;
