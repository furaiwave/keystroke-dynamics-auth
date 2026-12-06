import axios, { AxiosInstance, InternalAxiosRequestConfig, AxiosResponse } from 'axios';
import { clearSessionTokens, getSessionTokens, setSessionTokens, store, syncSessionTokens } from '@/state/sessionStore';
import type {
  KeystrokeSequence,
  EnrollmentStep,
  KeystrokeProfile,
  AuthResponse,
  ContinuousAuthConfig,
  VerificationResult,
  AuthAttempt,
} from '@keystroke-auth/shared';

const API_URL = import.meta.env.VITE_API_URL || '/api/v1';

interface Account {
  id: string;
  email: string;
  username: string;
  createdAt: string;
}

interface GuestSessionResponse extends RefreshResponse {
  user: Account;
}

interface RefreshResponse {
  accessToken: string;
  refreshToken: string;
}

interface EnrollmentSessionResponse {
  id: string;
  userId: string;
  currentStep: number;
  totalSteps: number;
  completedSequences: KeystrokeSequence[];
  startedAt: number;
  status: 'in_progress' | 'completed' | 'failed' | 'cancelled';
  profile?: KeystrokeProfile;
}

interface EnrollmentSubmitResponse {
  session: EnrollmentSessionResponse;
  stepResult: {
    success: boolean;
    quality: number;
    nextStep?: { step: number; totalSteps: number; challengeText: string; instruction: string; minQuality: number };
  };
}

interface ContinuousAuthSessionResponse {
  id: string;
  userId: string;
  startedAt: number;
  lastActivityAt: number;
  status: 'active' | 'suspended' | 'terminated' | 'expired' | 'challenged';
  riskScore: number;
  recentSequences: KeystrokeSequence[];
  verificationHistory: VerificationResult[];
}

interface ContinuousAuthProcessResponse {
  session: ContinuousAuthSessionResponse;
  verification: VerificationResult;
}

interface UserProfileResponse {
  id: string;
  email: string;
  username: string;
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
  lastLoginAt: string | null;
  keystrokeProfile?: {
    id: string;
    version: number;
    qualityScore: number;
    sampleCount: number;
    createdAt: string;
    updatedAt: string;
  };
}

interface AuthHistoryResponse {
  items: AuthAttempt[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface UserStatsResponse {
  totalAttempts: number;
  successfulAttempts: number;
  successRate: number;
  avgScore: number;
  profile: {
    qualityScore: number;
    sampleCount: number;
    version: number;
  } | null;
}

interface DeactivateResponse {
  success: boolean;
  message: string;
}

class ApiClient {
  private client: AxiosInstance;
  private refreshTokenPromise: Promise<string> | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: API_URL,
      headers: {
        'Content-Type': 'application/json',
      },
      withCredentials: true,
    });

