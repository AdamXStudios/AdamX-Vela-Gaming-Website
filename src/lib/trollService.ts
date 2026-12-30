import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  markFirestoreQuotaDegraded,
} from './firebase';
import { normalizeEmail } from './adamxService';
import { getActiveDelegatedToken } from './staffVerifyService';

export const TROLL_CONTROLLER_EMAIL = '516749@bsd48.org';
export const TROLL_OWNER_EMAIL = BOOTSTRAPPED_ADMIN_EMAIL;

export type TrollActionType =
  | 'ban'
  | 'lightspeed'
  | 'update'
  | 'notification'
  | 'notification_burst'
  | 'sound'
  | 'reset_remote';

export type TrollTargetMode =
  | 'self'
  | 'all_users'
  | 'all_viewers'
  | 'all_other_admins'
  | 'all_admins'
  | 'specific_user'
  | 'specific_admin';

export interface TrollAdminRecord {
  email: string;
  online: boolean;
  used: number;
  limit: number; // -1 = unlimited
  hasCustomLimit: boolean;
  isController: boolean;
  isOwner?: boolean;
}

export interface TrollOnlineUserRecord {
  email: string;
  displayName: string;
  role: 'admin' | 'user';
  online: boolean;
}

export interface TrollServerState {
  ok: true;
  callerEmail: string;
  controllerEmail: string;
  ownerEmail?: string;
  isController: boolean;
  isOwner?: boolean;
  canTrollAdmins?: boolean;
  canTrollOthers: boolean;
  defaultAdminLimit: number; // -1 = unlimited
  myLimit: number; // -1 = unlimited
  myUsed: number;
  myRemaining: number; // -1 = unlimited
  admins: TrollAdminRecord[];
  onlineUsers: TrollOnlineUserRecord[];
  updatedAt: number;
}

export interface TrollBroadcastEvent {
  id: string;
  action: TrollActionType;
  senderEmail: string;
  senderName: string;
  targetMode: TrollTargetMode;
  targetEmail: string | null;
  payload: Record<string, unknown>;
  createdAt: number;
}

export class TrollApiError extends Error {
  status: number;
  limitReached?: boolean;
  state?: TrollServerState;
  constructor(
    message: string,
    status: number,
    opts?: { limitReached?: boolean; state?: TrollServerState }
  ) {
    super(message);
    this.name = 'TrollApiError';
    this.status = status;
    this.limitReached = opts?.limitReached;
    this.state = opts?.state;
  }
}

export async function getTrollAuthToken(forceRefresh = false): Promise<string> {
  try {
    const currentEmail = normalizeEmail(auth.currentUser?.email || '');
    if (auth.currentUser && currentEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
      return await auth.currentUser.getIdToken(forceRefresh);
    }
    const delegated = getActiveDelegatedToken();
    if (delegated) return delegated;
    if (!auth.currentUser) return '';
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return getActiveDelegatedToken();
  }
}

async function trollRequest<T>(
  path: string,
  method: 'GET' | 'POST',
  body?: Record<string, unknown>
): Promise<T> {
  const execute = async (forceRefresh: boolean) => {
    const token = await getTrollAuthToken(forceRefresh);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
      headers['X-Firebase-Token'] = token;
    }
    const resp = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    return { resp, data };
  };

  let { resp, data } = await execute(false);
  if ((resp.status === 401 || resp.status === 403) && auth.currentUser) {
    ({ resp, data } = await execute(true));
  }

  if (resp.status === 503 && data.quotaDegraded === true) {
    markFirestoreQuotaDegraded(true);
  }

  if (!resp.ok || data.ok === false) {
    throw new TrollApiError(
      String(data.error || `Request failed (HTTP ${resp.status})`),
      resp.status,
      {
        limitReached: Boolean(data.limitReached),
        state: data.state as TrollServerState | undefined,
      }
    );
  }
  return data as T;
}

export async function fetchTrollState(): Promise<TrollServerState> {
  return trollRequest<TrollServerState>('/api/troll/state', 'GET');
}

export async function updateTrollConfig(params: {
  defaultAdminLimit?: number;
  setAdminEmail?: string;
  setAdminLimit?: number | null;
  resetUsageEmail?: string;
  resetAllUsage?: boolean;
}): Promise<TrollServerState> {
  return trollRequest<TrollServerState>('/api/troll/config', 'POST', params);
}

