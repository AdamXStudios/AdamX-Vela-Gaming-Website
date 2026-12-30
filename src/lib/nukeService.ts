import { auth, BOOTSTRAPPED_ADMIN_EMAIL } from './firebase';
import { normalizeEmail } from './adamxService';
import { getActiveDelegatedToken } from './staffVerifyService';

export type NukeIconPack =
  | 'none'
  | 'skull'
  | 'alert'
  | 'ghost'
  | 'ban'
  | 'glitch'
  | 'hidden';

export type NukeScriptMode =
  | 'none'
  | 'gravity_fall'
  | 'mirror_flip'
  | 'runaway_ui'
  | 'scramble_text'
  | 'dvd_drift'
  | 'disco_pulse';

export type NukeTrapScreen =
  | 'none'
  | 'bsod'
  | 'error_404'
  | 'fake_update'
  | 'terminated';

export type NukeInputJammer =
  | 'none'
  | 'block_typing'
  | 'reverse_typing'
  | 'caps_chaos'
  | 'swap_clicks';

export type NukeVisualChaos =
  | 'none'
  | 'upside_down'
  | 'invert_colors'
  | 'extreme_blur'
  | 'earthquake'
  | 'tiny_shrink';

export interface NukeDirective {
  targetKey: string;
  targetEmail: string;
  targetName: string;
  stopAllFunctions: boolean;
  removeAllHtml: boolean;
  iconPack: NukeIconPack;
  scriptMode: NukeScriptMode;
  forceTrapScreen: NukeTrapScreen;
  trapMessage: string;
  inputJammer: NukeInputJammer;
  visualChaos: NukeVisualChaos;
  wipeLocalNonce: number;
  updatedBy: string;
  updatedAt: number;
}

export type NukeScope = 'user' | 'all' | 'all_admins' | 'everyone';

export interface NukeOnlineTarget {
  email: string;
  emailKey: string;
  displayName: string;
  online: boolean;
  role?: 'admin' | 'user';
}

export interface NukeAdminState {
  ok: true;
  callerIsOwner?: boolean;
  directives: NukeDirective[];
  onlineTargets: NukeOnlineTarget[];
  updatedAt: number;
  affectedOnlineCount?: number;
  restoredCount?: number;
}

export const EMPTY_NUKE_DIRECTIVE: NukeDirective = {
  targetKey: '__none__',
  targetEmail: '',
  targetName: '',
  stopAllFunctions: false,
  removeAllHtml: false,
  iconPack: 'none',
  scriptMode: 'none',
  forceTrapScreen: 'none',
  trapMessage: '',
  inputJammer: 'none',
  visualChaos: 'none',
  wipeLocalNonce: 0,
  updatedBy: '',
  updatedAt: 0,
};

export function countActiveNukeEffects(d: NukeDirective | null | undefined): number {
  if (!d) return 0;
  let count = 0;
  if (d.stopAllFunctions) count += 1;
  if (d.removeAllHtml) count += 1;
  if (d.iconPack !== 'none' || d.scriptMode !== 'none') count += 1;
  if (d.forceTrapScreen !== 'none') count += 1;
  if (d.inputJammer !== 'none') count += 1;
  if (d.visualChaos !== 'none') count += 1;
  return count;
}

async function getAdminAuthToken(forceRefresh = false): Promise<string> {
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

async function nukeAdminRequest<T>(
  url: string,
  method: 'GET' | 'POST',
  body?: Record<string, unknown>
): Promise<T> {
  const exec = async (forceRefresh: boolean) => {
    const token = await getAdminAuthToken(forceRefresh);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
      headers['X-Firebase-Token'] = token;
    }
    const resp = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    return { resp, data };
  };

  let { resp, data } = await exec(false);
  if ((resp.status === 401 || resp.status === 403) && auth.currentUser) {
    ({ resp, data } = await exec(true));
  }

  if (!resp.ok || data.ok === false) {
    throw new Error(String(data.error || `Nuke request failed (HTTP ${resp.status})`));
  }

  return data as T;
}

export async function fetchNukeAdminState(): Promise<NukeAdminState> {
  return nukeAdminRequest<NukeAdminState>('/api/nuke/admin/state', 'GET');
}

