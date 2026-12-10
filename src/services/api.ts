import type { CloudUser, NoodleEntry, WishItem } from '../types/noodle';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) {
    return path;
  }
  return `${API_BASE}${path}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(resolveApiUrl(path), {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError('无法连接云端服务器，请检查网络或确认后端已启动', 0);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `请求失败 (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export interface AuthResponse {
  token: string;
  storage: 'r2' | 'd1' | 'disk';
  user: CloudUser;
}

export function apiRegister(payload: {
  username: string;
  password: string;
  nickname?: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiLogin(payload: {
  username: string;
  password: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiMe(token: string): Promise<{ user: CloudUser; storage: 'r2' | 'd1' | 'disk' }> {
  return apiRequest('/api/auth/me', { method: 'GET' }, token);
}

export function apiLogout(token: string): Promise<{ ok: boolean }> {
  return apiRequest('/api/auth/logout', { method: 'POST' }, token);
}

export function apiUploadDataUrl(
  token: string,
  dataUrl: string
): Promise<{ id: string; url: string; backend: 'r2' | 'd1' | 'disk' }> {
  return apiRequest(
    '/api/uploads',
    {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    },
    token
  );
}

export interface SyncResponse {
  serverTime: number;
  storage: 'r2' | 'd1' | 'disk';
  entries: NoodleEntry[];
  wishes: WishItem[];
}

export function apiSync(
  token: string,
  payload: {
    since: number;
    entries: NoodleEntry[];
    wishes: WishItem[];
  }
): Promise<SyncResponse> {
  return apiRequest<SyncResponse>(
    '/api/sync',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}
