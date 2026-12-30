import { getChatAuthToken } from './chatService';
import { auth } from './firebase';
import type {
  ClientDiagnosticsSnapshot,
  DiagnosticSeverity,
  SupportRepairActionId,
} from './supportDiagnostics';

export type SupportCategory =
  | 'proxy_site'
  | 'games'
  | 'account_whitelist'
  | 'stealth_setup'
  | 'chat_polls'
  | 'bug_report'
  | 'other';

export type SupportUrgency = 'low' | 'normal' | 'high' | 'urgent';
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved';
export type SupportSenderType = 'user' | 'bot' | 'staff' | 'system';
export type SupportSenderRole = 'User' | 'Bot' | 'Mod' | 'Admin';

export interface SupportMessage {
  id: string;
  ticketId: string;
  senderType: SupportSenderType;
  senderName: string;
  senderRole: SupportSenderRole;
  text: string;
  createdAt: number;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  userKey: string;
  userName: string;
  category: SupportCategory;
  urgency: SupportUrgency;
  accountOrItem: string;
  summary: string;
  status: SupportTicketStatus;
  escalatedToHuman: boolean;
  escalationReason: string;
  assignedStaffUid: string;
  assignedStaffName: string;
  nextSteps: string;
  createdAt: number;
  updatedAt: number;
  messages: SupportMessage[];
}

export interface SupportTriageDraft {
  category: SupportCategory;
  urgency: SupportUrgency;
  accountOrItem: string;
  summary: string;
}

export interface BotDetectedIssue {
  severity: DiagnosticSeverity;
  title: string;
  cause: string;
}

export interface BotActionStep {
  step: string;
  detail: string;
  actionId?: SupportRepairActionId;
}

export interface BotRecommendedAction {
  id: SupportRepairActionId;
  label: string;
  description: string;
}

export interface BotChatMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  createdAt: number;
  screenshotDataUrl?: string;
  screenshotLabel?: string;
  visualDiagnosis?: string;
  detectedIssues?: BotDetectedIssue[];
  actionSteps?: BotActionStep[];
  recommendedActions?: BotRecommendedAction[];
  quickReplies?: string[];
  handoffSuggested?: boolean;
  handoffReason?: string;
  resolvedByBot?: boolean;
}

export interface BotMessageResponse {
  ok: boolean;
  reply: string;
  visualDiagnosis?: string;
  detectedIssues?: BotDetectedIssue[];
  actionSteps?: BotActionStep[];
  recommendedActions?: BotRecommendedAction[];
  suggestedQuickReplies: string[];
  triage: SupportTriageDraft;
  readyToCreateTicket: boolean;
  needsHumanHandoff: boolean;
  handoffReason: string;
  recommendedNextSteps: string;
  issueResolvedByBot: boolean;
  botTurnCount: number;
}

export interface ServerDiagnosticCheck {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'error';
  detail: string;
  fixActionId?: SupportRepairActionId;
}

export interface ServerDiagnosticsResponse {
  ok: boolean;
  checkedAt: number;
  overallStatus: 'healthy' | 'degraded' | 'issues';
  checks: ServerDiagnosticCheck[];
}

export interface UrlDoctorResponse {
  ok: boolean;
  url: string;
  host: string;
  verdict: 'reachable' | 'blocked_by_admin' | 'waf_challenge' | 'iframe_blocked' | 'unreachable';
  statusCode: number;
  latencyMs: number;
  recommendedMode: 'direct' | 'sw' | 'w3schools_script' | 'blocked';
  recommendedActionId?: SupportRepairActionId;
  explanation: string;
  checks: Array<{ label: string; status: 'ok' | 'warning' | 'error'; detail: string }>;
}

export const SUPPORT_CATEGORY_LABELS: Record<SupportCategory, string> = {
  proxy_site: 'Site / Proxy Issue',
  games: 'Game Not Working',
  account_whitelist: 'Account & Whitelist',
  stealth_setup: 'Disguise & Setup',
  chat_polls: 'Chat & Live Polls',
  bug_report: 'Bug Report',
  other: 'General Help',
};

export const SUPPORT_URGENCY_LABELS: Record<SupportUrgency, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};

export const SUPPORT_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
};

const HELPDESK_BASE = '/api/helpdesk';