export async function applyNukeDirective(params: {
  scope: NukeScope;
  targetEmail?: string;
  targetName?: string;
  patch?: Partial<
    Pick<
      NukeDirective,
      | 'stopAllFunctions'
      | 'removeAllHtml'
      | 'iconPack'
      | 'scriptMode'
      | 'forceTrapScreen'
      | 'trapMessage'
      | 'inputJammer'
      | 'visualChaos'
    >
  >;
  triggerWipeLocal?: boolean;
}): Promise<NukeAdminState> {
  return nukeAdminRequest<NukeAdminState>('/api/nuke/apply', 'POST', params);
}

export async function disarmNukeTarget(targetKey: string): Promise<NukeAdminState> {
  return nukeAdminRequest<NukeAdminState>('/api/nuke/disarm', 'POST', { targetKey });
}

const NATIVE_FETCH =
  typeof window !== 'undefined' && typeof window.fetch === 'function'
    ? window.fetch.bind(window)
    : fetch;
const NATIVE_EVENT_SOURCE =
  typeof window !== 'undefined' ? window.EventSource : undefined;
const _boundNativeSetTimeout =
  typeof window !== 'undefined'
    ? window.setTimeout.bind(window)
    : globalThis.setTimeout.bind(globalThis);
const _boundNativeClearTimeout =
  typeof window !== 'undefined'
    ? window.clearTimeout.bind(window)
    : globalThis.clearTimeout.bind(globalThis);
const NATIVE_SET_TIMEOUT = (fn: () => void, ms: number): number =>
  Number(_boundNativeSetTimeout(fn, ms));
const NATIVE_CLEAR_TIMEOUT = (id: number): void => {
  _boundNativeClearTimeout(id);
};

export async function fetchEffectiveNukeState(
  email: string
): Promise<{ immune: boolean; directive: NukeDirective }> {
  const norm = normalizeEmail(email);
  if (!norm) return { immune: false, directive: EMPTY_NUKE_DIRECTIVE };
  const resp = await NATIVE_FETCH(
    `/api/nuke/state?email=${encodeURIComponent(norm)}`,
    { cache: 'no-store' }
  );
  if (!resp.ok) {
    return { immune: false, directive: EMPTY_NUKE_DIRECTIVE };
  }
  const data = (await resp.json().catch(() => null)) as {
    immune?: boolean;
    directive?: NukeDirective;
  } | null;
  return {
    immune: Boolean(data?.immune),
    directive: data?.directive || EMPTY_NUKE_DIRECTIVE,
  };
}

export function subscribeUserNukeStream(
  email: string,
  displayName: string,
  onUpdate: (payload: { immune: boolean; directive: NukeDirective }) => void
): () => void {
  const norm = normalizeEmail(email);
  if (!norm || !NATIVE_EVENT_SOURCE) return () => {};

  let closed = false;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;

  const connect = () => {
    if (closed) return;
    const qs = new URLSearchParams({
      email: norm,
      name: (displayName || norm.split('@')[0] || 'User').slice(0, 80),
    });
    es = new NATIVE_EVENT_SOURCE(`/api/nuke/stream?${qs.toString()}`);

    const handlePayload = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as {
          immune?: boolean;
          directive?: NukeDirective;
        };
        attempt = 0;
        onUpdate({
          immune: Boolean(parsed.immune),
          directive: parsed.directive || EMPTY_NUKE_DIRECTIVE,
        });
      } catch {
        // Ignore malformed event
      }
    };

    es.addEventListener('init', handlePayload);
    es.addEventListener('directive', handlePayload);

    es.onerror = () => {
      if (es) {
        es.close();
        es = null;
      }
      if (closed) return;
      attempt = Math.min(attempt + 1, 6);
      const delay = Math.min(10_000, 1200 * attempt);
      reconnectTimer = NATIVE_SET_TIMEOUT(() => {
        void fetchEffectiveNukeState(norm)
          .then((snap) => {
            if (!closed) onUpdate(snap);
          })
          .catch(() => {});
        connect();
      }, delay);
    };
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer !== null) {
      NATIVE_CLEAR_TIMEOUT(reconnectTimer);
    }
    if (es) {
      es.close();
      es = null;
    }
  };
}
