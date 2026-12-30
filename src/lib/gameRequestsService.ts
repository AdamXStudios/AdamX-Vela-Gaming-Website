import { auth } from './firebase';
import { getActiveDelegatedToken } from './staffVerifyService';

export type GameRequestStatus = 'pending' | 'planned' | 'added' | 'declined';

export interface GameRequestItem {
  id: string;
  title: string;
  category: string;
  sourceUrl: string;
  note: string;
  requestedByName: string;
  status: GameRequestStatus;
  staffNote: string;
  voteCount: number;
  hasVoted: boolean;
  createdAt: number;
  updatedAt: number;
}

async function getStaffBearerToken(): Promise<string | null> {
  const delegated = getActiveDelegatedToken();
  if (delegated) return delegated;
  try {
    const user = auth.currentUser;
    if (user) {
      return await user.getIdToken();
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function fetchGameRequests(email?: string): Promise<GameRequestItem[]> {
  const qs = email ? `?email=${encodeURIComponent(email)}` : '';
  const resp = await fetch(`/api/game-requests${qs}`, {
    cache: 'no-store',
  });
  if (!resp.ok) {
    throw new Error(`Failed to load game requests (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as { ok?: boolean; requests?: GameRequestItem[] };
  return Array.isArray(data.requests) ? data.requests : [];
}

export async function submitGameRequest(payload: {
  title: string;
  category: string;
  sourceUrl?: string;
  note?: string;
  email?: string;
  displayName?: string;
}): Promise<{ duplicate: boolean; request: GameRequestItem }> {
  const resp = await fetch('/api/game-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    duplicate?: boolean;
    request?: GameRequestItem;
  };
  if (!resp.ok || !data.ok || !data.request) {
    throw new Error(data.error || 'Could not submit game request.');
  }
  return { duplicate: Boolean(data.duplicate), request: data.request };
}

export async function toggleGameRequestVote(
  id: string,
  email?: string
): Promise<GameRequestItem> {
  const resp = await fetch(`/api/game-requests/${encodeURIComponent(id)}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email || '' }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    request?: GameRequestItem;
  };
  if (!resp.ok || !data.ok || !data.request) {
    throw new Error(data.error || 'Could not update vote.');
  }
  return data.request;
}

export async function updateGameRequestStatus(
  id: string,
  status: GameRequestStatus,
  staffNote?: string
): Promise<GameRequestItem> {
  const token = await getStaffBearerToken();
  if (!token) {
    throw new Error('Staff authentication token unavailable. Sign in or unlock staff access first.');
  }
  const resp = await fetch(`/api/game-requests/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status, staffNote }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    request?: GameRequestItem;
  };
  if (!resp.ok || !data.ok || !data.request) {
    throw new Error(data.error || 'Could not update request status.');
  }
  return data.request;
}

export async function deleteGameRequest(id: string): Promise<void> {
  const token = await getStaffBearerToken();
  if (!token) {
    throw new Error('Staff authentication token unavailable.');
  }
  const resp = await fetch(`/api/game-requests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Could not delete request.');
  }
}