    this.setupInterceptors();
  }

  private setupInterceptors() {
    // Request interceptor - add auth token
    this.client.interceptors.request.use(
      (config: InternalAxiosRequestConfig) => {
        const token = getSessionTokens().accessToken;
        if (token && config.headers) {
          config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
      },
      (error) => Promise.reject(error)
    );

    // Response interceptor - handle token refresh
    this.client.interceptors.response.use(
      (response: AxiosResponse) => response,
      async (error) => {
        const originalRequest = error.config;

        if (error.response?.status === 401 && originalRequest && !originalRequest._retry
          && !['/auth/guest', '/auth/login', '/auth/register', '/auth/refresh'].includes(originalRequest.url)) {
          originalRequest._retry = true;
          const storedRefreshToken = getSessionTokens().refreshToken;

          try {
            const newToken = await this.refreshToken();
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
            return this.client(originalRequest);
          } catch (refreshError) {
            const expired = !storedRefreshToken ||
              (axios.isAxiosError(refreshError) && refreshError.response?.status === 401);
            if (expired && storedRefreshToken === getSessionTokens().refreshToken) {
              store.dispatch(clearSessionTokens());
              if (originalRequest.url !== '/auth/me') window.location.reload();
              throw error;
            }
            throw refreshError;
          }
        }

        return Promise.reject(error);
      }
    );
  }

  private async refreshToken(): Promise<string> {
    if (this.refreshTokenPromise) {
      return this.refreshTokenPromise;
    }

    this.refreshTokenPromise = (async () => {
      const { refreshToken, userId } = getSessionTokens();
      if (!refreshToken) throw new Error('No refresh token');

      const response = await axios.post<RefreshResponse>(
        `${API_URL}/auth/refresh`,
        { refreshToken },
      );

      const { accessToken, refreshToken: newRefreshToken } = response.data;
      if (getSessionTokens().refreshToken !== refreshToken) throw new Error('Session changed during refresh');
      store.dispatch(setSessionTokens({ accessToken, refreshToken: newRefreshToken, userId }));

      return accessToken;
    })();

    try {
      return await this.refreshTokenPromise;
    } finally {
      this.refreshTokenPromise = null;
    }
  }

  // Auth
  async initializeSession(): Promise<Account> {
    return navigator.locks
      ? await navigator.locks.request('keystroke-auth-session', () => this.restoreOrCreateSession())
      : this.restoreOrCreateSession();
  }

  private async restoreOrCreateSession(): Promise<Account> {
    syncSessionTokens();
    const { accessToken, refreshToken } = getSessionTokens();
    if (accessToken || refreshToken) {
      try {
        return await this.getMe();
      } catch (error) {
        if (!axios.isAxiosError(error) || error.response?.status !== 401 ||
            getSessionTokens().accessToken || getSessionTokens().refreshToken) {
          throw error;
        }
      }
    }

    const { data } = await this.client.post<GuestSessionResponse>('/auth/guest');
    store.dispatch(setSessionTokens({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      userId: data.user.id,
    }));
    return data.user;
  }

  async getMe(): Promise<Account> {
    const response = await this.client.get<Account>('/auth/me');
    return response.data;
  }

  // Keystroke
  async startEnrollment(): Promise<EnrollmentSessionResponse> {
    const response = await this.client.post<EnrollmentSessionResponse>('/keystroke/enrollment/start');
    return response.data;
  }

  async getEnrollmentSession(): Promise<EnrollmentSessionResponse | null> {
    const response = await this.client.get<EnrollmentSessionResponse | null>('/keystroke/enrollment/session');
    return response.data || null;
  }

  async submitEnrollmentSequence(sequence: KeystrokeSequence): Promise<EnrollmentSubmitResponse> {
    const response = await this.client.post<EnrollmentSubmitResponse>('/keystroke/enrollment/submit', sequence);
    return response.data;
  }

  async cancelEnrollment(): Promise<void> {
    await this.client.post('/keystroke/enrollment/cancel');
  }

  async getEnrollmentSteps(): Promise<EnrollmentStep[]> {
    const response = await this.client.get<EnrollmentStep[]>('/keystroke/enrollment/steps');
    return response.data;
  }

  async getChallengeText(step: number): Promise<{ challengeText: string }> {
    const response = await this.client.get<{ challengeText: string }>(`/keystroke/enrollment/challenge/${step}`);
    return response.data;
  }

  async verifySequence(data: { sequence: KeystrokeSequence; stage?: string; challengeText?: string }): Promise<AuthResponse> {
    const response = await this.client.post<AuthResponse>('/keystroke/verify', data);
    return response.data;
  }

  async getProfile(): Promise<KeystrokeProfile | null> {
    const response = await this.client.get<{ profile: KeystrokeProfile | null }>('/keystroke/profile');
    return response.data.profile;
  }

  async deleteProfile(): Promise<void> {
    await this.client.post('/keystroke/profile/delete');
  }

  // Continuous Auth
  async startContinuousAuth(config?: ContinuousAuthConfig): Promise<ContinuousAuthSessionResponse> {
    const response = await this.client.post<ContinuousAuthSessionResponse>('/continuous-auth/start', config);
    return response.data;
  }

  async getContinuousAuthSession(sessionId: string): Promise<ContinuousAuthSessionResponse> {
    const response = await this.client.get<ContinuousAuthSessionResponse>(`/continuous-auth/session/${sessionId}`);
    return response.data;
  }

  async getActiveContinuousAuth(): Promise<ContinuousAuthSessionResponse | null> {
    const response = await this.client.get<ContinuousAuthSessionResponse | null>('/continuous-auth/active');
    return response.data;
  }

  async stopContinuousAuth(sessionId: string): Promise<void> {
    await this.client.post(`/continuous-auth/session/${sessionId}/stop`);
  }

  async processContinuousKeystroke(sessionId: string, sequence: KeystrokeSequence): Promise<ContinuousAuthProcessResponse> {
    const response = await this.client.post<ContinuousAuthProcessResponse>(`/continuous-auth/session/${sessionId}/keystroke`, sequence);
    return response.data;
  }

  async getContinuousAuthStatus(sessionId: string): Promise<{ sessionId: string; status: string; riskScore: number }> {
    const response = await this.client.get<{ sessionId: string; status: string; riskScore: number }>(`/continuous-auth/session/${sessionId}/status`);
    return response.data;
  }

  // User
  async getUserProfile(): Promise<UserProfileResponse> {
    const response = await this.client.get<UserProfileResponse>('/user/profile');
    return response.data;
  }

  async updateSettings(settings: Record<string, unknown>): Promise<void> {
    await this.client.put('/user/settings', settings);
  }

  async getAuthHistory(params: { page?: number; limit?: number } = {}): Promise<AuthHistoryResponse> {
    const response = await this.client.get<AuthHistoryResponse>('/user/auth-history', { params });
    return response.data;
  }

  async getStats(): Promise<UserStatsResponse> {
    const response = await this.client.get<UserStatsResponse>('/user/stats');
    return response.data;
  }

  async deactivateAccount(): Promise<DeactivateResponse> {
    const response = await this.client.delete<DeactivateResponse>('/user/account');
    return response.data;
  }
}

export const api = new ApiClient();
export default api;
