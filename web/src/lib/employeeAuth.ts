import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import axios, { type AxiosInstance } from 'axios';
import { API_BASE as API, createPortalClient } from './portalApi';

/** Session summary returned by /api/employee-portal/auth/login and /activate. */
export interface EmployeeSession {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  email: string;
  designation: string;
  department?: string | null;
  photo?: string | null;
}

interface EmployeeAuthState {
  employee: EmployeeSession | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  _hasHydrated: boolean;
  setHasHydrated: (v: boolean) => void;
  login: (email: string, password: string) => Promise<void>;
  activate: (email: string, otp: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setTokens: (access: string, refresh: string) => void;
}

export const useEmployeeAuth = create<EmployeeAuthState>()(
  persist(
    (set, get) => ({
      employee: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      _hasHydrated: false,
      setHasHydrated: (v) => set({ _hasHydrated: v }),

      setTokens: (accessToken, refreshToken) => set({ accessToken, refreshToken }),

      login: async (email, password) => {
        const { data } = await axios.post(`${API}/api/employee-portal/auth/login`, { email, password });
        set({ accessToken: data.accessToken, refreshToken: data.refreshToken, employee: data.employee, isAuthenticated: true });
      },

      activate: async (email, otp, password) => {
        const { data } = await axios.post(`${API}/api/employee-portal/auth/activate`, { email, otp, password });
        set({ accessToken: data.accessToken, refreshToken: data.refreshToken, employee: data.employee, isAuthenticated: true });
      },

      logout: async () => {
        try {
          if (get().accessToken) await employeeApi().post('/api/employee-portal/auth/logout', {}, { timeout: 5000 });
        } catch {}
        set({ employee: null, accessToken: null, refreshToken: null, isAuthenticated: false });
      },
    }),
    {
      name: 'employee-auth',
      partialize: (s) => ({
        employee: s.employee,
        accessToken: s.accessToken,
        refreshToken: s.refreshToken,
        isAuthenticated: s.isAuthenticated,
      }),
      // Also flip the flag when reading storage fails (state is undefined then), otherwise
      // the portal layout would show its full-page loader forever.
      onRehydrateStorage: () => (state) => {
        if (state) state.setHasHydrated(true);
        else if (typeof window !== 'undefined') setTimeout(() => useEmployeeAuth.setState({ _hasHydrated: true }), 0);
      },
    },
  ),
);

/* Shared axios instance for the employee portal: attaches the current access token and
   refreshes it on 401 (redirecting to /employee/login if that fails). */
let _client: AxiosInstance | null = null;
export function employeeApi(): AxiosInstance {
  if (!_client) {
    _client = createPortalClient({
      refreshPath: '/api/employee-portal/auth/refresh',
      loginPath: '/employee/login',
      getTokens: () => useEmployeeAuth.getState(),
      setTokens: (accessToken, refreshToken) => useEmployeeAuth.setState({ accessToken, refreshToken }),
      clearSession: () => useEmployeeAuth.setState({ employee: null, accessToken: null, refreshToken: null, isAuthenticated: false }),
    });
  }
  return _client;
}

/** `{ error }` message of a failed request. */
export const apiError = (e: any, fallback = 'Something went wrong') =>
  e?.response?.data?.error || e?.message || fallback;
