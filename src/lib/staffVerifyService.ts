import { auth } from './firebase';
import { syncServerClock } from './adamxService';

export interface DelegatedStaffSession {
  token: string;
  email: string;
  role: 'admin' | 'moderator';
  verifiedBy: string;
  expiresAt: number;
}

export interface PendingStaffVerifyRequest {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'moderator';
  pairingCode: string;
  createdAt: number;
  expiresAt: number;
}

export interface OwnerStaffGrantSummary {
  email: string;
  emailKey: string;
  role: 'admin' | 'moderator';
  verifiedBy: string;
  verifiedAt: number;
  hasCode: boolean;
  activeSessions: number;
}

export interface OwnerDelegationState {
  leaseActive: boolean;
  leaseExpiresAt: number;
  pendingRequests: PendingStaffVerifyRequest[];
  grants: OwnerStaffGrantSummary[];
}

export interface DelegatedAdminSnapshot {
  role: 'admin' | 'moderator';
  verifiedBy: string;
  leaseActive?: boolean;
  serverNow?: number;
  updatedAt?: number;
  users: Array<Record<string, unknown> & { id: string }>;
  whitelist: Array<Record<string, unknown> & { id: string }>;
  appeals: Array<Record<string, unknown> & { id: string }>;
  copyStrikes?: Array<Record<string, unknown> & { id: string }>;
  auditLogs: Array<Record<string, unknown> & { id: string }>;
  updates: Array<Record<string, unknown> & { id: string }>;
  announcement: Record<string, unknown> | null;
  siteSettings: Record<string, unknown> | null;
  domainFilters: Record<string, unknown> | null;
  spotlight: Record<string, unknown> | null;
}

// Held strictly in JS memory — never persisted to localStorage or sessionStorage
let activeDelegatedSession: DelegatedStaffSession | null = null;

export function setActiveDelegatedSession(
  session: DelegatedStaffSession | null
): void {
  activeDelegatedSession = session;
}

export function getActiveDelegatedSession(): DelegatedStaffSession | null {
  if (!activeDelegatedSession) return null;
  if (Date.now() > activeDelegatedSession.expiresAt) {
    activeDelegatedSession = null;
    return null;
  }
  return activeDelegatedSession;
}

export function getActiveDelegatedToken(): string {
  return getActiveDelegatedSession()?.token || '';
}

async function getGoogleIdToken(forceRefresh = false): Promise<string> {
  if (!auth.currentUser) return '';
  try {
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return '';
  }
}

async function ownerRequest<T>(
  method: 'GET' | 'POST',
  url: string,
  body?: Record<string, unknown>
): Promise<T> {
  const exec = async (forceRefresh: boolean) => {
    const token = await getGoogleIdToken(forceRefresh);
    if (!token) {
      throw new Error('Google Admin sign-in required.');
    }
    const resp = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Firebase-Token': token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    return { resp, data };
  };

  let { resp, data } = await exec(false);
  if (resp.status === 401 || resp.status === 403) {
    ({ resp, data } = await exec(true));
  }
  if (!resp.ok || data.ok === false) {
    throw new Error(String(data.error || `Request failed (${resp.status})`));
  }
  return data as T;
}

// --- Owner (Google-verified Admin) API ---

export async function refreshOwnerLeaseAndState(): Promise<OwnerDelegationState> {
  return ownerRequest<OwnerDelegationState>('POST', '/api/staff/owner-lease', {});
}

export async function fetchOwnerDelegationState(): Promise<OwnerDelegationState> {
  return ownerRequest<OwnerDelegationState>('GET', '/api/staff/owner-state');
}

export async function grantStaffVerification(params: {
  email: string;
  role?: 'admin' | 'moderator';
  generateCode?: boolean;
}): Promise<{
  verificationCode: string | null;
  grant: OwnerStaffGrantSummary;
  pendingRequests: PendingStaffVerifyRequest[];
  grants: OwnerStaffGrantSummary[];
}> {
  return ownerRequest('POST', '/api/staff/owner-grant', params);
}