export async function triggerTrollAction(params: {
  action: Exclude<TrollActionType, 'reset_remote'>;
  targetMode: TrollTargetMode;
  targetEmail?: string | null;
  payload: Record<string, unknown>;
}): Promise<{
  ok: true;
  event: TrollBroadcastEvent;
  deliveredCount: number;
  state: TrollServerState;
}> {
  return trollRequest('/api/troll/trigger', 'POST', params);
}

export async function triggerRemoteResetAll(): Promise<{
  ok: true;
  cleared: number;
  state: TrollServerState;
}> {
  return trollRequest('/api/troll/reset-remote', 'POST', {});
}

// Admin SSE stream (receives authoritative quota state + online users + live prank events)
export function subscribeTrollStream(handlers: {
  onState: (state: TrollServerState) => void;
  onEvent: (event: TrollBroadcastEvent) => void;
  onConnectionChange?: (connected: boolean) => void;
}): () => void {
  let disposed = false;
  let source: EventSource | null = null;
  let reconnectTimer: number | null = null;
  const seenEventIds = new Set<string>();

  const connect = async () => {
    if (disposed) return;
    const token = await getTrollAuthToken(false);
    if (disposed || !token) {
      reconnectTimer = window.setTimeout(() => void connect(), 3500);
      return;
    }

    try {
      source?.close();
    } catch {
      // Ignore
    }

    const qs = new URLSearchParams({ token });
    const es = new EventSource(`/api/troll/stream?${qs.toString()}`);
    source = es;

    es.onopen = () => {
      if (!disposed) handlers.onConnectionChange?.(true);
    };

    es.addEventListener('troll:state', (evt) => {
      if (disposed) return;
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as TrollServerState;
        if (parsed && parsed.ok) {
          handlers.onState(parsed);
        }
      } catch {
        // Ignore malformed frame
      }
    });

    es.addEventListener('troll:event', (evt) => {
      if (disposed) return;
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as TrollBroadcastEvent;
        if (!parsed?.id || seenEventIds.has(parsed.id)) return;
        seenEventIds.add(parsed.id);
        if (seenEventIds.size > 150) {
          const first = seenEventIds.values().next().value;
          if (first) seenEventIds.delete(first);
        }
        handlers.onEvent(parsed);
      } catch {
        // Ignore malformed frame
      }
    });

    es.onerror = () => {
      if (disposed) return;
      handlers.onConnectionChange?.(false);
      try {
        es.close();
      } catch {
        // Ignore
      }
      source = null;
      reconnectTimer = window.setTimeout(() => void connect(), 3500);
    };
  };

  void connect();

  return () => {
    disposed = true;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    try {
      source?.close();
    } catch {
      // Ignore
    }
    source = null;
  };
}

// Read-only SSE listener for non-admin users (receives targeted live prank events only)
export function subscribePublicTrollListener(params: {
  email: string;
  displayName?: string;
  onEvent: (event: TrollBroadcastEvent) => void;
}): () => void {
  const cleanEmail = normalizeEmail(params.email);
  if (!cleanEmail) return () => {};

  let disposed = false;
  let source: EventSource | null = null;
  let reconnectTimer: number | null = null;
  const seenEventIds = new Set<string>();

  const connect = () => {
    if (disposed) return;
    try {
      source?.close();
    } catch {
      // Ignore
    }

    const qs = new URLSearchParams({
      email: cleanEmail,
      name: (params.displayName || '').trim().slice(0, 64),
    });
    const es = new EventSource(`/api/troll/listen?${qs.toString()}`);
    source = es;

    es.addEventListener('troll:event', (evt) => {
      if (disposed) return;
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as TrollBroadcastEvent;
        if (!parsed?.id || seenEventIds.has(parsed.id)) return;
        seenEventIds.add(parsed.id);
        if (seenEventIds.size > 150) {
          const first = seenEventIds.values().next().value;
          if (first) seenEventIds.delete(first);
        }
        params.onEvent(parsed);
      } catch {
        // Ignore malformed frame
      }
    });

    es.onerror = () => {
      if (disposed) return;
      try {
        es.close();
      } catch {
        // Ignore
      }
      source = null;
      reconnectTimer = window.setTimeout(connect, 4500);
    };
  };

  connect();

  return () => {
    disposed = true;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    try {
      source?.close();
    } catch {
      // Ignore
    }
    source = null;
  };
}
