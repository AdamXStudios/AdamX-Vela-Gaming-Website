import { auth, BOOTSTRAPPED_ADMIN_EMAIL } from './firebase';
import { normalizeEmail, toMillis } from './adamxService';
import { isRainbowOwnerIdentity } from './ownerBadge';
import { getActiveDelegatedToken } from './staffVerifyService';
import type {
  AiAutoModSensitivity,
  AiAutoModStats,
  AiAutoModTestResult,
  AutoModAction,
  ChatChannelId,
  ChatConfig,
  ChatMessage,
  ChatModLog,
  ChatRole,
  ChatSanction,
  LiveChatPresenceUser,
  MuteDurationKey,
  SlowModeSeconds,
} from '../components/chat/chatTypes';
import { DEFAULT_CHAT_CONFIG } from '../components/chat/chatTypes';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildAutoModPattern(word: string): RegExp {
  const prefix = /^[a-z0-9_]/i.test(word) ? '\\b' : '';
  const suffix = /[a-z0-9_]$/i.test(word) ? '\\b' : '';
  return new RegExp(`${prefix}${escapeRegex(word)}${suffix}`, 'gi');
}

export function applyAutoMod(
  rawText: string,
  bannedWords: string[],
  action: AutoModAction
): {
  blocked: boolean;
  censored: boolean;
  text: string;
  matchedWords: string[];
} {
  const matched: string[] = [];
  let text = rawText;

  for (const rawWord of bannedWords) {
    const word = rawWord.trim();
    if (!word) continue;
    const pattern = buildAutoModPattern(word);
    if (pattern.test(text)) {
      matched.push(word);
      if (action === 'censor') {
        pattern.lastIndex = 0;
        text = text.replace(pattern, '***');
      }
    }
  }

  if (matched.length === 0) {
    return { blocked: false, censored: false, text: rawText, matchedWords: [] };
  }

  if (action === 'block') {
    return { blocked: true, censored: false, text: rawText, matchedWords: matched };
  }

  return { blocked: false, censored: true, text, matchedWords: matched };
}

export function isSanctionActive(
  sanction: ChatSanction | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!sanction) return false;
  if (sanction.type === 'ban') return true;
  if (sanction.expiresAt === 0) return true;
  return sanction.expiresAt > nowMs;
}

