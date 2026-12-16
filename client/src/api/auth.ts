import apiClient from './client';

export type User = {
  id: number;
  name: string;
  email: string;
  role: 'user' | 'admin';
  created_at: string;
  updated_at: string;
}

export type AuthResponse = {
  user: User;
  token: string;
}

export async function registerUser(name: string, email: string, password: string): Promise<AuthResponse> {
  const res = await apiClient.post<AuthResponse>('/auth/register', { name, email, password });
  return res.data;
}

export async function loginUser(email: string, password: string): Promise<AuthResponse> {
  const res = await apiClient.post<AuthResponse>('/auth/login', { email, password });
  return res.data;
}

export async function fetchMe(): Promise<User> {
  const res = await apiClient.get<{ user: User }>('/auth/me');
  return res.data.user;
}

export async function updateProfile(data: { name?: string; email?: string }): Promise<{ user: User; token: string }> {
  const res = await apiClient.patch<{ user: User; token: string }>('/auth/profile', data);
  return res.data;
}

export async function forgotPassword(email: string): Promise<void> {
  await apiClient.post('/auth/forgot-password', { email });
}

export async function resetPassword(token: string, password: string): Promise<void> {
  await apiClient.post('/auth/reset-password', { token, password });
}

// Everything stored about the signed-in user, as a JSON file the browser downloads.
export async function downloadMyData(): Promise<void> {
  const res = await apiClient.get('/auth/me/export', { responseType: 'blob' });
  const name = /filename="([^"]+)"/.exec(String(res.headers['content-disposition'] ?? ''))?.[1] ?? 'smartpost-data.json';
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// Permanently deletes the signed-in account; the password confirms it.
export async function deleteMyAccount(password: string): Promise<void> {
  await apiClient.delete('/auth/me', { data: { password } });
}
