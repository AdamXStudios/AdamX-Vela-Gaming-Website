import { auth, BOOTSTRAPPED_ADMIN_EMAIL } from './firebase';
import { normalizeEmail } from './adamxService';
import { getActiveDelegatedToken } from './staffVerifyService';
import type {
  AdminPollResult,
  LivePoll,
  PollCategory,
  PollStatus,
} from '../types';

export class PollApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'PollApiError';
    this.status = status;
  }
}

async function getPollAuthToken(forceRefresh = false): Promise<string> {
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

async function pollRequest<T>(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  body?: Record<string, unknown>,
  includeAuthToken = false
): Promise<T> {
  const execute = async (forceRefresh: boolean) => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (includeAuthToken) {
      const token = await getPollAuthToken(forceRefresh);
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers['X-Firebase-Token'] = token;
      }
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
  if (includeAuthToken && (resp.status === 401 || resp.status === 403) && auth.currentUser) {
    ({ resp, data } = await execute(true));
  }

  if (!resp.ok || data.ok === false) {
    throw new PollApiError(
      String(data.error || `Request failed (HTTP ${resp.status})`),
      resp.status
    );
  }
  return data as T;
}

export async function fetchLivePolls(
  email: string,
  refresh = false
): Promise<{ polls: LivePoll[]; serverNow: number }> {
  const qs = new URLSearchParams();
  const clean = normalizeEmail(email);
  if (clean) qs.set('email', clean);
  if (refresh) qs.set('refresh', '1');
  const data = await pollRequest<{
    ok: true;
    polls: LivePoll[];
    serverNow: number;
  }>(`/api/polls?${qs.toString()}`, 'GET');
  return {
    polls: Array.isArray(data.polls) ? data.polls : [],
    serverNow: Number(data.serverNow || Date.now()),
  };
}

export async function fetchAdminPollResults(
  refresh = false
): Promise<{ results: AdminPollResult[]; serverNow: number }> {
  const path = refresh
    ? '/api/polls/admin/results?refresh=1'
    : '/api/polls/admin/results';
  const data = await pollRequest<{
    ok: true;
    results: AdminPollResult[];
    serverNow: number;
  }>(path, 'GET', undefined, true);
  return {
    results: Array.isArray(data.results) ? data.results : [],
    serverNow: Number(data.serverNow || Date.now()),
  };
}

export function subscribeLivePollsStream(
  email: string,
  handlers: {
    onSnapshot: (polls: LivePoll[], serverNow: number) => void;
    onConnectionChange?: (connected: boolean) => void;
  }
): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }

  let closed = false;
  let source: EventSource | null = null;
  let reconnectTimer: number | null = null;
  const clean = normalizeEmail(email);

  const connect = () => {
    if (closed) return;
    const qs = new URLSearchParams();
    if (clean) qs.set('email', clean);
    try {
      source = new EventSource(`/api/polls/stream?${qs.toString()}`);
      source.onopen = () => {
        if (!closed) handlers.onConnectionChange?.(true);
      };
      source.addEventListener('polls', (ev) => {
        if (closed) return;
        try {
          const parsed = JSON.parse(String((ev as MessageEvent).data || '{}')) as {
            polls?: LivePoll[];
            serverNow?: number;
          };
          if (Array.isArray(parsed.polls)) {
            handlers.onSnapshot(parsed.polls, Number(parsed.serverNow || Date.now()));
          }
        } catch {
          // Ignore malformed event
        }
      });
      source.onerror = () => {
        if (closed) return;
        handlers.onConnectionChange?.(false);
        try {
          source?.close();
        } catch {
          // ignore
        }
        source = null;
        if (reconnectTimer === null) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 3000);
        }
      };
    } catch {
      handlers.onConnectionChange?.(false);
    }
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      source?.close();
    } catch {
      // ignore
    }
    source = null;
  };
}

export interface CreatePollFollowUpInput {
  prompt: string;
  showForOptionId: string; // 'all' or option index '0'..'5' or 'opt_1'..'opt_6'
  required: boolean;
}

export async function createLivePoll(params: {
  question: string;
  description: string;
  category: PollCategory;
  options: string[];
  followUpQuestions?: CreatePollFollowUpInput[];
  pinned: boolean;
  allowVoteChange: boolean;
  durationMinutes: number;
  actorName?: string;
}): Promise<LivePoll> {
  const data = await pollRequest<{ ok: true; poll: LivePoll }>(
    '/api/polls',
    'POST',
    {
      question: params.question,
      description: params.description,
      category: params.category,
      options: params.options,
      followUpQuestions: params.followUpQuestions || [],
      pinned: params.pinned,
      allowVoteChange: params.allowVoteChange,
      durationMinutes: params.durationMinutes,
      actorName: params.actorName || '',
    },
    true
  );
  return data.poll;
}

export async function updateLivePoll(
  pollId: string,
  patch: Partial<{
    question: string;
    description: string;
    category: PollCategory;
    status: PollStatus;
    pinned: boolean;
    allowVoteChange: boolean;
    closesAt: number;
  }>
): Promise<LivePoll> {
  const data = await pollRequest<{ ok: true; poll: LivePoll }>(
    `/api/polls/${encodeURIComponent(pollId)}`,
    'PATCH',
    patch as Record<string, unknown>,
    true
  );
  return data.poll;
}

export async function deleteLivePoll(pollId: string): Promise<void> {
  await pollRequest<{ ok: true; pollId: string }>(
    `/api/polls/${encodeURIComponent(pollId)}`,
    'DELETE',
    undefined,
    true
  );
}

export async function castPollVote(params: {
  pollId: string;
  optionId: string;
  email: string;
  voterName?: string;
  responses?: Array<{ questionId: string; answer: string }>;
}): Promise<LivePoll> {
  const clean = normalizeEmail(params.email);
  const includeAuth = clean === BOOTSTRAPPED_ADMIN_EMAIL || Boolean(auth.currentUser);
  const data = await pollRequest<{ ok: true; poll: LivePoll }>(
    `/api/polls/${encodeURIComponent(params.pollId)}/vote`,
    'POST',
    {
      optionId: params.optionId,
      email: clean,
      voterName: params.voterName || '',
      responses: params.responses || [],
    },
    includeAuth
  );
  return data.poll;
}

export function formatPollCountdown(closesAt: number, nowMs = Date.now()): string {
  if (!closesAt || closesAt <= 0) return '';
  const diff = closesAt - nowMs;
  if (diff <= 0) return 'Ended';
  const mins = Math.ceil(diff / 60_000);
  if (mins < 60) return `Ends in ${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins > 0 ? `Ends in ${hrs}h ${remMins}m` : `Ends in ${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `Ends in ${days}d ${remHrs}h` : `Ends in ${days}d`;
}
