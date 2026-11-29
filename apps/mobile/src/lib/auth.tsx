import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setUnauthorizedHandler, tokenStore } from './api';
import { unregisterPushDeviceAsync } from './push';
import type { ApiOwnerAuth, ApiOwnerProfile } from './types';

/** Hayvan sahibi hesabı (klinik personeli bu uygulamaya giremez: sahip token'ı ayrı türdedir). */
export interface Me {
  id: string;
  email: string;
  fullName: string;
  phone: string;
}

interface AuthState {
  user: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (dto: { fullName: string; email: string; phone: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const toMe = (p: ApiOwnerProfile): Me => ({ id: p.id, email: p.email, fullName: p.fullName, phone: p.phone });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  /** Oturum sonu. Kullanıcı çıkışında cihaz push kaydı silinir ve yenileme token'ı iptal edilir (oturum hâlâ geçerliyken). */
  const endSession = useCallback(
    async (userInitiated: boolean) => {
      if (userInitiated) {
        await unregisterPushDeviceAsync();
        const refreshToken = await tokenStore.getRefresh();
        await api.post('/portal/auth/logout', { refreshToken }).catch(() => undefined);
      }
      await tokenStore.clear();
      setUser(null);
      qc.clear();
    },
    [qc],
  );
  const logout = useCallback(() => endSession(true), [endSession]);

  useEffect(() => {
    // 401 (yenileme de başarısız): oturum zaten geçersiz; push kaydı bir sonraki girişte güncellenir.
    setUnauthorizedHandler(() => void endSession(false));
    (async () => {
      try {
        if (await tokenStore.get()) setUser(toMe(await api.get<ApiOwnerProfile>('/portal/auth/me')));
      } catch {
        await tokenStore.clear();
      } finally {
        setLoading(false);
      }
    })();
  }, [endSession]);

  const accept = useCallback(async (s: ApiOwnerAuth) => {
    await tokenStore.set(s.accessToken, s.refreshToken);
    setUser(toMe(s.owner));
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      login: async (email, password) => accept(await api.post<ApiOwnerAuth>('/portal/auth/login', { email, password })),
      register: async (dto) => accept(await api.post<ApiOwnerAuth>('/portal/auth/register', dto)),
      logout,
    }),
    [user, loading, accept, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('AuthProvider eksik');
  return ctx;
}
