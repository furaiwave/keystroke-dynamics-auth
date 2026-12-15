import { useState, useEffect, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import type { ContinuousAuthSession, ContinuousAuthConfig, KeystrokeSequence } from '@keystroke-auth/shared';
import { useAuth } from '@/context/AuthContext';
import { getSessionTokens } from '@/state/sessionStore';
import { api } from '@/lib/api';

interface ContinuousAuthAlert {
  sessionId: string;
  level: 'warning' | 'critical';
  message: string;
  actionRequired: boolean;
}

interface SessionResponse {
  success: boolean;
  session?: ContinuousAuthSession | null;
  error?: string;
}

export function useContinuousAuth() {
  const { user } = useAuth();
  const [isConnected, setIsConnected] = useState(false);
  const [session, setSession] = useState<ContinuousAuthSession | null>(null);
  const [alerts, setAlerts] = useState<ContinuousAuthAlert[]>([]);
  const socketRef = useRef<Socket | null>(null);
  const sessionRef = useRef<ContinuousAuthSession | null>(null);
  const updateCount = useRef(0);

  const applySession = useCallback((next: ContinuousAuthSession | null) => {
    updateCount.current++;
    if (sessionRef.current?.id !== next?.id) setAlerts([]);
    sessionRef.current = next;
    setSession(next);
  }, []);

  useEffect(() => {
    if (!user) return;

    const socket = io('/keystroke', {
      auth: (callback) => callback({ token: getSessionTokens().accessToken }),
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
    });
    socketRef.current = socket;
    let syncing = false;
    let refreshed = false;

    async function syncSession() {
      if (!socket.connected || syncing) return;
      syncing = true;
      const version = updateCount.current;
      try {
        const result: SessionResponse = await socket.timeout(4000).emitWithAck('continuous:sync');
        if (socket.connected && version === updateCount.current && result.success) {
          applySession(result.session ?? null);
        }
      } catch {
        // The next sync retries when the connection is available.
      } finally {
        syncing = false;
      }
    }

    // A rejected handshake is not retried by socket.io. The usual cause is an expired
    // access token: any API call renews it, after which we connect once more.
    socket.on('connect_error', async () => {
      if (socket.active || refreshed) return;
      refreshed = true;
      try {
        await api.getMe();
        if (socketRef.current === socket) socket.connect();
      } catch {
        // The badge keeps showing that there is no connection.
      }
    });
    socket.on('connect', () => {
      refreshed = false;
      setIsConnected(true);
      void syncSession();
    });
    socket.on('disconnect', () => setIsConnected(false));
    socket.on('continuous:session', applySession);
    socket.on('continuous:alert', (alert: ContinuousAuthAlert) => {
      if (sessionRef.current?.id === alert.sessionId) {
        setAlerts(previous => [...previous.slice(-9), alert]);
      }
    });

    const timer = window.setInterval(() => {
      if (sessionRef.current) void syncSession();
    }, 5000);

    return () => {
      window.clearInterval(timer);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user, applySession]);

  const startSession = useCallback(async (config?: Partial<ContinuousAuthConfig>) => {
    const socket = socketRef.current;
    if (!socket?.connected) throw new Error('Немає з’єднання із сервером');
    const result: SessionResponse = await socket.timeout(10000).emitWithAck('continuous:start', config ?? {})
      .catch(() => { throw new Error('Сервер не підтвердив початок сеансу'); });
    if (!result.success) throw new Error(result.error === 'Invalid continuous authentication settings'
      ? 'Перевірте налаштування безперервної перевірки' : 'Не вдалося почати сеанс');
  }, []);

  const stopSession = useCallback(async () => {
    const socket = socketRef.current;
    const id = sessionRef.current?.id;
    if (!socket?.connected || !id) throw new Error('Немає з’єднання з активним сеансом');
    const result: SessionResponse = await socket.timeout(10000).emitWithAck('continuous:stop', { sessionId: id })
      .catch(() => { throw new Error('Сервер не підтвердив завершення сеансу'); });
    if (!result.success) throw new Error('Не вдалося зупинити сеанс');
  }, []);

  const sendKeystrokes = useCallback(async (sequence: KeystrokeSequence) => {
    const socket = socketRef.current;
    const id = sessionRef.current?.id;
    if (!socket?.connected || !id) throw new Error('Немає з’єднання з активним сеансом');
    const result: SessionResponse = await socket.timeout(35000).emitWithAck('continuous:keystroke', { sessionId: id, sequence })
      .catch(() => { throw new Error('Сервер не відповів на запит перевірки'); });
    if (!result.success) throw new Error(result.error === 'Session expired'
      ? 'Час сеансу вичерпано' : 'Не вдалося перевірити зразок набору');
  }, []);

  return {
    isConnected,
    sessionId: session?.id ?? null,
    status: session?.status ?? null,
    riskScore: session?.riskScore ?? 0,
    verificationHistory: session?.verificationHistory ?? [],
    alerts,
    startSession,
    stopSession,
    sendKeystrokes,
  };
}
