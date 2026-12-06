import { useEffect, type ReactNode } from 'react';
import { useSelector } from 'react-redux';
import { api } from '@/lib/api';
import { sessionFailed, sessionLoading, sessionReady, store, type RootState } from '@/state/sessionStore';

async function restoreSession() {
  const { status } = store.getState().session;
  if (status === 'loading' || status === 'ready') return;
  store.dispatch(sessionLoading());
  try {
    const user = await api.initializeSession();
    store.dispatch(sessionReady(user));
  } catch {
    store.dispatch(sessionFailed());
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    void restoreSession();
  }, []);

  return <>{children}</>;
}

export function useAuth() {
  const user = useSelector((state: RootState) => state.session.user);
  const status = useSelector((state: RootState) => state.session.status);
  return {
    user,
    isLoading: status === 'idle' || status === 'loading',
    retry: () => void restoreSession(),
  };
}
