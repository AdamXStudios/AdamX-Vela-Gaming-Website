import type {
  ProxyScriptCategory,
  ProxyScriptItem,
  ProxyScriptStatus,
} from '../types';
import { auth } from './firebase';
import { getActiveDelegatedToken } from './staffVerifyService';

async function getAdminBearerToken(): Promise<string | null> {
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

export async function fetchProxyScripts(): Promise<ProxyScriptItem[]> {
  const resp = await fetch('/api/proxy-scripts', { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error(`Failed to load proxy scripts (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as {
    ok?: boolean;
    scripts?: ProxyScriptItem[];
  };
  return Array.isArray(data.scripts) ? data.scripts : [];
}

export async function createProxyScript(payload: {
  title: string;
  description?: string;
  code: string;
  category: ProxyScriptCategory;
  status: ProxyScriptStatus;
  pinned?: boolean;
  authorName?: string;
}): Promise<ProxyScriptItem> {
  const token = await getAdminBearerToken();
  if (!token) {
    throw new Error('Owner or verified admin sign-in is required to announce scripts.');
  }
  const resp = await fetch('/api/proxy-scripts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    script?: ProxyScriptItem;
  };
  if (!resp.ok || !data.ok || !data.script) {
    throw new Error(data.error || 'Could not announce proxy script.');
  }
  return data.script;
}

export async function updateProxyScript(
  id: string,
  patch: Partial<{
    title: string;
    description: string;
    code: string;
    category: ProxyScriptCategory;
    status: ProxyScriptStatus;
    pinned: boolean;
  }>
): Promise<ProxyScriptItem> {
  const token = await getAdminBearerToken();
  if (!token) {
    throw new Error('Owner or verified admin sign-in is required to edit scripts.');
  }
  const resp = await fetch(`/api/proxy-scripts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(patch),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    script?: ProxyScriptItem;
  };
  if (!resp.ok || !data.ok || !data.script) {
    throw new Error(data.error || 'Could not update proxy script.');
  }
  return data.script;
}

export async function deleteProxyScript(id: string): Promise<void> {
  const token = await getAdminBearerToken();
  if (!token) {
    throw new Error('Owner or verified admin sign-in is required to delete scripts.');
  }
  const resp = await fetch(`/api/proxy-scripts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
  };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Could not delete proxy script.');
  }
}

export async function trackProxyScriptCopy(id: string): Promise<number | null> {
  try {
    const resp = await fetch(`/api/proxy-scripts/${encodeURIComponent(id)}/copy`, {
      method: 'POST',
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { ok?: boolean; copyCount?: number };
    return typeof data.copyCount === 'number' ? data.copyCount : null;
  } catch {
    return null;
  }
}
