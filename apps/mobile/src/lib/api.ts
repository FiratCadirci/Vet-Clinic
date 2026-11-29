import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

/**
 * API adresi: EXPO_PUBLIC_API_URL verilmişse o; yoksa Expo geliştirme sunucusunun çalıştığı
 * bilgisayarın IP'si (telefon aynı Wi-Fi'da olmalı) + 3000 portu.
 */
function resolveBaseUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env) return env.replace(/\/$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:3000/api`;
}

export const API_URL = resolveBaseUrl();
const ACCESS_KEY = 'vet.token';
const REFRESH_KEY = 'vet.refreshToken';

/** Sahip oturumu: kısa ömürlü erişim token'ı + tek kullanımlık yenileme token'ı (SecureStore). */
export const tokenStore = {
  get: () => SecureStore.getItemAsync(ACCESS_KEY),
  getRefresh: () => SecureStore.getItemAsync(REFRESH_KEY),
  set: async (accessToken: string, refreshToken: string) => {
    await SecureStore.setItemAsync(ACCESS_KEY, accessToken);
    await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
  },
  clear: async () => {
    await SecureStore.deleteItemAsync(ACCESS_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
  },
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let onUnauthorized: (() => void) | undefined;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

type Query = Record<string, string | number | boolean | undefined | null>;

interface ErrorBody {
  code?: string;
  message?: string | string[];
  details?: { fields?: Record<string, string> };
}

/** Doğrulama hatasında alan mesajları (Türkçe) gösterilir; yoksa sunucunun mesajı. */
function errorText(data: ErrorBody | null, status: number): string {
  const fields = data?.details?.fields ? Object.values(data.details.fields) : [];
  if (fields.length) return fields.join('\n');
  if (Array.isArray(data?.message)) return data.message.join('\n');
  return data?.message ?? `İstek başarısız (${status})`;
}

/** Aynı anda gelen 401'lerde tek yenileme isteği yapılır. */
let refreshing: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  const refreshToken = await tokenStore.getRefresh();
  if (!refreshToken) return false;
  try {
    const res = await fetch(`${API_URL}/portal/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { accessToken: string; refreshToken: string };
    await tokenStore.set(data.accessToken, data.refreshToken);
    return true;
  } catch {
    return false;
  }
}

function refreshOnce(): Promise<boolean> {
  refreshing ??= refreshSession().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function send(method: string, url: string, token: string | null, body: unknown): Promise<Response> {
  try {
    return await fetch(url, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, `Sunucuya ulaşılamadı (${API_URL})`);
  }
}

async function request<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  const qs = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  const url = `${API_URL}${path}${qs ? `?${qs}` : ''}`;
  const token = await tokenStore.get();
  let res = await send(method, url, token, body);
  if (res.status === 401 && token) {
    // Erişim token'ı 15 dk'da dolar: yenilenip istek bir kez tekrarlanır; yenileme de geçersizse oturum biter.
    if (await refreshOnce()) {
      res = await send(method, url, await tokenStore.get(), body);
    }
    if (res.status === 401) onUnauthorized?.();
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as ErrorBody | null;
    throw new ApiError(res.status, errorText(data, res.status), data?.code);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, undefined, query),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  delete: <T = void>(path: string) => request<T>('DELETE', path),
};