export function formatChatClock(ts: number): string {
  if (!ts) return 'just now';
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCountdown(expiresAt: number, nowMs: number): string {
  if (expiresAt === 0) return 'Permanent';
  const remaining = Math.max(0, Math.ceil((expiresAt - nowMs) / 1000));
  if (remaining <= 0) return 'Expired';
  const hrs = Math.floor(remaining / 3600);
  const mins = Math.floor((remaining % 3600) / 60);
  const secs = remaining % 60;
  if (hrs > 0) return `${hrs}h ${mins}m left`;
  if (mins > 0) return `${mins}m ${secs}s left`;
  return `${secs}s left`;
}

// --- Parsers ---

export function parseChatConfigDoc(data?: Record<string, unknown>): ChatConfig {
  if (!data) return { ...DEFAULT_CHAT_CONFIG };
  const rawSlow = Number(data.slowModeSeconds ?? 0);
  const slowModeSeconds: SlowModeSeconds =
    rawSlow === 5 || rawSlow === 15 || rawSlow === 30 ? rawSlow : 0;
  const rawAction = String(data.autoModAction || 'censor');
  const autoModAction: AutoModAction = rawAction === 'block' ? 'block' : 'censor';
  const rawSens = String(data.aiAutoModSensitivity || 'balanced').toLowerCase();
  const aiAutoModSensitivity: AiAutoModSensitivity =
    rawSens === 'relaxed' || rawSens === 'strict' ? rawSens : 'balanced';
  const aiAutoModEnabled =
    typeof data.aiAutoModEnabled === 'boolean' ? data.aiAutoModEnabled : true;
  const aiAutoModAutoMute =
    typeof data.aiAutoModAutoMute === 'boolean' ? data.aiAutoModAutoMute : true;
  const aiAutoModCustomRules = String(data.aiAutoModCustomRules || '').trim().slice(0, 400);
  const bannedWords = Array.isArray(data.bannedWords)
    ? data.bannedWords
        .map((w) => String(w || '').trim())
        .filter((w) => w.length > 0 && w.length <= 120)
        .slice(0, 100)
    : [];

  return {
    locked: Boolean(data.locked),
    slowModeSeconds,
    bannedWords,
    autoModAction,
    aiAutoModEnabled,
    aiAutoModSensitivity,
    aiAutoModAutoMute,
    aiAutoModCustomRules,
    updatedBy: String(data.updatedBy || ''),
    updatedAt: toMillis(data.updatedAt),
  };
}

export function parseChatMessageDoc(
  id: string,
  data: Record<string, unknown>
): ChatMessage {
  const rawCh = String(data.channelId || 'general');
  const channelId: ChatChannelId =
    rawCh === 'support' || rawCh === 'staff-only' ? rawCh : 'general';
  const userKey = String(data.userKey || '');
  const email = String(data.email || '');
  const rawRole = String(data.role || 'User');
  const role: ChatRole = isRainbowOwnerIdentity(email, userKey)
    ? 'Owner'
    : rawRole === 'Owner' || rawRole === 'Admin' || rawRole === 'Mod'
    ? rawRole
    : 'User';

  let replyTo: ChatMessage['replyTo'];
  if (data.replyTo && typeof data.replyTo === 'object') {
    const r = data.replyTo as Record<string, unknown>;
    const rMsgId = String(r.messageId || '').trim();
    const rUserKey = String(r.userKey || '').trim();
    const rUsername = String(r.username || '').trim();
    const rText = String(r.text || '').trim();
    const rRawRole = String(r.role || 'User');
    const rRole: ChatRole = isRainbowOwnerIdentity('', rUserKey)
      ? 'Owner'
      : rRawRole === 'Owner' || rRawRole === 'Admin' || rRawRole === 'Mod'
      ? rRawRole
      : 'User';
    if (rMsgId && rUserKey && rUsername && rText) {
      replyTo = {
        messageId: rMsgId,
        userKey: rUserKey,
        username: rUsername.slice(0, 120),
        role: rRole,
        text: rText.slice(0, 240),
      };
    }
  }

  return {
    id,
    channelId,
    userKey,
    email,
    username: String(data.username || 'User'),
    role,
    text: String(data.text || ''),
    pinned: Boolean(data.pinned),
    isAdminHighlight: Boolean(data.isAdminHighlight),
    isSystemAlert: Boolean(data.isSystemAlert),
    censored: Boolean(data.censored),
    warned: Boolean(data.warned),
    ...(replyTo ? { replyTo } : {}),
    createdAt: toMillis(data.createdAt) || Date.now(),
    updatedAt: toMillis(data.updatedAt) || Date.now(),
  };
}

export function parseChatSanctionDoc(
  id: string,
  data: Record<string, unknown>
): ChatSanction {
  return {
    userKey: String(data.userKey || id),
    email: String(data.email || ''),
    username: String(data.username || 'User'),
    type: data.type === 'ban' ? 'ban' : 'mute',
    durationLabel: String(data.durationLabel || 'Permanent'),
    expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : 0,
    reason: String(data.reason || ''),
    issuedBy: String(data.issuedBy || ''),
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
  };
}

export function parseChatModLogDoc(
  id: string,
  data: Record<string, unknown>
): ChatModLog {
  const rawSev = String(data.severity || 'info');
  const severity: ChatModLog['severity'] =
    rawSev === 'danger' || rawSev === 'warning' ? rawSev : 'info';

  return {
    id,
    action: String(data.action || ''),
    target: String(data.target || ''),
    detail: String(data.detail || ''),
    actor: String(data.actor || ''),
    actorUid: String(data.actorUid || ''),
    severity,
    createdAt: toMillis(data.createdAt) || Date.now(),
  };
}

// --- Real-Time Server-Authoritative Chat & Moderation Transport ---

function getIdTokenWithTimeout(forceRefresh: boolean, timeoutMs = 3500): Promise<string> {
  const user = auth.currentUser;
  if (!user) return Promise.resolve('');
  return Promise.race([
    user.getIdToken(forceRefresh),
    new Promise<string>((_, reject) => {
      window.setTimeout(() => reject(new Error('Token refresh timed out')), timeoutMs);
    }),
  ]);
}

export async function getChatAuthToken(forceRefresh = false): Promise<string> {
  try {
    const currentEmail = normalizeEmail(auth.currentUser?.email || '');
    if (auth.currentUser && currentEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
      return await getIdTokenWithTimeout(forceRefresh);
    }
    const delegated = getActiveDelegatedToken();
    if (delegated) return delegated;
    if (!auth.currentUser) return '';
    return await getIdTokenWithTimeout(forceRefresh);
  } catch {
    return getActiveDelegatedToken();
  }
}

export function getChatWebSocketUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/ws-chat`;
}

export class ChatApiError extends Error {
  status: number;
  retryAfterSeconds?: number;
  sanction?: ChatSanction;

  constructor(
    message: string,
    status: number,
    extra?: { retryAfterSeconds?: number; sanction?: ChatSanction }
  ) {
    super(message);
    this.name = 'ChatApiError';
    this.status = status;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
    this.sanction = extra?.sanction;
  }
}

async function chatPost<T>(
  path: string,
  payload: Record<string, unknown>,
  includeAuthToken = false
): Promise<T> {
  const execute = async (forceRefresh: boolean) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (includeAuthToken) {
      const token = await getChatAuthToken(forceRefresh);
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers['X-Firebase-Token'] = token;
      }
    }

    const resp = await fetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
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
    throw new ChatApiError(
      String(data.error || `Request failed (HTTP ${resp.status})`),
      resp.status,
      {
        retryAfterSeconds:
          typeof data.retryAfterSeconds === 'number'
            ? data.retryAfterSeconds
            : undefined,
        sanction:
          data.sanction && typeof data.sanction === 'object'
            ? (data.sanction as ChatSanction)
            : undefined,
      }
    );
  }
  return data as T;
}

export interface LiveChatStateSnapshot {
  ok: boolean;
  channelId: ChatChannelId;
  config: ChatConfig;
  messages: ChatMessage[];
  ownSanction: ChatSanction | null;
  presence: LiveChatPresenceUser[];
  allSanctions?: ChatSanction[];
  modLogs?: ChatModLog[];
  aiAutoModStats?: AiAutoModStats;
  serverNow: number;
}

export async function fetchLiveChatState(params: {
  channelId: ChatChannelId;
  email: string;
  username?: string;
  includeModToken?: boolean;
  refresh?: boolean;
}): Promise<LiveChatStateSnapshot> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (params.includeModToken) {
    const token = await getChatAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
      headers['X-Firebase-Token'] = token;
    }
  }
  const cleanEmail = normalizeEmail(params.email);
  const qs = new URLSearchParams({
    channel: params.channelId,
    email: cleanEmail,
    ...(params.username ? { username: params.username.trim().slice(0, 120) } : {}),
    ...(params.refresh ? { refresh: '1' } : {}),
  });
  const resp = await fetch(`/api/chat/state?${qs.toString()}`, {
    headers,
    cache: 'no-store',
  });
  const data = (await resp.json().catch(() => ({}))) as Partial<LiveChatStateSnapshot> & {
    error?: string;
  };
  if (!resp.ok || !data.ok) {
    throw new ChatApiError(
      data.error || `Failed to load chat state (HTTP ${resp.status})`,
      resp.status
    );
  }
  return data as LiveChatStateSnapshot;
}

export function notifyLeaveChat(email: string): void {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return;
  const payload = JSON.stringify({ email: cleanEmail });
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      if (navigator.sendBeacon('/api/chat/leave', blob)) {
        return;
      }
    }
  } catch {
    // Fall through to keepalive fetch
  }
  void fetch('/api/chat/leave', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}

export async function sendChatMessage(params: {
  channelId: ChatChannelId;
  email: string;
  username: string;
  text: string;
  sendMode?: 'normal' | 'admin' | 'system';
  includeModToken?: boolean;
  mentions?: string[];
  replyToMessageId?: string;
}): Promise<{
  message: ChatMessage;
  censored: boolean;
  warned?: boolean;
  aiAutoMod?: { verdict: 'censor' | 'warn'; reason: string };
}> {
  const res = await chatPost<{
    ok: true;
    message: ChatMessage;
    censored: boolean;
    warned?: boolean;
    aiAutoMod?: { verdict: 'censor' | 'warn'; reason: string };
  }>(
    '/api/chat/messages',
    {
      channelId: params.channelId,
      email: normalizeEmail(params.email),
      username: params.username,
      text: params.text,
      sendMode: params.sendMode || 'normal',
      ...(params.mentions && params.mentions.length > 0
        ? { mentions: params.mentions }
        : {}),
      ...(params.replyToMessageId
        ? { replyToMessageId: params.replyToMessageId }
        : {}),
    },
    Boolean(params.includeModToken)
  );
  return {
    message: res.message,
    censored: Boolean(res.censored),
    warned: Boolean(res.warned),
    aiAutoMod: res.aiAutoMod,
  };
}

export async function togglePinChatMessage(params: {
  message: ChatMessage;
  actorName: string;
}): Promise<void> {
  await chatPost(
    '/api/chat/moderate/pin',
    {
      messageId: params.message.id,
      channelId: params.message.channelId,
      pinned: !params.message.pinned,
      username: params.message.username,
      text: params.message.text,
      actorName: params.actorName,
    },
    true
  );
}

export async function deleteChatMessage(params: {
  message: ChatMessage;
  actorName: string;
}): Promise<void> {
  await chatPost(
    '/api/chat/moderate/delete',
    {
      messageId: params.message.id,
      channelId: params.message.channelId,
      username: params.message.username,
      text: params.message.text,
      actorName: params.actorName,
    },
    true
  );
}

export async function warnChatUser(params: {
  channelId: ChatChannelId;
  targetUsername: string;
  targetEmail: string;
  reason: string;
  messageId?: string;
  actorName: string;
}): Promise<void> {
  await chatPost(
    '/api/chat/moderate/warn',
    {
      channelId: params.channelId,
      targetUsername: params.targetUsername,
      targetEmail: normalizeEmail(params.targetEmail),
      reason: params.reason,
      messageId: params.messageId,
      actorName: params.actorName,
    },
    true
  );
}

export async function clearChannelMessages(params: {
  channelId: ChatChannelId;
  actorName: string;
}): Promise<number> {
  const res = await chatPost<{ ok: true; removed: number }>(
    '/api/chat/moderate/clear',
    {
      channelId: params.channelId,
      actorName: params.actorName,
    },
    true
  );
  return Number(res.removed || 0);
}

export async function saveChatConfig(params: {
  config: Omit<ChatConfig, 'updatedBy' | 'updatedAt'>;
  actorName: string;
  logAction: string;
  logDetail: string;
  logSeverity?: 'info' | 'warning' | 'danger';
}): Promise<ChatConfig> {
  const res = await chatPost<{ ok: true; config: ChatConfig }>(
    '/api/chat/moderate/config',
    {
      locked: Boolean(params.config.locked),
      slowModeSeconds: params.config.slowModeSeconds,
      bannedWords: params.config.bannedWords,
      autoModAction: params.config.autoModAction,
      aiAutoModEnabled: Boolean(params.config.aiAutoModEnabled),
      aiAutoModSensitivity: params.config.aiAutoModSensitivity,
      aiAutoModAutoMute: Boolean(params.config.aiAutoModAutoMute),
      aiAutoModCustomRules: params.config.aiAutoModCustomRules,
      actorName: params.actorName,
      logAction: params.logAction,
      logDetail: params.logDetail,
      logSeverity: params.logSeverity ?? 'info',
    },
    true
  );
  return res.config;
}

export async function testAiAutoModMessage(params: {
  text: string;
  channelId: ChatChannelId;
}): Promise<AiAutoModTestResult> {
  const res = await chatPost<{ ok: true; result: AiAutoModTestResult }>(
    '/api/chat/automod/test',
    {
      text: params.text,
      channelId: params.channelId,
    },
    true
  );
  return res.result;
}

export async function applyChatSanction(params: {
  targetEmail: string;
  targetUsername: string;
  type: 'mute' | 'ban';
  durationKey?: MuteDurationKey;
  reason: string;
  channelId: ChatChannelId;
  actorName: string;
}): Promise<ChatSanction> {
  const res = await chatPost<{ ok: true; sanction: ChatSanction }>(
    '/api/chat/moderate/sanction',
    {
      targetEmail: normalizeEmail(params.targetEmail),
      targetUsername: params.targetUsername,
      type: params.type,
      durationKey: params.durationKey,
      reason: params.reason,
      channelId: params.channelId,
      actorName: params.actorName,
    },
    true
  );
  return res.sanction;
}

export async function liftChatSanction(params: {
  sanction: ChatSanction;
  actorName: string;
}): Promise<void> {
  await chatPost(
    '/api/chat/moderate/unsanction',
    {
      userKey: params.sanction.userKey,
      email: params.sanction.email,
      username: params.sanction.username,
      type: params.sanction.type,
      actorName: params.actorName,
    },
    true
  );
}

export interface ChatActivityAlert {
  id: string;
  channelId: 'general' | 'support';
  senderEmail: string;
  username: string;
  role: ChatRole;
  preview: string;
  createdAt: number;
}

export interface ChatMentionAlert {
  id: string;
  messageId: string;
  channelId: ChatChannelId;
  senderEmail: string;
  senderUserKey: string;
  senderUsername: string;
  senderRole: ChatRole;
  targetUserKeys: string[];
  targetEmails: string[];
  mentionsEveryone: boolean;
  preview: string;
  createdAt: number;
}

export function subscribeChatActivityAlerts(
  onAlert: (alert: ChatActivityAlert) => void,
  onMentionAlert?: (alert: ChatMentionAlert) => void
): () => void {
  let disposed = false;
  let source: EventSource | null = null;
  let reconnectTimer: number | null = null;
  const seenIds = new Set<string>();
  const seenMentionIds = new Set<string>();

  const connect = () => {
    if (disposed) return;
    try {
      source?.close();
    } catch {
      // Ignore
    }

    const es = new EventSource('/api/chat/alerts-stream');
    source = es;

    es.addEventListener('chat:activity-alert', (evt) => {
      if (disposed) return;
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as ChatActivityAlert;
        if (!parsed?.id || seenIds.has(parsed.id)) return;
        seenIds.add(parsed.id);
        if (seenIds.size > 100) {
          const oldest = seenIds.values().next().value;
          if (oldest) seenIds.delete(oldest);
        }
        onAlert(parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    });

    es.addEventListener('chat:mention-alert', (evt) => {
      if (disposed || !onMentionAlert) return;
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as ChatMentionAlert;
        if (!parsed?.id || seenMentionIds.has(parsed.id)) return;
        seenMentionIds.add(parsed.id);
        if (seenMentionIds.size > 120) {
          const oldest = seenMentionIds.values().next().value;
          if (oldest) seenMentionIds.delete(oldest);
        }
        onMentionAlert(parsed);
      } catch {
        // Ignore malformed SSE payload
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
      reconnectTimer = window.setTimeout(connect, 5000);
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