async function buildAuthHeaders(
  includeStaffToken: boolean,
  forceRefresh = false,
  hasJsonBody = true
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  if (includeStaffToken) {
    const token = await getChatAuthToken(forceRefresh);
    if (token) {
      headers.Authorization = `Bearer ${token}`;
      headers['X-Firebase-Token'] = token;
    }
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 26_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out on your network. Please try again or log a ticket directly.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

async function parseJsonResponse<T>(resp: Response, fallbackError: string): Promise<T> {
  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  const text = await resp.text().catch(() => '');
  let parsed: Record<string, unknown> | null = null;
  if (text.trim()) {
    try {
      const raw = JSON.parse(text) as unknown;
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        parsed = raw as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  }

  if (!resp.ok || parsed?.ok === false) {
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      throw new Error(parsed.error.trim());
    }
    if (!contentType.includes('application/json') && /<html|<!doctype/i.test(text)) {
      throw new Error(
        'Your network interrupted this support request. Try refreshing or logging a ticket directly.'
      );
    }
    throw new Error(fallbackError);
  }

  if (!parsed) {
    throw new Error(
      'Received an unexpected response from the network. Please retry or log a ticket directly.'
    );
  }
  return parsed as T;
}

async function supportRequest<T>(opts: {
  url: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  includeStaffToken: boolean;
  fallbackError: string;
  timeoutMs?: number;
}): Promise<T> {
  const hasJsonBody = opts.body !== undefined;
  const run = async (forceRefresh: boolean) => {
    const headers = await buildAuthHeaders(opts.includeStaffToken, forceRefresh, hasJsonBody);
    return fetchWithTimeout(
      opts.url,
      {
        method: opts.method,
        headers,
        body: hasJsonBody ? JSON.stringify(opts.body) : undefined,
      },
      opts.timeoutMs ?? 26_000
    );
  };

  let resp = await run(false);
  if (opts.includeStaffToken && (resp.status === 401 || resp.status === 403) && auth.currentUser) {
    resp = await run(true);
  }
  return parseJsonResponse<T>(resp, opts.fallbackError);
}

export async function sendSupportBotMessage(params: {
  email: string;
  username: string;
  message: string;
  history: Array<{ sender: 'user' | 'bot'; text: string }>;
  triage: SupportTriageDraft;
  screenshot?: {
    base64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    label?: string;
  } | null;
  diagnostics?: ClientDiagnosticsSnapshot | null;
  includeStaffToken?: boolean;
}): Promise<BotMessageResponse> {
  return supportRequest<BotMessageResponse>({
    url: `${HELPDESK_BASE}/assist`,
    method: 'POST',
    includeStaffToken: Boolean(params.includeStaffToken),
    body: {
      email: params.email,
      username: params.username,
      message: params.message,
      history: params.history,
      triage: params.triage,
      screenshot: params.screenshot || undefined,
      diagnostics: params.diagnostics || undefined,
    },
    fallbackError: 'Could not reach the support assistant.',
    timeoutMs: 38_000,
  });
}

export async function fetchServerDiagnostics(
  email: string
): Promise<ServerDiagnosticsResponse> {
  const qs = email ? `?email=${encodeURIComponent(email)}` : '';
  return supportRequest<ServerDiagnosticsResponse>({
    url: `${HELPDESK_BASE}/diagnostics${qs}`,
    method: 'GET',
    includeStaffToken: false,
    fallbackError: 'Could not run server health scan.',
    timeoutMs: 12_000,
  });
}

export async function runUrlProxyDoctor(params: {
  email: string;
  username: string;
  url: string;
  includeStaffToken?: boolean;
}): Promise<UrlDoctorResponse> {
  return supportRequest<UrlDoctorResponse>({
    url: `${HELPDESK_BASE}/test-url`,
    method: 'POST',
    includeStaffToken: Boolean(params.includeStaffToken),
    body: {
      email: params.email,
      username: params.username,
      url: params.url,
    },
    fallbackError: 'Could not test that website right now.',
    timeoutMs: 15_000,
  });
}

export async function fetchSupportTickets(params: {
  email: string;
  scope: 'mine' | 'all';
  includeStaffToken?: boolean;
  refresh?: boolean;
}): Promise<SupportTicket[]> {
  const qs = new URLSearchParams();
  qs.set('scope', params.scope);
  if (params.email) qs.set('email', params.email);
  if (params.refresh) qs.set('refresh', '1');
  const data = await supportRequest<{ tickets?: SupportTicket[] }>({
    url: `${HELPDESK_BASE}/tickets?${qs.toString()}`,
    method: 'GET',
    includeStaffToken: params.scope === 'all' || Boolean(params.includeStaffToken),
    fallbackError: 'Failed to load support tickets.',
    timeoutMs: 15_000,
  });
  return Array.isArray(data.tickets) ? data.tickets : [];
}

export async function createSupportTicket(params: {
  email: string;
  username: string;
  category: SupportCategory;
  urgency: SupportUrgency;
  accountOrItem: string;
  summary: string;
  escalatedToHuman: boolean;
  escalationReason?: string;
  nextSteps?: string;
  transcript?: Array<{ sender: 'user' | 'bot'; text: string }>;
  includeStaffToken?: boolean;
}): Promise<SupportTicket> {
  const data = await supportRequest<{ ticket: SupportTicket }>({
    url: `${HELPDESK_BASE}/tickets`,
    method: 'POST',
    includeStaffToken: Boolean(params.includeStaffToken),
    body: params,
    fallbackError: 'Could not create support ticket.',
    timeoutMs: 20_000,
  });
  return data.ticket;
}

export async function postSupportTicketMessage(params: {
  ticketId: string;
  email: string;
  username: string;
  text: string;
  includeStaffToken?: boolean;
}): Promise<{ ticket: SupportTicket; message: SupportMessage }> {
  return supportRequest<{ ticket: SupportTicket; message: SupportMessage }>({
    url: `${HELPDESK_BASE}/tickets/${encodeURIComponent(params.ticketId)}/messages`,
    method: 'POST',
    includeStaffToken: Boolean(params.includeStaffToken),
    body: {
      email: params.email,
      username: params.username,
      text: params.text,
    },
    fallbackError: 'Could not send ticket reply.',
    timeoutMs: 20_000,
  });
}

export async function updateSupportTicket(params: {
  ticketId: string;
  email?: string;
  username?: string;
  actorName?: string;
  includeStaffToken?: boolean;
  // Staff fields
  status?: SupportTicketStatus;
  urgency?: SupportUrgency;
  claim?: boolean;
  escalatedToHuman?: boolean;
  escalationReason?: string;
  nextSteps?: string;
  // Member action
  action?: 'escalate' | 'resolve';
}): Promise<SupportTicket> {
  const { ticketId, includeStaffToken, ...payload } = params;
  const data = await supportRequest<{ ticket: SupportTicket }>({
    url: `${HELPDESK_BASE}/tickets/${encodeURIComponent(ticketId)}`,
    method: 'PATCH',
    includeStaffToken: Boolean(includeStaffToken),
    body: payload,
    fallbackError: 'Could not update ticket status.',
    timeoutMs: 20_000,
  });
  return data.ticket;
}

export async function deleteSupportTicket(ticketId: string): Promise<void> {
  await supportRequest<{ ok: true }>({
    url: `${HELPDESK_BASE}/tickets/${encodeURIComponent(ticketId)}`,
    method: 'DELETE',
    includeStaffToken: true,
    fallbackError: 'Could not delete ticket.',
    timeoutMs: 20_000,
  });
}

export function subscribeSupportStream(params: {
  email: string;
  isStaff: boolean;
  onSnapshot: (tickets: SupportTicket[]) => void;
  onTicketUpserted: (ticket: SupportTicket) => void;
  onTicketDeleted: (ticketId: string) => void;
  onConnectionChange?: (connected: boolean) => void;
}): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    params.onConnectionChange?.(false);
    return () => {};
  }

  let closed = false;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;

  const connect = async () => {
    if (closed) return;
    if (es) {
      es.close();
      es = null;
    }

    let url = `${HELPDESK_BASE}/stream?email=${encodeURIComponent(params.email)}`;
    if (params.isStaff) {
      try {
        const tokData = await supportRequest<{ streamToken?: string }>({
          url: `${HELPDESK_BASE}/stream-token`,
          method: 'POST',
          includeStaffToken: true,
          fallbackError: 'Could not authorize live support stream.',
          timeoutMs: 10_000,
        });
        if (tokData.streamToken) {
          url = `${HELPDESK_BASE}/stream?streamToken=${encodeURIComponent(tokData.streamToken)}`;
        }
      } catch {
        // Fallback to personal stream if token fetch transiently fails; REST polling keeps staff queue synced
      }
    }

    if (closed) return;

    try {
      es = new EventSource(url);
    } catch {
      params.onConnectionChange?.(false);
      return;
    }

    es.onopen = () => {
      if (closed) return;
      attempt = 0;
      params.onConnectionChange?.(true);
    };
    es.onmessage = (evt) => {
      if (closed) return;
      try {
        const data = JSON.parse(String(evt.data || '{}')) as {
          type?: string;
          tickets?: SupportTicket[];
          ticket?: SupportTicket | { id?: string };
        };
        if (data.type === 'support_snapshot' && Array.isArray(data.tickets)) {
          params.onConnectionChange?.(true);
          params.onSnapshot(data.tickets);
        } else if (data.type === 'ticket_upserted' && data.ticket && 'ticketNumber' in data.ticket) {
          params.onTicketUpserted(data.ticket as SupportTicket);
        } else if (data.type === 'ticket_deleted' && data.ticket?.id) {
          params.onTicketDeleted(data.ticket.id);
        }
      } catch {
        // Ignore malformed SSE frame
      }
    };
    es.onerror = () => {
      if (closed) return;
      params.onConnectionChange?.(false);
      if (es) {
        es.close();
        es = null;
      }
      const delay = Math.min(2000 * 2 ** Math.min(attempt, 4), 20_000);
      attempt += 1;
      reconnectTimer = window.setTimeout(() => {
        void connect();
      }, delay);
    };
  };

  void connect();

  return () => {
    closed = true;
    params.onConnectionChange?.(false);
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    if (es) {
      es.close();
      es = null;
    }
  };
}