export async function approveOrDenyVerifyRequest(params: {
  requestId: string;
  approve: boolean;
}): Promise<{
  pendingRequests: PendingStaffVerifyRequest[];
  grants: OwnerStaffGrantSummary[];
}> {
  return ownerRequest('POST', '/api/staff/owner-approve-request', params);
}

export async function revokeStaffVerification(email: string): Promise<{
  pendingRequests: PendingStaffVerifyRequest[];
  grants: OwnerStaffGrantSummary[];
}> {
  return ownerRequest('POST', '/api/staff/owner-revoke', { email });
}

export async function syncOwnerAdminMirror(payload: {
  users: Array<Record<string, unknown>>;
  whitelist: Array<Record<string, unknown>>;
  appeals: Array<Record<string, unknown>>;
  copyStrikes?: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
  updates: Array<Record<string, unknown>>;
  announcement: Record<string, unknown> | null;
  siteSettings: Record<string, unknown> | null;
  domainFilters: Record<string, unknown> | null;
  spotlight: Record<string, unknown> | null;
}): Promise<void> {
  await ownerRequest<{ ok: boolean }>('POST', '/api/staff/owner-sync', payload);
}

// --- Promoted Staff (Permanent Owner-Delegated Verification) API ---

export async function autoClaimPermanentStaffSession(
  email: string
): Promise<DelegatedStaffSession | null> {
  try {
    const resp = await fetch('/api/staff/auto-claim', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ email }),
      cache: 'no-store',
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok || data.ok === false || typeof data.staffToken !== 'string') {
      return null;
    }
    return {
      token: data.staffToken,
      email: String(data.email || email),
      role: data.role === 'admin' ? 'admin' : 'moderator',
      verifiedBy: String(data.verifiedBy || ''),
      expiresAt: Number(data.expiresAt || Date.now() + 30 * 24 * 3600_000),
    };
  } catch {
    return null;
  }
}

export function reportLivePresence(params: {
  email: string;
  displayName?: string;
  online: boolean;
  currentSection: string;
  lastActivity: string;
  keepalive?: boolean;
}): void {
  if (!params.email) return;
  try {
    const req = fetch('/api/presence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: params.email,
        displayName: params.displayName || '',
        online: params.online,
        currentSection: params.currentSection,
        lastActivity: params.lastActivity,
      }),
      keepalive: Boolean(params.keepalive),
      cache: 'no-store',
    });
    if (!params.keepalive) {
      void req
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { serverNow?: number } | null) => {
          if (data && typeof data.serverNow === 'number') {
            syncServerClock(data.serverNow);
          }
        })
        .catch(() => {});
    } else {
      void req.catch(() => {});
    }
  } catch {
    // Ignore transient network errors
  }
}

export async function createLiveVerifyRequest(params: {
  email: string;
  displayName: string;
}): Promise<{
  requestId: string;
  pairingCode: string;
  claimSecret: string;
  expiresAt: number;
}> {
  const resp = await fetch('/api/staff/verify-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    cache: 'no-store',
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok || data.ok === false) {
    throw new Error(String(data.error || 'Could not send verification request.'));
  }
  return {
    requestId: String(data.requestId || ''),
    pairingCode: String(data.pairingCode || ''),
    claimSecret: String(data.claimSecret || ''),
    expiresAt: Number(data.expiresAt || 0),
  };
}

export async function pollLiveVerifyRequest(params: {
  requestId: string;
  claimSecret: string;
}): Promise<
  | { status: 'pending'; expiresAt: number }
  | { status: 'denied' }
  | { status: 'expired' }
  | {
      status: 'approved';
      session: DelegatedStaffSession;
    }
> {
  const resp = await fetch('/api/staff/verify-request/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    cache: 'no-store',
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    return { status: 'expired' };
  }
  const status = String(data.status || 'expired');
  if (status === 'approved' && typeof data.staffToken === 'string') {
    return {
      status: 'approved',
      session: {
        token: data.staffToken,
        email: String(data.email || ''),
        role: data.role === 'admin' ? 'admin' : 'moderator',
        verifiedBy: String(data.verifiedBy || ''),
        expiresAt: Number(data.expiresAt || Date.now() + 12 * 3600_000),
      },
    };
  }
  if (status === 'denied') return { status: 'denied' };
  if (status === 'pending') {
    return { status: 'pending', expiresAt: Number(data.expiresAt || 0) };
  }
  return { status: 'expired' };
}

