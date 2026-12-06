import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';

export interface Account {
  id: string;
  email: string;
  username: string;
  createdAt: string;
}

export interface SessionTokens {
  accessToken: string | null;
  refreshToken: string | null;
  userId: string | null;
}

interface SessionState {
  tokens: SessionTokens;
  user: Account | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
}

const storageKey = 'keystroke-auth.session.v1';
const emptyTokens: SessionTokens = { accessToken: null, refreshToken: null, userId: null };

function readTokens(): SessionTokens | null | undefined {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === null) return null;
    const data = JSON.parse(saved);
    return {
      accessToken: typeof data?.accessToken === 'string' ? data.accessToken : null,
      refreshToken: typeof data?.refreshToken === 'string' ? data.refreshToken : null,
      userId: typeof data?.userId === 'string' ? data.userId : null,
    };
  } catch {
    return undefined;
  }
}

function saveTokens(tokens: SessionTokens) {
  localStorage.setItem(storageKey, JSON.stringify(tokens));
}

function loadInitialTokens(): SessionTokens {
  try {
    if (localStorage.getItem(storageKey) !== null) return readTokens() ?? emptyTokens;
    const tokens = {
      accessToken: localStorage.getItem('accessToken'),
      refreshToken: localStorage.getItem('refreshToken'),
      userId: null,
    };
    if (tokens.accessToken || tokens.refreshToken) {
      try {
        saveTokens(tokens);
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
      } catch {
        // Legacy credentials remain available if migration cannot be written.
      }
    }
    return tokens;
  } catch {
    return emptyTokens;
  }
}

const initialState: SessionState = { tokens: loadInitialTokens(), user: null, status: 'idle' };

const sessionSlice = createSlice({
  name: 'session',
  initialState,
  reducers: {
    setSessionTokens(state, action: PayloadAction<SessionTokens>) {
      state.tokens = action.payload;
    },
    clearSessionTokens(state) {
      state.tokens = emptyTokens;
    },
    sessionLoading(state) {
      state.status = 'loading';
    },
    sessionReady(state, action: PayloadAction<Account>) {
      state.user = action.payload;
      state.tokens.userId = action.payload.id;
      state.status = 'ready';
    },
    sessionFailed(state) {
      state.status = 'error';
    },
  },
});

export const {
  setSessionTokens, clearSessionTokens, sessionLoading, sessionReady, sessionFailed,
} = sessionSlice.actions;

export const store = configureStore({
  reducer: { session: sessionSlice.reducer },
  devTools: false,
});
export type RootState = ReturnType<typeof store.getState>;

export function getSessionTokens(): SessionTokens {
  return store.getState().session.tokens;
}

let lastTokens = getSessionTokens();
store.subscribe(() => {
  const tokens = getSessionTokens();
  if (tokens === lastTokens) return;
  lastTokens = tokens;
  try {
    saveTokens(tokens);
  } catch {
    // A browser that blocks storage can still use the current in-memory session.
  }
});

export function syncSessionTokens() {
  const saved = readTokens();
  if (!saved) return;
  const current = getSessionTokens();
  if (saved.accessToken === current.accessToken &&
      saved.refreshToken === current.refreshToken && saved.userId === current.userId) return;
  store.dispatch(setSessionTokens(saved));
}

window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== null) return;
  const user = store.getState().session.user;
  const saved = readTokens() ?? emptyTokens;
  if (user && (saved.userId !== user.id || (!saved.accessToken && !saved.refreshToken))) {
    window.location.reload();
  } else if (!saved.accessToken && !saved.refreshToken) {
    store.dispatch(clearSessionTokens());
  } else {
    syncSessionTokens();
  }
});