export type SupportStaffAlertKind =
  | 'new_ticket'
  | 'human_escalation'
  | 'member_reply'
  | 'live_request';

export interface SupportStaffAlert {
  id: string;
  kind: SupportStaffAlertKind;
  ticketId: string;
  ticketNumber: string;
  requesterName: string;
  requesterEmail: string;
  requesterUserKey: string;
  category: SupportCategory;
  urgency: SupportUrgency;
  summary: string;
  preview: string;
  escalatedToHuman: boolean;
  createdAt: number;
  openCount?: number;
  escalatedCount?: number;
}

export function subscribeStaffSupportAlerts(params: {
  email: string;
  isVerifiedStaff: boolean;
  onReady?: (counts: { openCount: number; escalatedCount: number }) => void;
  onAlert: (alert: SupportStaffAlert) => void;
}): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }

  let closed = false;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;
  const seenAlertIds = new Set<string>();

  const connect = async () => {
    if (closed) return;
    if (es) {
      es.close();
      es = null;
    }

    let url = `${HELPDESK_BASE}/staff-alerts-stream?email=${encodeURIComponent(params.email)}`;
    if (params.isVerifiedStaff) {
      try {
        const tokData = await supportRequest<{ streamToken?: string }>({
          url: `${HELPDESK_BASE}/stream-token`,
          method: 'POST',
          includeStaffToken: true,
          fallbackError: 'Could not authorize staff support alert stream.',
          timeoutMs: 10_000,
        });
        if (tokData.streamToken) {
          url = `${HELPDESK_BASE}/staff-alerts-stream?streamToken=${encodeURIComponent(
            tokData.streamToken
          )}&email=${encodeURIComponent(params.email)}`;
        }
      } catch {
        // Fall back to server-verified email check on /staff-alerts-stream
      }
    }

    if (closed) return;

    try {
      es = new EventSource(url);
    } catch {
      return;
    }

    es.onopen = () => {
      if (closed) return;
      attempt = 0;
    };

    es.addEventListener('support:staff-ready', (evt) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(String((evt as MessageEvent).data || '{}')) as {
          openCount?: number;
          escalatedCount?: number;
        };
        params.onReady?.({
          openCount: Number(parsed.openCount) || 0,
          escalatedCount: Number(parsed.escalatedCount) || 0,
        });
      } catch {
        // Ignore malformed ready frame
      }
    });

    es.addEventListener('support:staff-alert', (evt) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(
          String((evt as MessageEvent).data || '{}')
        ) as SupportStaffAlert;
        if (!parsed || typeof parsed.id !== 'string' || !parsed.id) return;
        if (seenAlertIds.has(parsed.id)) return;
        seenAlertIds.add(parsed.id);
        if (seenAlertIds.size > 200) {
          const oldest = seenAlertIds.values().next().value;
          if (oldest) seenAlertIds.delete(oldest);
        }
        params.onAlert(parsed);
      } catch {
        // Ignore malformed alert frame
      }
    });

    es.onerror = () => {
      if (closed) return;
      if (es) {
        es.close();
        es = null;
      }
      const delay = Math.min(2500 * 2 ** Math.min(attempt, 4), 25_000);
      attempt += 1;
      reconnectTimer = window.setTimeout(() => {
        void connect();
      }, delay);
    };
  };

  void connect();

  return () => {
    closed = true;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    if (es) {
      es.close();
      es = null;
    }
  };
}

export function formatRelativeSupportTime(ts: number): string {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}