export async function redeemStaffVerificationCode(params: {
  email: string;
  code: string;
}): Promise<DelegatedStaffSession> {
  const resp = await fetch('/api/staff/redeem-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    cache: 'no-store',
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok || data.ok === false || typeof data.staffToken !== 'string') {
    throw new Error(String(data.error || 'Invalid verification code.'));
  }
  return {
    token: data.staffToken,
    email: String(data.email || ''),
    role: data.role === 'admin' ? 'admin' : 'moderator',
    verifiedBy: String(data.verifiedBy || ''),
    expiresAt: Number(data.expiresAt || Date.now() + 12 * 3600_000),
  };
}

export async function fetchDelegatedAdminSnapshot(
  staffToken: string
): Promise<DelegatedAdminSnapshot> {
  const resp = await fetch('/api/staff/admin-snapshot', {
    headers: {
      Authorization: `Bearer ${staffToken}`,
      'X-Firebase-Token': staffToken,
      Accept: 'application/json',
    },
    cache: 'no-store',
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok || data.ok === false) {
    const err = new Error(String(data.error || 'Unable to load admin data.')) as Error & {
      status?: number;
    };
    err.status = resp.status;
    throw err;
  }
  return data as unknown as DelegatedAdminSnapshot;
}

export async function executeDelegatedAdminAction(
  staffToken: string,
  action: string,
  params: Record<string, unknown>
): Promise<void> {
  const resp = await fetch('/api/staff/admin-action', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${staffToken}`,
      'X-Firebase-Token': staffToken,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ action, params }),
    cache: 'no-store',
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok || data.ok === false) {
    const err = new Error(String(data.error || 'Admin action failed.')) as Error & {
      status?: number;
    };
    err.status = resp.status;
    throw err;
  }
}

export function subscribeDelegatedAdminStream(
  staffToken: string,
  handlers: {
    onSnapshot: (snap: DelegatedAdminSnapshot) => void;
    onRevoked: () => void;
  }
): () => void {
  let disposed = false;
  let controller: AbortController | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;

  const connect = async () => {
    if (disposed) return;
    controller?.abort();
    controller = new AbortController();

    try {
      const resp = await fetch('/api/staff/admin-stream', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${staffToken}`,
          'X-Firebase-Token': staffToken,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
        cache: 'no-store',
      });

      if (disposed) return;
      if (resp.status === 401 || resp.status === 403) {
        handlers.onRevoked();
        return;
      }
      if (!resp.ok || !resp.body) {
        throw new Error(`Stream failed (${resp.status})`);
      }

      attempt = 0;
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!disposed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let splitIdx = buffer.indexOf('\n\n');
        while (splitIdx !== -1) {
          const chunk = buffer.slice(0, splitIdx);
          buffer = buffer.slice(splitIdx + 2);
          splitIdx = buffer.indexOf('\n\n');

          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) continue;
          const rawData = dataLines.join('\n');
          if (eventName === 'revoked') {
            handlers.onRevoked();
            return;
          }
          if (eventName === 'snapshot') {
            try {
              const parsed = JSON.parse(rawData) as DelegatedAdminSnapshot;
              if (!disposed) handlers.onSnapshot(parsed);
            } catch {
              // Ignore malformed SSE payload
            }
          }
        }
      }
    } catch {
      // Transient disconnect — reconnect with backoff below
    }

    if (!disposed) {
      const delay = Math.min(1000 * 2 ** attempt, 8000);
      attempt += 1;
      reconnectTimer = window.setTimeout(() => {
        void connect();
      }, delay);
    }
  };

  void connect();

  return () => {
    disposed = true;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    controller?.abort();
  };
}
