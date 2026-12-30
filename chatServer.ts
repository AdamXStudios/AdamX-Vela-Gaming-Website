import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import WebSocket, { WebSocketServer } from 'ws';
import type { StaffVerificationBridge } from './staffServer.ts';
import {
  extractAuthTokenFromRequest,
  verifyFirebaseIdToken,
} from './firebaseAuthServer.ts';
import {
  evaluateMessageWithAiAutoMod,
  isAiAutoModAvailable,
  type AiAutoModSensitivity,
} from './aiAutoModServer.ts';

export type ChatChannelId = 'general' | 'support' | 'staff-only';
export type ChatRole = 'Owner' | 'Admin' | 'Mod' | 'User';
export type SlowModeSeconds = 0 | 5 | 15 | 30;
export type AutoModAction = 'censor' | 'block';
export type MuteDurationKey = '1m' | '10m' | '1h' | 'permanent';

export interface ChatConfig {
  locked: boolean;
  slowModeSeconds: SlowModeSeconds;
  bannedWords: string[];
  autoModAction: AutoModAction;
  aiAutoModEnabled: boolean;
  aiAutoModSensitivity: AiAutoModSensitivity;
  aiAutoModAutoMute: boolean;
  aiAutoModCustomRules: string;
  updatedBy: string;
  updatedAt: number;
}

export interface AiAutoModStats {
  available: boolean;
  checked: number;
  allowed: number;
  censored: number;
  warned: number;
  blocked: number;
  muted: number;
  lastActionAt: number;
  lastSummary: string;
}

export interface ChatMessageReply {
  messageId: string;
  userKey: string;
  username: string;
  role: ChatRole;
  text: string;
}

export interface ChatMessage {
  id: string;
  channelId: ChatChannelId;
  userKey: string;
  email: string;
  username: string;
  role: ChatRole;
  text: string;
  pinned: boolean;
  isAdminHighlight: boolean;
  isSystemAlert: boolean;
  censored: boolean;
  warned: boolean;
  replyTo?: ChatMessageReply;
  createdAt: number;
  updatedAt: number;
}

export interface ChatSanction {
  userKey: string;
  email: string;
  username: string;
  type: 'mute' | 'ban';
  durationLabel: string;
  expiresAt: number;
  reason: string;
  issuedBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatModLog {
  id: string;
  action: string;
  target: string;
  detail: string;
  actor: string;
  actorUid: string;
  severity: 'info' | 'warning' | 'danger';
  createdAt: number;
}

export interface LiveChatPresenceUser {
  userKey: string;
  email: string;
  username: string;
  role: ChatRole;
  channelId: ChatChannelId;
  typing: boolean;
  connectedAt: number;
}

interface ChatServerDeps {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  containsRestrictedLinkWord: (raw: string) => boolean;
  staffBridge?: StaffVerificationBridge;
  getCachedFsDoc?: (
    docPath: string
  ) => { exists: boolean; id: string; data: Record<string, unknown> | null; error?: string } | null;
}

interface ConnectedChatClient {
  id: string;
  ws: WebSocket;
  email: string;
  userKey: string;
  username: string;
  role: ChatRole;
  channelId: ChatChannelId;
  isModerator: boolean;
  modUid: string;
  idToken: string;
  typing: boolean;
  typingTimer: ReturnType<typeof setTimeout> | null;
  connectedAt: number;
  alive: boolean;
}

const DEFAULT_CHAT_CONFIG: ChatConfig = {
  locked: false,
  slowModeSeconds: 0,
  bannedWords: [],
  autoModAction: 'censor',
  aiAutoModEnabled: true,
  aiAutoModSensitivity: 'balanced',
  aiAutoModAutoMute: true,
  aiAutoModCustomRules: '',
  updatedBy: '',
  updatedAt: 0,
};

const MUTE_DURATIONS: Array<{ key: MuteDurationKey; label: string; ms: number }> = [
  { key: '1m', label: '1m', ms: 60 * 1000 },
  { key: '10m', label: '10m', ms: 10 * 60 * 1000 },
  { key: '1h', label: '1h', ms: 60 * 60 * 1000 },
  { key: 'permanent', label: 'Permanent', ms: 0 },
];

const BOOTSTRAPPED_ADMIN_EMAIL = 'adamfavipad@gmail.com';
const RAINBOW_OWNER_EMAILS = new Set<string>([
  'adamfavipad@gmail.com',
  '516749@bsd48.org',
]);
const RAINBOW_OWNER_KEYS = new Set<string>([
  'adamfavipad_gmail_com',
  '516749_bsd48_org',
]);
const MAX_MESSAGES_PER_CHANNEL = 200;
const MAX_MOD_LOGS = 120;
const CHAT_IDLE_NOTIFY_MS = 5 * 60 * 1000; // 5 minutes of inactivity before notifying everyone
const MAX_ALERT_SUBSCRIBERS = 300;

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function emailToKey(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9]/g, '_');
}

function isRainbowOwnerIdentity(email?: string | null, userKey?: string | null): boolean {
  const normEmail = normalizeEmail(email || '');
  if (normEmail && RAINBOW_OWNER_EMAILS.has(normEmail)) return true;
  const normKey = String(userKey || '').trim().toLowerCase();
  if (normKey && RAINBOW_OWNER_KEYS.has(normKey)) return true;
  return false;
}

function isValidChannel(val: unknown): val is ChatChannelId {
  return val === 'general' || val === 'support' || val === 'staff-only';
}

function isValidDocId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildAutoModPattern(word: string): RegExp {
  const prefix = /^[a-z0-9_]/i.test(word) ? '\\b' : '';
  const suffix = /[a-z0-9_]$/i.test(word) ? '\\b' : '';
  return new RegExp(`${prefix}${escapeRegex(word)}${suffix}`, 'gi');
}

function applyAutoModServer(
  rawText: string,
  bannedWords: string[],
  action: AutoModAction
): { blocked: boolean; censored: boolean; text: string; matchedWords: string[] } {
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

function isSanctionActiveNow(sanction: ChatSanction | undefined | null, nowMs = Date.now()): boolean {
  if (!sanction) return false;
  if (sanction.type === 'ban') return true;
  if (sanction.expiresAt === 0) return true;
  return sanction.expiresAt > nowMs;
}

function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const obj = val as Record<string, unknown>;
  if ('stringValue' in obj) return String(obj.stringValue ?? '');
  if ('booleanValue' in obj) return Boolean(obj.booleanValue);
  if ('integerValue' in obj) return Number(obj.integerValue);
  if ('doubleValue' in obj) return Number(obj.doubleValue);
  if ('timestampValue' in obj) {
    const ms = Date.parse(String(obj.timestampValue || ''));
    return Number.isFinite(ms) ? ms : 0;
  }
  if ('nullValue' in obj) return null;
  if ('arrayValue' in obj) {
    const arr = (obj.arrayValue as { values?: unknown[] } | undefined)?.values;
    return Array.isArray(arr) ? arr.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in obj) {
    const fields = (obj.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields;
    const out: Record<string, unknown> = {};
    if (fields && typeof fields === 'object') {
      for (const [k, v] of Object.entries(fields)) {
        out[k] = decodeFirestoreValue(v);
      }
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDoc(docObj: { name?: string; fields?: Record<string, unknown> }): {
  id: string;
  data: Record<string, unknown>;
} {
  const id = String(docObj.name || '').split('/').pop() || '';
  const data: Record<string, unknown> = {};
  if (docObj.fields && typeof docObj.fields === 'object') {
    for (const [k, v] of Object.entries(docObj.fields)) {
      data[k] = decodeFirestoreValue(v);
    }
  }
  return { id, data };
}

function parseChatConfig(data?: Record<string, unknown> | null): ChatConfig {
  if (!data) return { ...DEFAULT_CHAT_CONFIG };
  const rawSlow = Number(data.slowModeSeconds ?? 0);
  const slowModeSeconds: SlowModeSeconds =
    rawSlow === 5 || rawSlow === 15 || rawSlow === 30 ? rawSlow : 0;
  const autoModAction: AutoModAction = data.autoModAction === 'block' ? 'block' : 'censor';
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
        .map((w) => String(w || '').trim().toLowerCase())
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
    updatedAt: Number(data.updatedAt || 0),
  };
}

function parseChatReplyTo(raw: unknown): ChatMessageReply | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const messageId = String(r.messageId || '').trim();
  const userKey = String(r.userKey || '').trim();
  const username = String(r.username || '').trim().slice(0, 120);
  const text = String(r.text || '').trim().slice(0, 240);
  if (!isValidDocId(messageId) || !isValidDocId(userKey) || !username || !text) {
    return undefined;
  }
  const rawRole = String(r.role || 'User');
  const role: ChatRole = isRainbowOwnerIdentity('', userKey)
    ? 'Owner'
    : rawRole === 'Owner' || rawRole === 'Admin' || rawRole === 'Mod'
    ? rawRole
    : 'User';
  return { messageId, userKey, username, role, text };
}

function parseChatMessage(id: string, data: Record<string, unknown>): ChatMessage {
  const ch = isValidChannel(data.channelId) ? data.channelId : 'general';
  const userKey = String(data.userKey || '');
  const email = String(data.email || '');
  const rawRole = String(data.role || 'User');
  const role: ChatRole = isRainbowOwnerIdentity(email, userKey)
    ? 'Owner'
    : rawRole === 'Owner' || rawRole === 'Admin' || rawRole === 'Mod'
    ? rawRole
    : 'User';
  const replyTo = parseChatReplyTo(data.replyTo);
  return {
    id,
    channelId: ch,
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
    createdAt: Number(data.createdAt || 0) || Date.now(),
    updatedAt: Number(data.updatedAt || 0) || Date.now(),
  };
}

function parseChatSanction(id: string, data: Record<string, unknown>): ChatSanction {
  return {
    userKey: String(data.userKey || id),
    email: String(data.email || ''),
    username: String(data.username || 'User'),
    type: data.type === 'ban' ? 'ban' : 'mute',
    durationLabel: String(data.durationLabel || 'Permanent'),
    expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : Number(data.expiresAt || 0),
    reason: String(data.reason || ''),
    issuedBy: String(data.issuedBy || ''),
    createdAt: Number(data.createdAt || 0),
    updatedAt: Number(data.updatedAt || 0),
  };
}

function parseChatModLog(id: string, data: Record<string, unknown>): ChatModLog {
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
    createdAt: Number(data.createdAt || 0) || Date.now(),
  };
}

function parseJsonBody<T>(req: Request): T | null {
  try {
    if (Buffer.isBuffer(req.body)) {
      return JSON.parse(req.body.toString('utf-8')) as T;
    }
    if (typeof req.body === 'string') {
      return JSON.parse(req.body) as T;
    }
    if (req.body && typeof req.body === 'object') {
      return req.body as T;
    }
    return null;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string {
  return extractAuthTokenFromRequest(req);
}

export function attachLiveChatServer(
  app: Express,
  deps: ChatServerDeps
): { handleUpgrade: (req: IncomingMessage, socket: Duplex, head: Buffer) => boolean } {
  const restBase = deps.projectId
    ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(deps.projectId)}/databases/${encodeURIComponent(deps.databaseId)}/documents`
    : '';
  const docNamePrefix = deps.projectId
    ? `projects/${deps.projectId}/databases/${deps.databaseId}/documents`
    : '';
  const commitUrl = restBase ? `${restBase}:commit` : '';
  const runQueryUrl = restBase ? `${restBase}:runQuery` : '';

  // Authoritative live in-memory mirror hydrated from Firestore
  let chatConfig: ChatConfig = { ...DEFAULT_CHAT_CONFIG };
  const channelMessages: Record<ChatChannelId, ChatMessage[]> = {
    general: [],
    support: [],
    'staff-only': [],
  };
  const sanctions = new Map<string, ChatSanction>();
  let modLogs: ChatModLog[] = [];

  // Server-authoritative slow mode tracker (cannot be bypassed by refresh/multi-tab)
  const lastSentAtByUser = new Map<string, number>();

  // Server-authoritative 5-minute idle chat alert state + global SSE subscribers
  let lastPublicChatActivityAt = 0;
  interface ChatActivityAlertPayload {
    id: string;
    channelId: 'general' | 'support';
    senderEmail: string;
    username: string;
    role: ChatRole;
    preview: string;
    createdAt: number;
  }
  interface ChatMentionAlertPayload {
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
  const alertSubscribers = new Map<
    string,
    { res: Response; heartbeat: ReturnType<typeof setInterval> }
  >();

  // Hydration tracking
  let publicHydratedAt = 0;
  let staffHydratedAt = 0;
  let publicHydrationPromise: Promise<void> | null = null;
  let staffHydrationPromise: Promise<void> | null = null;

  // Connected real-time WebSocket clients + active HTTP-fallback presence
  const clients = new Set<ConnectedChatClient>();
  interface HttpChatPresenceEntry {
    userKey: string;
    email: string;
    username: string;
    role: ChatRole;
    channelId: ChatChannelId;
    connectedAt: number;
    lastSeenAt: number;
  }
  const httpPresence = new Map<string, HttpChatPresenceEntry>();
  const HTTP_PRESENCE_TTL_MS = 12_000;
  let lastPresenceBroadcastSig = '';
  const chatWss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  // --- Firestore REST Helpers ---

  async function fsGetDoc(
    docPath: string,
    idToken?: string
  ): Promise<{ ok: boolean; exists: boolean; id: string; data: Record<string, unknown> | null; status: number }> {
    const id = docPath.split('/').pop() || '';
    if (!restBase) return { ok: false, exists: false, id, data: null, status: 503 };
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (deps.apiKey) headers['X-Goog-Api-Key'] = deps.apiKey;
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    try {
      const resp = await fetch(`${restBase}/${docPath}`, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (resp.status === 404) return { ok: true, exists: false, id, data: null, status: 404 };
      if (!resp.ok) return { ok: false, exists: false, id, data: null, status: resp.status };
      const json = (await resp.json()) as { name?: string; fields?: Record<string, unknown> };
      const decoded = decodeFirestoreDoc(json);
      return { ok: true, exists: true, id: decoded.id || id, data: decoded.data, status: 200 };
    } catch {
      return { ok: false, exists: false, id, data: null, status: 0 };
    }
  }

  async function fsListCollection(
    collectionPath: string,
    pageSize: number,
    idToken?: string
  ): Promise<{ ok: boolean; docs: Array<{ id: string; data: Record<string, unknown> }>; status: number }> {
    if (!restBase) return { ok: false, docs: [], status: 503 };
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (deps.apiKey) headers['X-Goog-Api-Key'] = deps.apiKey;
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    try {
      const resp = await fetch(`${restBase}/${collectionPath}?pageSize=${pageSize}`, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) return { ok: false, docs: [], status: resp.status };
      const json = (await resp.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, unknown> }>;
      };
      const docs = Array.isArray(json.documents) ? json.documents.map(decodeFirestoreDoc) : [];
      return { ok: true, docs, status: 200 };
    } catch {
      return { ok: false, docs: [], status: 0 };
    }
  }

  async function fsRunChannelQuery(
    channelId: ChatChannelId,
    idToken?: string
  ): Promise<{ ok: boolean; messages: ChatMessage[]; status: number }> {
    if (!runQueryUrl) return { ok: false, messages: [], status: 503 };
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (deps.apiKey) headers['X-Goog-Api-Key'] = deps.apiKey;
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    try {
      const resp = await fetch(runQueryUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'chatMessages' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'channelId' },
                op: 'EQUAL',
                value: { stringValue: channelId },
              },
            },
            limit: MAX_MESSAGES_PER_CHANNEL,
          },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) return { ok: false, messages: [], status: resp.status };
      const rows = (await resp.json()) as Array<{
        document?: { name?: string; fields?: Record<string, unknown> };
      }>;
      const msgs: ChatMessage[] = [];
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row.document) {
            const { id, data } = decodeFirestoreDoc(row.document);
            if (id) msgs.push(parseChatMessage(id, data));
          }
        }
      }
      msgs.sort((a, b) => a.createdAt - b.createdAt);
      return { ok: true, messages: msgs.slice(-MAX_MESSAGES_PER_CHANNEL), status: 200 };
    } catch {
      return { ok: false, messages: [], status: 0 };
    }
  }

  async function fsCommit(
    writes: unknown[],
    idToken?: string
  ): Promise<{ ok: boolean; status: number; errorText?: string }> {
    if (!commitUrl) return { ok: false, status: 503, errorText: 'Firebase not configured' };
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (deps.apiKey) headers['X-Goog-Api-Key'] = deps.apiKey;
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    try {
      const resp = await fetch(commitUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ writes }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        return { ok: false, status: resp.status, errorText: text.slice(0, 300) };
      }
      return { ok: true, status: 200 };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        errorText: err instanceof Error ? err.message : 'Network error',
      };
    }
  }

  /**
   * Cryptographically verifies that `idToken` is a valid Firebase Auth token (RS256 Google
   * x509 cert / Identity Toolkit) or an active Owner-delegated staff token, and confirms
   * Owner / Admin / Moderator role.
   */
  async function verifyModeratorToken(idToken: string): Promise<{
    verified: boolean;
    uid: string;
    email: string;
    role: 'Admin' | 'Mod';
    fsToken: string;
    delegated?: boolean;
    verifiedBy?: string;
  } | null> {
    if (!idToken || idToken.length < 24) return null;

    // Support owner-delegated staff tokens (issued when the owner verifies for a promoted Admin/Mod)
    if (idToken.startsWith('dlg.') && deps.staffBridge) {
      const delegated = deps.staffBridge.verifyDelegatedToken(idToken);
      if (!delegated) {
        console.warn('[chatServer] Delegated staff token rejected or revoked');
        return null;
      }
      return {
        verified: true,
        uid: delegated.relayActorUid || delegated.uid,
        email: delegated.email,
        role: delegated.role,
        fsToken: delegated.relayToken,
        delegated: true,
        verifiedBy: delegated.verifiedBy,
      };
    }

    if (idToken.length < 40) return null;
    const verified = await verifyFirebaseIdToken(idToken, {
      projectId: deps.projectId,
      apiKey: deps.apiKey,
    });
    if (!verified || !verified.emailVerified) {
      console.warn('[chatServer] verifyModeratorToken rejected Firebase token');
      return null;
    }

    // Primary Owner is immediately verified as Admin once Google Firebase token is cryptographically valid
    if (verified.email === BOOTSTRAPPED_ADMIN_EMAIL) {
      return {
        verified: true,
        uid: verified.uid,
        email: verified.email,
        role: 'Admin',
        fsToken: idToken,
      };
    }

    // For non-owner staff, strictly confirm Admin or Moderator role from Firestore
    const key = emailToKey(verified.email);
    let role: 'Admin' | 'Mod' | null = null;
    const adminDoc = await fsGetDoc(`admins/${key}`, idToken);
    if (adminDoc.exists && adminDoc.data?.role === 'admin') {
      role = 'Admin';
    } else if (adminDoc.exists && adminDoc.data?.role === 'moderator') {
      role = 'Mod';
    } else if (!adminDoc.ok) {
      const userDoc = await fsGetDoc(`users/${key}`);
      if (userDoc.exists && userDoc.data?.role === 'admin') {
        role = 'Admin';
      } else if (userDoc.exists && userDoc.data?.role === 'moderator') {
        role = 'Mod';
      }
    }

    if (!role) {
      console.warn('[chatServer] verifyModeratorToken user lacks admin/mod role:', verified.email);
      return null;
    }

    return {
      verified: true,
      uid: verified.uid,
      email: verified.email,
      role,
      fsToken: idToken,
    };
  }

  async function checkUserAllowedInChat(userKey: string): Promise<boolean> {
    if (!userKey) return false;
    // Primary Owner must verify via Google token (never allowed unverified via email claim)
    if (userKey === emailToKey(BOOTSTRAPPED_ADMIN_EMAIL)) return false;

    // Check shared server-side Firestore cache first to avoid 2 Firestore reads on every chat message/connect
    const cachedWl = deps.getCachedFsDoc?.(`whitelist/${userKey}`) ?? null;
    const cachedSettings = deps.getCachedFsDoc?.('siteConfig/settings') ?? null;

    const [wl, settings] = await Promise.all([
      cachedWl ? Promise.resolve(null) : fsGetDoc(`whitelist/${userKey}`),
      cachedSettings ? Promise.resolve(null) : fsGetDoc('siteConfig/settings'),
    ]);

    const rawWl: (Record<string, unknown> & { id: string }) | null =
      cachedWl?.exists && cachedWl.data
        ? { id: cachedWl.id, ...cachedWl.data }
        : wl && wl.ok && wl.exists && wl.data
          ? { id: wl.id, ...wl.data }
          : null;
    const rawSettings: Record<string, unknown> | null =
      cachedSettings?.exists && cachedSettings.data
        ? cachedSettings.data
        : settings && settings.ok && settings.exists && settings.data
          ? settings.data
          : null;

    const overlaid = deps.staffBridge
      ? deps.staffBridge.applyOverlayToAccessCheck({
          email: '',
          emailKey: userKey,
          whitelist: rawWl,
          user: null,
          copyStrike: null,
          siteSettings: rawSettings,
          announcement: null,
          domainFilters: null,
          spotlight: null,
        })
      : {
          email: '',
          emailKey: userKey,
          whitelist: rawWl,
          user: null,
          copyStrike: null,
          siteSettings: rawSettings,
          announcement: null,
          domainFilters: null,
          spotlight: null,
        };

    if (overlaid.whitelist && overlaid.whitelist.active === true) return true;
    if (overlaid.siteSettings && overlaid.siteSettings.requireWhitelist === false) return true;
    return false;
  }

  const sanctionFetchedAt = new Map<string, number>();
  const SANCTION_CACHE_TTL_MS = 10 * 60_000;

  // Autonomous AI AutoMod state: per-user rolling strike & spam window + live counters
  interface AiUserModState {
    strikes: number;
    lastStrikeAt: number;
    recent: Array<{ text: string; at: number }>;
  }
  const aiUserHistory = new Map<string, AiUserModState>();
  const AI_STRIKE_DECAY_MS = 30 * 60_000;
  const AI_RECENT_WINDOW_MS = 90_000;

  const aiAutoModStats: AiAutoModStats = {
    available: isAiAutoModAvailable(),
    checked: 0,
    allowed: 0,
    censored: 0,
    warned: 0,
    blocked: 0,
    muted: 0,
    lastActionAt: 0,
    lastSummary: '',
  };

  function getAiUserState(userKey: string, now: number): AiUserModState {
    let st = aiUserHistory.get(userKey);
    if (!st) {
      st = { strikes: 0, lastStrikeAt: 0, recent: [] };
      aiUserHistory.set(userKey, st);
    }
    if (st.strikes > 0 && now - st.lastStrikeAt > AI_STRIKE_DECAY_MS) {
      st.strikes = 0;
    }
    st.recent = st.recent.filter((r) => now - r.at <= AI_RECENT_WINDOW_MS).slice(-8);
    return st;
  }

  function getBestOnlineModeratorFsToken(): string {
    for (const c of clients) {
      if (c.isModerator && c.idToken) return c.idToken;
    }
    return '';
  }

  function broadcastAiAutoModStats(): void {
    aiAutoModStats.available = isAiAutoModAvailable();
    broadcastAll(
      { type: 'chat:automod:stats', aiAutoModStats: { ...aiAutoModStats } },
      (c) => c.isModerator
    );
  }

  async function refreshUserSanctionFromFirestore(
    userKey: string,
    force = false
  ): Promise<ChatSanction | null> {
    if (!userKey) return null;
    const cachedExisting = sanctions.get(userKey);
    if (
      cachedExisting &&
      cachedExisting.issuedBy === 'AI AutoMod' &&
      isSanctionActiveNow(cachedExisting)
    ) {
      // Preserve active autonomous AI AutoMod mutes even if no staff token was online to persist to Firestore
      return cachedExisting;
    }
    const lastFetched = sanctionFetchedAt.get(userKey) || 0;
    if (!force && lastFetched > 0 && Date.now() - lastFetched < SANCTION_CACHE_TTL_MS) {
      const cached = sanctions.get(userKey);
      return isSanctionActiveNow(cached) ? cached! : null;
    }
    const docSnap = await fsGetDoc(`chatSanctions/${userKey}`);
    if (docSnap.ok) {
      sanctionFetchedAt.set(userKey, Date.now());
      if (docSnap.exists && docSnap.data) {
        const parsed = parseChatSanction(docSnap.id, docSnap.data);
        sanctions.set(parsed.userKey, parsed);
        return isSanctionActiveNow(parsed) ? parsed : null;
      } else {
        sanctions.delete(userKey);
        return null;
      }
    }
    const cached = sanctions.get(userKey);
    return isSanctionActiveNow(cached) ? cached! : null;
  }

  async function hydratePublicState(force = false): Promise<void> {
    if (!force && publicHydratedAt > 0 && Date.now() - publicHydratedAt < 30 * 60_000) return;
    if (force && publicHydratedAt > 0 && Date.now() - publicHydratedAt < 60_000) return;
    if (publicHydrationPromise) return publicHydrationPromise;
    publicHydrationPromise = (async () => {
      const [cfgRes, genRes, supRes] = await Promise.all([
        fsGetDoc('chatConfig/global'),
        fsRunChannelQuery('general'),
        fsRunChannelQuery('support'),
      ]);
      if (cfgRes.ok) {
        chatConfig = cfgRes.exists ? parseChatConfig(cfgRes.data) : { ...DEFAULT_CHAT_CONFIG };
      }
      if (genRes.ok) {
        channelMessages.general = mergeMessageLists(channelMessages.general, genRes.messages, force);
      }
      if (supRes.ok) {
        channelMessages.support = mergeMessageLists(channelMessages.support, supRes.messages, force);
      }
      publicHydratedAt = Date.now();
    })().finally(() => {
      publicHydrationPromise = null;
    });
    return publicHydrationPromise;
  }

  async function hydrateStaffState(idToken: string, force = false): Promise<void> {
    if (!idToken) return;
    if (!force && staffHydratedAt > 0 && Date.now() - staffHydratedAt < 30 * 60_000) return;
    if (force && staffHydratedAt > 0 && Date.now() - staffHydratedAt < 60_000) return;
    if (staffHydrationPromise) return staffHydrationPromise;
    staffHydrationPromise = (async () => {
      const [staffMsgs, sanctionsRes, logsRes] = await Promise.all([
        fsRunChannelQuery('staff-only', idToken),
        fsListCollection('chatSanctions', 100, idToken),
        fsListCollection('chatModLogs', 100, idToken),
      ]);
      if (staffMsgs.ok) {
        channelMessages['staff-only'] = mergeMessageLists(
          channelMessages['staff-only'],
          staffMsgs.messages,
          force
        );
      }
      if (sanctionsRes.ok) {
        sanctions.clear();
        for (const d of sanctionsRes.docs) {
          const parsed = parseChatSanction(d.id, d.data);
          sanctions.set(parsed.userKey, parsed);
        }
      }
      if (logsRes.ok) {
        modLogs = logsRes.docs
          .map((d) => parseChatModLog(d.id, d.data))
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, MAX_MOD_LOGS);
      }
      staffHydratedAt = Date.now();
    })().finally(() => {
      staffHydrationPromise = null;
    });
    return staffHydrationPromise;
  }

  function mergeMessageLists(
    existing: ChatMessage[],
    fromDb: ChatMessage[],
    replace: boolean
  ): ChatMessage[] {
    if (replace) return fromDb.slice(-MAX_MESSAGES_PER_CHANNEL);
    const byId = new Map<string, ChatMessage>();
    for (const m of fromDb) byId.set(m.id, m);
    // Keep very recent locally-broadcast messages (<10s) in case Firestore query index lags slightly
    const cutoff = Date.now() - 10_000;
    for (const m of existing) {
      if (!byId.has(m.id) && m.createdAt >= cutoff) {
        byId.set(m.id, m);
      }
    }
    return Array.from(byId.values())
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(-MAX_MESSAGES_PER_CHANNEL);
  }

  // --- Live State Mutation & Broadcast Helpers ---

  function upsertChannelMessage(msg: ChatMessage): void {
    const list = channelMessages[msg.channelId];
    const idx = list.findIndex((m) => m.id === msg.id);
    if (idx >= 0) {
      list[idx] = msg;
    } else {
      list.push(msg);
      list.sort((a, b) => a.createdAt - b.createdAt);
      if (list.length > MAX_MESSAGES_PER_CHANNEL) {
        list.splice(0, list.length - MAX_MESSAGES_PER_CHANNEL);
      }
    }
  }

  function pushModLog(log: ChatModLog): void {
    if (modLogs.some((l) => l.id === log.id)) return;
    modLogs = [log, ...modLogs].slice(0, MAX_MOD_LOGS);
  }

  function sendJson(ws: WebSocket, payload: unknown): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore broken socket
    }
  }

  function broadcastAll(payload: unknown, filter?: (c: ConnectedChatClient) => boolean): void {
    const encoded = JSON.stringify(payload);
    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      if (filter && !filter(client)) continue;
      try {
        client.ws.send(encoded);
      } catch {
        // Ignore send errors
      }
    }
  }

  function pruneExpiredHttpPresence(nowMs = Date.now()): boolean {
    let removed = false;
    for (const [key, entry] of httpPresence.entries()) {
      if (nowMs - entry.lastSeenAt > HTTP_PRESENCE_TTL_MS) {
        httpPresence.delete(key);
        removed = true;
      }
    }
    return removed;
  }

  function touchHttpPresence(params: {
    userKey: string;
    email: string;
    username: string;
    role: ChatRole;
    channelId: ChatChannelId;
  }): boolean {
    if (!params.userKey || !params.email || !isValidDocId(params.userKey)) return false;
    // If user already has an active WebSocket connection, WS is authoritative
    for (const c of clients) {
      if (c.userKey === params.userKey && c.ws.readyState === WebSocket.OPEN) {
        httpPresence.delete(params.userKey);
        return false;
      }
    }
    const now = Date.now();
    const existing = httpPresence.get(params.userKey);
    const changed =
      !existing ||
      existing.channelId !== params.channelId ||
      existing.username !== params.username ||
      existing.role !== params.role;
    httpPresence.set(params.userKey, {
      userKey: params.userKey,
      email: params.email,
      username: params.username,
      role: params.role,
      channelId: params.channelId,
      connectedAt: existing?.connectedAt || now,
      lastSeenAt: now,
    });
    return changed;
  }

  function getPresenceSnapshot(forModerator: boolean): LiveChatPresenceUser[] {
    const now = Date.now();
    pruneExpiredHttpPresence(now);
    const byKey = new Map<string, LiveChatPresenceUser>();

    // 1. Active HTTP-fallback chat viewers (short TTL refreshed by active chat polling)
    for (const entry of httpPresence.values()) {
      if (!forModerator && entry.channelId === 'staff-only') continue;
      byKey.set(entry.userKey, {
        userKey: entry.userKey,
        email: entry.email,
        username: entry.username,
        role: entry.role,
        channelId: entry.channelId,
        typing: false,
        connectedAt: entry.connectedAt,
      });
    }

    // 2. Active WebSocket connections (authoritative over HTTP fallback)
    for (const c of clients) {
      if (!c.userKey || c.ws.readyState !== WebSocket.OPEN) continue;
      if (!forModerator && c.channelId === 'staff-only') continue;
      const existing = byKey.get(c.userKey);
      if (!existing || httpPresence.has(c.userKey)) {
        byKey.set(c.userKey, {
          userKey: c.userKey,
          email: c.email,
          username: c.username,
          role: c.role,
          channelId: c.channelId,
          typing: c.typing,
          connectedAt: c.connectedAt,
        });
      } else {
        if (c.typing) existing.typing = true;
        if (c.role === 'Owner') existing.role = 'Owner';
        else if (c.role === 'Admin' && existing.role !== 'Owner') existing.role = 'Admin';
        else if (c.role === 'Mod' && existing.role === 'User') existing.role = 'Mod';
        if (c.connectedAt >= existing.connectedAt) {
          existing.channelId = c.channelId;
          existing.username = c.username;
        }
      }
    }

    const roleOrder: Record<ChatRole, number> = { Owner: 0, Admin: 1, Mod: 2, User: 3 };
    return Array.from(byKey.values()).sort((a, b) => {
      if (roleOrder[a.role] !== roleOrder[b.role]) {
        return roleOrder[a.role] - roleOrder[b.role];
      }
      return a.username.localeCompare(b.username);
    });
  }

  function presenceSignature(users: LiveChatPresenceUser[]): string {
    return users
      .map((u) => `${u.userKey}:${u.username}:${u.role}:${u.channelId}:${u.typing ? 1 : 0}`)
      .join('|');
  }

  function broadcastPresence(force = true): void {
    const publicUsers = getPresenceSnapshot(false);
    const staffUsers = getPresenceSnapshot(true);
    const sig = presenceSignature(staffUsers);
    if (!force && sig === lastPresenceBroadcastSig) return;
    lastPresenceBroadcastSig = sig;
    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      sendJson(client.ws, {
        type: 'chat:presence',
        users: client.isModerator ? staffUsers : publicUsers,
      });
    }
  }

  function buildFirestoreMessageWrite(msg: ChatMessage) {
    const fields: Record<string, unknown> = {
      channelId: { stringValue: msg.channelId },
      userKey: { stringValue: msg.userKey },
      email: { stringValue: msg.email },
      username: { stringValue: msg.username },
      role: { stringValue: msg.role === 'Owner' ? 'Admin' : msg.role },
      text: { stringValue: msg.text },
      pinned: { booleanValue: msg.pinned },
      isAdminHighlight: { booleanValue: msg.isAdminHighlight },
      isSystemAlert: { booleanValue: msg.isSystemAlert },
      censored: { booleanValue: msg.censored },
      warned: { booleanValue: msg.warned },
    };
    if (msg.replyTo) {
      fields.replyTo = {
        mapValue: {
          fields: {
            messageId: { stringValue: msg.replyTo.messageId },
            userKey: { stringValue: msg.replyTo.userKey },
            username: { stringValue: msg.replyTo.username.slice(0, 120) },
            role: { stringValue: msg.replyTo.role },
            text: { stringValue: msg.replyTo.text.slice(0, 240) },
          },
        },
      };
    }
    return {
      update: {
        name: `${docNamePrefix}/chatMessages/${msg.id}`,
        fields,
      },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    };
  }

  function buildFirestoreModLogWrite(log: ChatModLog) {
    return {
      update: {
        name: `${docNamePrefix}/chatModLogs/${log.id}`,
        fields: {
          action: { stringValue: log.action },
          target: { stringValue: log.target },
          detail: { stringValue: log.detail },
          actor: { stringValue: log.actor },
          actorUid: { stringValue: log.actorUid },
          severity: { stringValue: log.severity },
        },
      },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    };
  }

  function broadcastChatActivityAlert(alert: ChatActivityAlertPayload): void {
    const frame = `event: chat:activity-alert\ndata: ${JSON.stringify(alert)}\n\n`;
    for (const sub of alertSubscribers.values()) {
      try {
        sub.res.write(frame);
      } catch {
        // Ignore closed socket writes
      }
    }
  }

  function normalizeMentionHandle(raw: string): string {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/^@+/, '')
      .replace(/\s+/g, '');
  }

  function resolveMessageMentions(params: {
    text: string;
    explicitMentions?: string[];
    senderUserKey: string;
    channelId: ChatChannelId;
  }): {
    targetUserKeys: string[];
    targetEmails: string[];
    mentionsEveryone: boolean;
  } {
    const directory = new Map<
      string,
      { userKey: string; email: string; username: string }
    >();

    const registerKnown = (uKey: string, uEmail: string, uName: string) => {
      const cleanEmail = normalizeEmail(uEmail);
      const cleanKey = String(uKey || (cleanEmail ? emailToKey(cleanEmail) : ''))
        .trim()
        .toLowerCase();
      if (!cleanKey) return;
      const existing = directory.get(cleanKey);
      directory.set(cleanKey, {
        userKey: cleanKey,
        email: cleanEmail || existing?.email || '',
        username: String(uName || '').trim() || existing?.username || cleanEmail.split('@')[0] || cleanKey,
      });
    };

    for (const ch of ['general', 'support', 'staff-only'] as const) {
      if (ch === 'staff-only' && params.channelId !== 'staff-only') continue;
      for (const m of channelMessages[ch]) {
        if (!m.isSystemAlert) {
          registerKnown(m.userKey, m.email, m.username);
        }
      }
    }
    for (const entry of httpPresence.values()) {
      registerKnown(entry.userKey, entry.email, entry.username);
    }
    for (const c of clients) {
      if (c.userKey) {
        registerKnown(c.userKey, c.email, c.username);
      }
    }

    const targetKeySet = new Set<string>();
    const targetEmailSet = new Set<string>();
    let mentionsEveryone = false;

    const addTarget = (uKey: string, uEmail?: string) => {
      const cleanKey = String(uKey || '').trim().toLowerCase();
      if (!cleanKey || cleanKey === params.senderUserKey) return;
      targetKeySet.add(cleanKey);
      const known = directory.get(cleanKey);
      const finalEmail = normalizeEmail(uEmail || known?.email || '');
      if (finalEmail) targetEmailSet.add(finalEmail);
    };

    // 1. Explicit mentions selected from the @ autocomplete menu / ping button
    if (Array.isArray(params.explicitMentions)) {
      for (const raw of params.explicitMentions.slice(0, 20)) {
        const clean = String(raw || '').trim().toLowerCase();
        if (!clean) continue;
        if (clean === 'everyone' || clean === '@everyone' || clean === 'all') {
          mentionsEveryone = true;
          continue;
        }
        if (clean.includes('@')) {
          const em = normalizeEmail(clean);
          addTarget(emailToKey(em), em);
        } else {
          addTarget(clean);
        }
      }
    }

    // 2. Parse @tokens from the message text
    const lowerText = params.text.toLowerCase();
    const tokenRegex = /(?:^|[\s([{"'])@([a-zA-Z0-9._@-]{1,64})/g;
    let match: RegExpExecArray | null;
    while ((match = tokenRegex.exec(params.text)) !== null) {
      const tokenRaw = match[1].replace(/[.,!?;:)\]}"']+$/, '');
      const tokenLower = tokenRaw.toLowerCase();
      const tokenCompact = normalizeMentionHandle(tokenRaw);
      if (!tokenCompact) continue;

      if (tokenLower === 'everyone' || tokenLower === 'here' || tokenLower === 'all') {
        mentionsEveryone = true;
        continue;
      }

      if (tokenLower.includes('@') && tokenLower.includes('.')) {
        const em = normalizeEmail(tokenLower);
        addTarget(emailToKey(em), em);
        continue;
      }

      for (const entry of directory.values()) {
        if (entry.userKey === params.senderUserKey) continue;
        const emailPrefix = entry.email ? entry.email.split('@')[0].toLowerCase() : '';
        const nameLower = entry.username.toLowerCase();
        const nameCompact = normalizeMentionHandle(entry.username);
        const firstWord = nameLower.split(/\s+/)[0] || '';
        if (
          tokenLower === entry.userKey ||
          tokenLower === entry.email ||
          (emailPrefix && tokenLower === emailPrefix) ||
          tokenLower === nameLower ||
          (nameCompact && tokenCompact === nameCompact) ||
          (firstWord.length >= 2 && tokenLower === firstWord)
        ) {
          addTarget(entry.userKey, entry.email);
        }
      }
    }

    // 3. Also match multi-word display names directly (e.g. "@Adam M")
    for (const entry of directory.values()) {
      if (entry.userKey === params.senderUserKey) continue;
      const nameLower = entry.username.trim().toLowerCase();
      if (nameLower.includes(' ') && nameLower.length >= 3) {
        const needle = `@${nameLower}`;
        const idx = lowerText.indexOf(needle);
        if (idx !== -1) {
          const charBefore = idx === 0 ? ' ' : lowerText[idx - 1];
          const charAfter = lowerText[idx + needle.length] || ' ';
          if (/[\s([{"']/.test(charBefore) && /[\s.,!?;:)\]}"']/.test(charAfter)) {
            addTarget(entry.userKey, entry.email);
          }
        }
      }
    }

    return {
      targetUserKeys: Array.from(targetKeySet).slice(0, 25),
      targetEmails: Array.from(targetEmailSet).slice(0, 25),
      mentionsEveryone,
    };
  }

  function broadcastChatMentionAlert(alert: ChatMentionAlertPayload): void {
    // WebSocket delivery (real-time for users in Public Chat across channels)
    broadcastAll(
      { type: 'chat:mention:alert', alert },
      (c) => (alert.channelId === 'staff-only' ? c.isModerator : true)
    );

    // SSE delivery (real-time for users anywhere in the workspace: Games, Browser, Proxys, etc.)
    // Never leak private #staff-only message text over the public SSE stream
    const ssePayload: ChatMentionAlertPayload =
      alert.channelId === 'staff-only'
        ? {
            ...alert,
            preview: `Pinged you in #staff-only`,
          }
        : alert;
    const frame = `event: chat:mention-alert\ndata: ${JSON.stringify(ssePayload)}\n\n`;
    for (const sub of alertSubscribers.values()) {
      try {
        sub.res.write(frame);
      } catch {
        // Ignore closed socket writes
      }
    }
  }

  function seedIdleTimestampFromHydratedMessages(): void {
    if (lastPublicChatActivityAt > 0) return;
    let latest = 0;
    for (const ch of ['general', 'support'] as const) {
      const list = channelMessages[ch];
      if (list.length > 0) {
        const lastTs = list[list.length - 1].createdAt || 0;
        if (lastTs > latest) latest = lastTs;
      }
    }
    if (latest > 0) {
      lastPublicChatActivityAt = latest;
    }
  }

  function broadcastMessageCreated(msg: ChatMessage): void {
    upsertChannelMessage(msg);
    broadcastAll(
      { type: 'chat:message:created', message: msg },
      (c) => (msg.channelId === 'staff-only' ? c.isModerator : true)
    );
  }

  function broadcastModLogCreated(log: ChatModLog): void {
    pushModLog(log);
    broadcastAll({ type: 'chat:modlog:created', log }, (c) => c.isModerator);
  }

  async function sendClientInit(client: ConnectedChatClient): Promise<void> {
    await hydratePublicState();
    const ownSanction = client.userKey
      ? await refreshUserSanctionFromFirestore(client.userKey)
      : null;
    const activeChannel: ChatChannelId =
      client.channelId === 'staff-only' && !client.isModerator ? 'general' : client.channelId;
    client.channelId = activeChannel;

    const activeSanctionsList = Array.from(sanctions.values()).sort(
      (a, b) => b.updatedAt - a.updatedAt
    );

    sendJson(client.ws, {
      type: 'chat:init',
      channelId: activeChannel,
      config: chatConfig,
      messages: channelMessages[activeChannel],
      ownSanction,
      presence: getPresenceSnapshot(client.isModerator),
      ...(client.isModerator
        ? {
            allSanctions: activeSanctionsList,
            modLogs,
            aiAutoModStats: { ...aiAutoModStats, available: isAiAutoModAvailable() },
          }
        : {}),
      serverNow: Date.now(),
    });
  }

  // --- WebSocket Connection Lifecycle ---

  const heartbeatInterval = setInterval(() => {
    let removedAny = false;
    for (const client of clients) {
      if (!client.alive) {
        if (client.typingTimer) clearTimeout(client.typingTimer);
        clients.delete(client);
        removedAny = true;
        try {
          client.ws.terminate();
        } catch {
          // Ignore
        }
        continue;
      }
      client.alive = false;
      try {
        client.ws.ping();
      } catch {
        // Ignore
      }
    }
    if (removedAny) {
      broadcastPresence(true);
    }
  }, 25_000);
  heartbeatInterval.unref?.();

  // Sweep expired HTTP-fallback chat presence every 3s so departing users vanish live
  const httpPresenceSweepInterval = setInterval(() => {
    if (httpPresence.size === 0) return;
    if (pruneExpiredHttpPresence()) {
      broadcastPresence(false);
    }
  }, 3000);
  httpPresenceSweepInterval.unref?.();

  // Lightweight cross-instance Firestore delta sync while at least 1 WS client is connected
  function messagesSignature(list: ChatMessage[]): string {
    return list
      .map((m) => `${m.id}:${m.pinned ? 1 : 0}:${m.warned ? 1 : 0}:${m.updatedAt}`)
      .join('|');
  }

  function configSignature(cfg: ChatConfig): string {
    return `${cfg.locked ? 1 : 0}|${cfg.slowModeSeconds}|${cfg.autoModAction}|${cfg.aiAutoModEnabled ? 1 : 0}|${cfg.aiAutoModSensitivity}|${cfg.aiAutoModAutoMute ? 1 : 0}|${cfg.aiAutoModCustomRules}|${cfg.bannedWords.join(',')}|${cfg.updatedAt}`;
  }

  let crossInstanceSyncBusy = false;
  const crossInstanceSyncInterval = setInterval(() => {
    if (clients.size === 0 || crossInstanceSyncBusy) return;
    crossInstanceSyncBusy = true;
    void (async () => {
      try {
        const activeChannels = new Set<ChatChannelId>();
        const connectedUserKeys = new Set<string>();
        let modToken = '';

        for (const c of clients) {
          if (c.ws.readyState !== WebSocket.OPEN) continue;
          activeChannels.add(c.channelId);
          if (c.userKey && !c.isModerator) connectedUserKeys.add(c.userKey);
          if (c.isModerator && c.idToken && !modToken) modToken = c.idToken;
        }
        if (activeChannels.size === 0) return;

        // 1. Sync global chatConfig
        const prevCfgSig = configSignature(chatConfig);
        const cfgRes = await fsGetDoc('chatConfig/global');
        if (cfgRes.ok) {
          const nextCfg = cfgRes.exists ? parseChatConfig(cfgRes.data) : { ...DEFAULT_CHAT_CONFIG };
          if (configSignature(nextCfg) !== prevCfgSig) {
            chatConfig = nextCfg;
            broadcastAll({ type: 'chat:config:updated', config: chatConfig });
          }
        }

        // 2. Sync only currently-viewed channels
        const channelList = Array.from(activeChannels);
        await Promise.all(
          channelList.map(async (ch) => {
            if (ch === 'staff-only' && !modToken) return;
            const prevSig = messagesSignature(channelMessages[ch]);
            const res = await fsRunChannelQuery(ch, ch === 'staff-only' ? modToken : undefined);
            if (!res.ok) return;
            const merged = mergeMessageLists(channelMessages[ch], res.messages, false);
            if (messagesSignature(merged) !== prevSig) {
              channelMessages[ch] = merged;
              broadcastAll(
                { type: 'chat:channel_messages', channelId: ch, messages: merged },
                (c) => c.channelId === ch && (ch === 'staff-only' ? c.isModerator : true)
              );
            }
          })
        );

        // 3. Sync sanctions for connected non-mod users (live cross-instance mute/ban/unmute)
        const keysToCheck = Array.from(connectedUserKeys).slice(0, 25);
        await Promise.all(
          keysToCheck.map(async (uKey) => {
            const prev = sanctions.get(uKey);
            const prevSig = prev
              ? `${prev.type}:${prev.expiresAt}:${prev.reason}:${prev.updatedAt}`
              : '';
            const next = await refreshUserSanctionFromFirestore(uKey);
            const nextSig = next
              ? `${next.type}:${next.expiresAt}:${next.reason}:${next.updatedAt}`
              : '';
            if (nextSig !== prevSig) {
              if (next) {
                broadcastAll(
                  { type: 'chat:sanction:updated', sanction: next },
                  (c) => c.isModerator || c.userKey === uKey
                );
              } else {
                broadcastAll(
                  { type: 'chat:sanction:removed', userKey: uKey },
                  (c) => c.isModerator || c.userKey === uKey
                );
              }
            }
          })
        );

        // 4. Sync staff sanctions & mod logs only if not yet hydrated
        if (modToken && staffHydratedAt === 0) {
          const prevSanctionsSig = Array.from(sanctions.values())
            .map((s) => `${s.userKey}:${s.type}:${s.expiresAt}:${s.updatedAt}`)
            .sort()
            .join('|');
          const prevLogsSig = modLogs.slice(0, 20).map((l) => l.id).join('|');
          const [sanctionsRes, logsRes] = await Promise.all([
            fsListCollection('chatSanctions', 100, modToken),
            fsListCollection('chatModLogs', 100, modToken),
          ]);
          let staffChanged = false;
          if (sanctionsRes.ok) {
            const nextMap = new Map<string, ChatSanction>();
            for (const d of sanctionsRes.docs) {
              const parsed = parseChatSanction(d.id, d.data);
              nextMap.set(parsed.userKey, parsed);
            }
            const nextSanctionsSig = Array.from(nextMap.values())
              .map((s) => `${s.userKey}:${s.type}:${s.expiresAt}:${s.updatedAt}`)
              .sort()
              .join('|');
            if (nextSanctionsSig !== prevSanctionsSig) {
              sanctions.clear();
              for (const [k, v] of nextMap.entries()) sanctions.set(k, v);
              staffChanged = true;
            }
          }
          if (logsRes.ok) {
            const nextLogs = logsRes.docs
              .map((d) => parseChatModLog(d.id, d.data))
              .sort((a, b) => b.createdAt - a.createdAt)
              .slice(0, MAX_MOD_LOGS);
            const nextLogsSig = nextLogs.slice(0, 20).map((l) => l.id).join('|');
            if (nextLogsSig !== prevLogsSig) {
              modLogs = nextLogs;
              staffChanged = true;
            }
          }
          staffHydratedAt = Date.now();
          if (staffChanged) {
            broadcastAll(
              {
                type: 'chat:mod_sync',
                allSanctions: Array.from(sanctions.values()).sort((a, b) => b.updatedAt - a.updatedAt),
                modLogs,
              },
              (c) => c.isModerator
            );
          }
        }
        publicHydratedAt = Date.now();
      } catch {
        // Ignore transient sync error
      } finally {
        crossInstanceSyncBusy = false;
      }
    })();
  }, 30 * 60_000);
  crossInstanceSyncInterval.unref?.();

  chatWss.on('connection', (ws) => {
    const client: ConnectedChatClient = {
      id: makeDocId('ws'),
      ws,
      email: '',
      userKey: '',
      username: '',
      role: 'User',
      channelId: 'general',
      isModerator: false,
      modUid: '',
      idToken: '',
      typing: false,
      typingTimer: null,
      connectedAt: Date.now(),
      alive: true,
    };
    clients.add(client);

    ws.on('pong', () => {
      client.alive = true;
    });

    ws.on('message', async (raw) => {
      client.alive = true;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf-8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');
      if (type === 'chat:ping') {
        sendJson(ws, { type: 'chat:pong', serverNow: Date.now() });
        return;
      }

      if (type === 'chat:join') {
        const email = normalizeEmail(String(msg.email || ''));
        const userKey = email ? emailToKey(email) : '';
        const username = (String(msg.username || '').trim() || email.split('@')[0] || 'User').slice(
          0,
          120
        );
        const requestedChannel: ChatChannelId = isValidChannel(msg.channelId)
          ? msg.channelId
          : 'general';
        const idToken = typeof msg.idToken === 'string' ? msg.idToken.trim() : '';

        client.email = email;
        client.userKey = userKey;
        client.username = username;

        if (idToken) {
          const verified = await verifyModeratorToken(idToken);
          if (verified && verified.email === email && !(email === BOOTSTRAPPED_ADMIN_EMAIL && verified.delegated)) {
            client.isModerator = true;
            client.modUid = verified.uid;
            client.idToken = verified.fsToken;
            client.role = isRainbowOwnerIdentity(email, userKey) ? 'Owner' : verified.role;
            if (verified.fsToken) {
              await hydrateStaffState(verified.fsToken);
            }
          } else {
            client.isModerator = false;
            client.modUid = '';
            client.idToken = '';
            client.role = isRainbowOwnerIdentity(email, userKey) && email !== BOOTSTRAPPED_ADMIN_EMAIL ? 'Owner' : 'User';
          }
        } else {
          client.isModerator = false;
          client.modUid = '';
          client.idToken = '';
          client.role = isRainbowOwnerIdentity(email, userKey) && email !== BOOTSTRAPPED_ADMIN_EMAIL ? 'Owner' : 'User';
        }

        if (email === BOOTSTRAPPED_ADMIN_EMAIL && !client.isModerator) {
          client.email = '';
          client.userKey = '';
          client.username = '';
          sendJson(ws, {
            type: 'chat:error',
            message: `Owner account (${BOOTSTRAPPED_ADMIN_EMAIL}) must verify with Google to join chat.`,
          });
          return;
        }

        client.channelId =
          requestedChannel === 'staff-only' && !client.isModerator
            ? 'general'
            : requestedChannel;

        if (userKey) {
          httpPresence.delete(userKey);
        }

        await sendClientInit(client);
        broadcastPresence(true);
        return;
      }

      if (type === 'chat:switch_channel') {
        const nextCh = isValidChannel(msg.channelId) ? msg.channelId : 'general';
        if (nextCh === 'staff-only' && !client.isModerator) {
          sendJson(ws, { type: 'chat:error', message: 'Staff verification required for #staff-only.' });
          return;
        }
        client.channelId = nextCh;
        client.typing = false;
        if (client.typingTimer) {
          clearTimeout(client.typingTimer);
          client.typingTimer = null;
        }
        await hydratePublicState();
        sendJson(ws, {
          type: 'chat:channel_messages',
          channelId: nextCh,
          messages: channelMessages[nextCh],
        });
        broadcastPresence();
        return;
      }

      if (type === 'chat:typing') {
        if (!client.userKey) return;
        const nextTyping = Boolean(msg.typing);
        if (client.typingTimer) {
          clearTimeout(client.typingTimer);
          client.typingTimer = null;
        }
        if (client.typing !== nextTyping) {
          client.typing = nextTyping;
          broadcastPresence();
        }
        if (nextTyping) {
          client.typingTimer = setTimeout(() => {
            client.typing = false;
            client.typingTimer = null;
            broadcastPresence();
          }, 4000);
        }
      }
    });

    ws.on('close', () => {
      if (client.typingTimer) clearTimeout(client.typingTimer);
      clients.delete(client);
      broadcastPresence();
    });

    ws.on('error', () => {
      if (client.typingTimer) clearTimeout(client.typingTimer);
      clients.delete(client);
      broadcastPresence(true);
    });
  });

  // --- REST API Routes (School-Firewall Proof + Full Firestore Persistence + Instant WS Broadcast) ---

  // 1. Fetch current live chat state (used for initial load & HTTP fallback if WS is blocked)
  app.get('/api/chat/state', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const rawChannel = typeof req.query.channel === 'string' ? req.query.channel : 'general';
    const rawEmail = typeof req.query.email === 'string' ? req.query.email : '';
    const rawUsername = typeof req.query.username === 'string' ? req.query.username : '';
    const force = req.query.refresh === '1';
    const email = normalizeEmail(rawEmail);
    const userKey = email ? emailToKey(email) : '';
    const username = (rawUsername.trim() || email.split('@')[0] || 'User').slice(0, 120);
    const idToken = extractBearerToken(req);

    let isMod = false;
    let modRole: ChatRole = 'User';
    let modFsToken = '';
    if (idToken) {
      const verified = await verifyModeratorToken(idToken);
      if (verified && (!email || verified.email === email)) {
        isMod = true;
        modRole = verified.role;
        modFsToken = verified.fsToken;
      }
    }

    const channelId: ChatChannelId =
      isValidChannel(rawChannel) && (rawChannel !== 'staff-only' || isMod)
        ? rawChannel
        : 'general';

    if (userKey && email && !(email === BOOTSTRAPPED_ADMIN_EMAIL && !isMod)) {
      const changed = touchHttpPresence({
        userKey,
        email,
        username,
        role: isRainbowOwnerIdentity(email, userKey)
          ? 'Owner'
          : isMod
          ? modRole
          : 'User',
        channelId,
      });
      if (changed) {
        broadcastPresence(false);
      }
    }

    await hydratePublicState(force);
    if (isMod && modFsToken) {
      await hydrateStaffState(modFsToken, force);
    }
    const ownSanction = userKey ? await refreshUserSanctionFromFirestore(userKey) : null;

    res.json({
      ok: true,
      channelId,
      config: chatConfig,
      messages: channelMessages[channelId],
      ownSanction,
      presence: getPresenceSnapshot(isMod),
      ...(isMod
        ? {
            allSanctions: Array.from(sanctions.values()).sort((a, b) => b.updatedAt - a.updatedAt),
            modLogs,
            aiAutoModStats: { ...aiAutoModStats, available: isAiAutoModAvailable() },
          }
        : {}),
      serverNow: Date.now(),
    });
  });

  // 1b. Immediate presence leave notification when user exits Public Chat or closes tab
  app.post('/api/chat/leave', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody<{ email?: string }>(req);
    const email = normalizeEmail(String(body?.email || ''));
    const userKey = email ? emailToKey(email) : '';
    if (userKey && httpPresence.delete(userKey)) {
      broadcastPresence(false);
    }
    res.json({ ok: true });
  });

  // 1c. Global read-only SSE stream for 5-minute idle chat wakeup notifications (public channels only)
  app.get('/api/chat/alerts-stream', (req: Request, res: Response) => {
    if (alertSubscribers.size >= MAX_ALERT_SUBSCRIBERS) {
      res.status(503).json({ ok: false, error: 'Alert stream capacity reached.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const subId = crypto.randomUUID();
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        // Closed
      }
    }, 25_000);

    alertSubscribers.set(subId, { res, heartbeat });
    try {
      res.write(`event: chat:ready\ndata: ${JSON.stringify({ ok: true, idleWindowMs: CHAT_IDLE_NOTIFY_MS })}\n\n`);
    } catch {
      // Closed
    }

    req.on('close', () => {
      clearInterval(heartbeat);
      alertSubscribers.delete(subId);
    });
  });

  // 2. Send a live chat message (server-validated, Firestore-persisted, WS-broadcasted)
  app.post('/api/chat/messages', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody<{
      channelId?: string;
      email?: string;
      username?: string;
      text?: string;
      sendMode?: 'normal' | 'admin' | 'system';
      mentions?: string[];
      replyToMessageId?: string;
    }>(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON body' });
      return;
    }

    const channelId: ChatChannelId = isValidChannel(body.channelId) ? body.channelId : 'general';
    const email = normalizeEmail(String(body.email || ''));
    const userKey = email ? emailToKey(email) : '';
    const rawText = String(body.text || '').trim().slice(0, 1000);
    if (!email || !userKey || !isValidDocId(userKey) || !rawText) {
      res.status(400).json({ ok: false, error: 'Missing email or message text.' });
      return;
    }

    // Built-in safety restriction (applies to all links/messages containing restricted terms)
    if (deps.containsRestrictedLinkWord(rawText)) {
      res.status(403).json({
        ok: false,
        error: 'Message blocked by adamx content safety rules.',
      });
      return;
    }

    // Ensure chatConfig has been hydrated at least once (live updates mutate chatConfig in-memory immediately)
    if (publicHydratedAt === 0) {
      const cfgSnap = await fsGetDoc('chatConfig/global');
      if (cfgSnap.ok) {
        chatConfig = cfgSnap.exists ? parseChatConfig(cfgSnap.data) : { ...DEFAULT_CHAT_CONFIG };
      }
    }

    const idToken = extractBearerToken(req);
    let modInfo: {
      verified: boolean;
      uid: string;
      email: string;
      role: 'Admin' | 'Mod';
      fsToken: string;
      delegated?: boolean;
      verifiedBy?: string;
    } | null = null;
    if (idToken) {
      const verified = await verifyModeratorToken(idToken);
      if (verified && verified.email === email) {
        modInfo = verified;
      } else {
        console.warn('[chatServer] Staff token verification failed for message sender:', email);
        if (body.sendMode && body.sendMode !== 'normal') {
          res.status(401).json({
            ok: false,
            error: 'Staff session expired — click Verify with Google or ask Owner to re-verify.',
          });
          return;
        }
      }
    }

    const isMod = Boolean(modInfo);
    if (email === BOOTSTRAPPED_ADMIN_EMAIL && (!modInfo || modInfo.delegated)) {
      res.status(403).json({
        ok: false,
        error: `Owner account (${BOOTSTRAPPED_ADMIN_EMAIL}) must verify with Google to post in chat.`,
      });
      return;
    }
    if (channelId === 'staff-only' && !isMod) {
      res.status(403).json({ ok: false, error: 'Only verified moderators can post in #staff-only.' });
      return;
    }

    let finalText = rawText;
    let censored = false;
    let aiWarned = false;
    let aiFollowUpAlertText = '';
    let aiAutoModActionTaken: 'none' | 'censor' | 'warn' = 'none';
    let aiAutoModReason = '';

    const senderIsOwner = isRainbowOwnerIdentity(email, userKey);

    // Enforce Active Sanction (Mute or Chat Ban) on EVERYONE except Owners (so Owners can mute/ban Admins in chat!)
    if (!senderIsOwner) {
      const activeSanctionForSender = await refreshUserSanctionFromFirestore(userKey);
      if (activeSanctionForSender) {
        res.status(403).json({
          ok: false,
          error:
            activeSanctionForSender.type === 'ban'
              ? `You are banned from public chat. (${activeSanctionForSender.reason})`
              : `You are muted in public chat. (${activeSanctionForSender.reason})`,
          sanction: activeSanctionForSender,
        });
        return;
      }
    }

    if (!isMod) {
      // Enforce whitelist
      const allowed = await checkUserAllowedInChat(userKey);
      if (!allowed) {
        res.status(403).json({ ok: false, error: 'Your email must be whitelisted to chat.' });
        return;
      }

      // Enforce Lock Chat
      if (chatConfig.locked) {
        res.status(403).json({ ok: false, error: 'Chat is currently locked by moderators.' });
        return;
      }

      // Enforce Active Sanction (Mute or Chat Ban)
      const activeSanction = await refreshUserSanctionFromFirestore(userKey);
      if (activeSanction) {
        res.status(403).json({
          ok: false,
          error:
            activeSanction.type === 'ban'
              ? `You are banned from public chat. (${activeSanction.reason})`
              : `You are muted in public chat. (${activeSanction.reason})`,
          sanction: activeSanction,
        });
        return;
      }

      // Server-authoritative Slow Mode
      if (chatConfig.slowModeSeconds > 0) {
        const prevSent = lastSentAtByUser.get(userKey) || 0;
        const elapsedSec = (Date.now() - prevSent) / 1000;
        if (elapsedSec < chatConfig.slowModeSeconds) {
          const waitSec = Math.ceil(chatConfig.slowModeSeconds - elapsedSec);
          res.status(429).json({
            ok: false,
            error: `Slow mode active — wait ${waitSec}s before sending.`,
            retryAfterSeconds: waitSec,
          });
          return;
        }
      }

      // Server-authoritative Manual Word Filter
      if (chatConfig.bannedWords.length > 0) {
        const check = applyAutoModServer(rawText, chatConfig.bannedWords, chatConfig.autoModAction);
        if (check.blocked) {
          res.status(403).json({
            ok: false,
            error: 'Message blocked by Auto-Mod (matched a restricted word).',
          });
          return;
        }
        finalText = check.text;
        censored = check.censored;
      }

      // Autonomous Server-Side Gemini AI AutoMod (moderates public channels #general & #support automatically)
      if (chatConfig.aiAutoModEnabled && (channelId === 'general' || channelId === 'support')) {
        if (!isAiAutoModAvailable()) {
          res.status(503).json({
            ok: false,
            error:
              'AI AutoMod is active, but GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY or turn off AI AutoMod in Mod Tools.',
          });
          return;
        }

        const evalNow = Date.now();
        const senderDisplayName = (String(body.username || '').trim() || email.split('@')[0]).slice(
          0,
          120
        );
        const userModState = getAiUserState(userKey, evalNow);
        const normalizedCandidate = finalText.toLowerCase().replace(/\s+/g, ' ').trim();
        const duplicateCountInWindow = userModState.recent.filter(
          (r) => r.text.toLowerCase().replace(/\s+/g, ' ').trim() === normalizedCandidate
        ).length;
        const messagesLast20s = userModState.recent.filter((r) => evalNow - r.at <= 20_000).length;

        const recentChannelMessages = channelMessages[channelId]
          .filter((m) => !m.isSystemAlert)
          .slice(-6)
          .map((m) => ({ username: m.username, text: m.text }));
        const recentUserMessages = userModState.recent.map((r) => ({
          text: r.text,
          agoSeconds: Math.max(0, Math.round((evalNow - r.at) / 1000)),
        }));

        let aiResult;
        try {
          aiResult = await evaluateMessageWithAiAutoMod({
            messageText: finalText,
            username: senderDisplayName,
            channelId,
            recentChannelMessages,
            recentUserMessages,
            duplicateCountInWindow,
            messagesLast20s,
            userStrikeCount: userModState.strikes,
            sensitivity: chatConfig.aiAutoModSensitivity,
            autoMuteEnabled: chatConfig.aiAutoModAutoMute,
            customRules: chatConfig.aiAutoModCustomRules,
            bannedWords: chatConfig.bannedWords,
          });
        } catch (aiErr) {
          console.error('[aiAutoMod] Evaluation failed:', aiErr);
          res.status(503).json({
            ok: false,
            error: 'AI AutoMod could not verify your message right now. Please try again in a moment.',
          });
          return;
        }

        aiAutoModStats.checked += 1;
        userModState.recent.push({ text: finalText.slice(0, 240), at: evalNow });
        if (userModState.recent.length > 8) {
          userModState.recent = userModState.recent.slice(-8);
        }

        const modFsToken = getBestOnlineModeratorFsToken();

        const issueAutonomousAiMute = (
          durationKey: '1m' | '10m' | '1h',
          reasonText: string,
          categoryLabel: string
        ) => {
          const durObj =
            MUTE_DURATIONS.find((d) => d.key === durationKey) || MUTE_DURATIONS[1];
          const nowMute = Date.now();
          const sanction: ChatSanction = {
            userKey,
            email,
            username: senderDisplayName,
            type: 'mute',
            durationLabel: durObj.label,
            expiresAt: nowMute + durObj.ms,
            reason: `AI AutoMod: ${reasonText}`.slice(0, 300),
            issuedBy: 'AI AutoMod',
            createdAt: nowMute,
            updatedAt: nowMute,
          };
          sanctions.set(userKey, sanction);
          sanctionFetchedAt.set(userKey, nowMute);

          const alertMsg: ChatMessage = {
            id: makeDocId('msg'),
            channelId,
            userKey: 'ai_automod',
            email: 'automod@adamx.local',
            username: 'AI AutoMod',
            role: 'Mod',
            text: `AI AutoMod muted ${senderDisplayName} for ${durObj.label} (${categoryLabel.replace(/_/g, ' ')}): ${reasonText}`.slice(
              0,
              950
            ),
            pinned: false,
            isAdminHighlight: false,
            isSystemAlert: true,
            censored: false,
            warned: false,
            createdAt: nowMute,
            updatedAt: nowMute,
          };

          const log: ChatModLog = {
            id: makeDocId('log'),
            action: `AI AutoMod muted (${durObj.label})`,
            target: `${senderDisplayName} (${email})`.slice(0, 160),
            detail: `[${categoryLabel}] ${reasonText} (Strike ${userModState.strikes})`.slice(
              0,
              400
            ),
            actor: 'AI AutoMod',
            actorUid: 'ai_automod',
            severity: 'danger',
            createdAt: nowMute,
          };

          aiAutoModStats.muted += 1;
          aiAutoModStats.lastActionAt = nowMute;
          aiAutoModStats.lastSummary = `Muted ${senderDisplayName} (${durObj.label}): ${reasonText}`.slice(
            0,
            160
          );

          broadcastAll(
            { type: 'chat:sanction:updated', sanction },
            (c) => c.isModerator || c.userKey === userKey
          );
          broadcastMessageCreated(alertMsg);
          broadcastModLogCreated(log);
          broadcastAiAutoModStats();

          if (modFsToken) {
            void fsCommit(
              [
                {
                  update: {
                    name: `${docNamePrefix}/chatSanctions/${userKey}`,
                    fields: {
                      userKey: { stringValue: sanction.userKey },
                      email: { stringValue: sanction.email },
                      username: { stringValue: sanction.username },
                      type: { stringValue: sanction.type },
                      durationLabel: { stringValue: sanction.durationLabel },
                      expiresAt: { integerValue: String(sanction.expiresAt) },
                      reason: { stringValue: sanction.reason },
                      issuedBy: { stringValue: sanction.issuedBy },
                    },
                  },
                  updateTransforms: [
                    { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                  ],
                },
                buildFirestoreMessageWrite(alertMsg),
                buildFirestoreModLogWrite(log),
              ],
              modFsToken
            );
          }

          return sanction;
        };

        if (aiResult.verdict === 'allow') {
          aiAutoModStats.allowed += 1;
        } else if (aiResult.verdict === 'censor') {
          userModState.strikes += 1;
          userModState.lastStrikeAt = evalNow;
          finalText = aiResult.censoredText;
          censored = true;
          aiAutoModActionTaken = 'censor';
          aiAutoModReason = aiResult.reason;
          aiAutoModStats.censored += 1;
          aiAutoModStats.lastActionAt = evalNow;
          aiAutoModStats.lastSummary = `Censored ${senderDisplayName}: ${aiResult.reason}`.slice(
            0,
            160
          );

          const log: ChatModLog = {
            id: makeDocId('log'),
            action: 'AI AutoMod censored message',
            target: `${senderDisplayName} (#${channelId})`.slice(0, 160),
            detail: `[${aiResult.category}] ${aiResult.reason}`.slice(0, 400),
            actor: 'AI AutoMod',
            actorUid: 'ai_automod',
            severity: 'warning',
            createdAt: evalNow,
          };
          broadcastModLogCreated(log);
          broadcastAiAutoModStats();
          if (modFsToken) {
            void fsCommit([buildFirestoreModLogWrite(log)], modFsToken);
          }
        } else if (aiResult.verdict === 'warn') {
          userModState.strikes += 1;
          userModState.lastStrikeAt = evalNow;

          if (chatConfig.aiAutoModAutoMute && userModState.strikes >= 3) {
            const durKey: '10m' | '1h' = userModState.strikes >= 4 ? '1h' : '10m';
            const sanction = issueAutonomousAiMute(
              durKey,
              `${aiResult.reason} (auto-muted after ${userModState.strikes} AI warnings)`,
              aiResult.category
            );
            res.status(403).json({
              ok: false,
              error: `AI AutoMod muted you for ${sanction.durationLabel}: ${aiResult.reason}`,
              sanction,
              aiAutoMod: {
                verdict: 'mute',
                category: aiResult.category,
                reason: aiResult.reason,
                strikes: userModState.strikes,
              },
            });
            return;
          }

          aiWarned = true;
          aiAutoModActionTaken = 'warn';
          aiAutoModReason = aiResult.reason;
          if (
            aiResult.censoredText &&
            aiResult.censoredText.trim().length > 0 &&
            aiResult.censoredText.trim() !== finalText.trim()
          ) {
            finalText = aiResult.censoredText;
            censored = true;
          }
          aiAutoModStats.warned += 1;
          aiAutoModStats.lastActionAt = evalNow;
          aiAutoModStats.lastSummary = `Warned ${senderDisplayName}: ${aiResult.reason}`.slice(
            0,
            160
          );
          aiFollowUpAlertText = `AI AutoMod warned ${senderDisplayName} (Strike ${userModState.strikes}/3): ${aiResult.reason}`.slice(
            0,
            950
          );

          const log: ChatModLog = {
            id: makeDocId('log'),
            action: 'AI AutoMod warned user',
            target: `${senderDisplayName} (#${channelId})`.slice(0, 160),
            detail: `[${aiResult.category}] ${aiResult.reason} (Strike ${userModState.strikes}/3)`.slice(
              0,
              400
            ),
            actor: 'AI AutoMod',
            actorUid: 'ai_automod',
            severity: 'warning',
            createdAt: evalNow,
          };
          broadcastModLogCreated(log);
          broadcastAiAutoModStats();
          if (modFsToken) {
            void fsCommit([buildFirestoreModLogWrite(log)], modFsToken);
          }
        } else if (aiResult.verdict === 'block') {
          userModState.strikes += 1;
          userModState.lastStrikeAt = evalNow;

          if (chatConfig.aiAutoModAutoMute && userModState.strikes >= 3) {
            const durKey: '10m' | '1h' = userModState.strikes >= 4 ? '1h' : '10m';
            const sanction = issueAutonomousAiMute(
              durKey,
              `${aiResult.reason} (escalated after ${userModState.strikes} violations)`,
              aiResult.category
            );
            res.status(403).json({
              ok: false,
              error: `AI AutoMod muted you for ${sanction.durationLabel}: ${aiResult.reason}`,
              sanction,
              aiAutoMod: {
                verdict: 'mute',
                category: aiResult.category,
                reason: aiResult.reason,
                strikes: userModState.strikes,
              },
            });
            return;
          }

          aiAutoModStats.blocked += 1;
          aiAutoModStats.lastActionAt = evalNow;
          aiAutoModStats.lastSummary = `Blocked ${senderDisplayName}: ${aiResult.reason}`.slice(
            0,
            160
          );

          const log: ChatModLog = {
            id: makeDocId('log'),
            action: 'AI AutoMod blocked message',
            target: `${senderDisplayName} (#${channelId})`.slice(0, 160),
            detail: `[${aiResult.category}] ${aiResult.reason} (Strike ${userModState.strikes}/3)`.slice(
              0,
              400
            ),
            actor: 'AI AutoMod',
            actorUid: 'ai_automod',
            severity: 'warning',
            createdAt: evalNow,
          };
          broadcastModLogCreated(log);
          broadcastAiAutoModStats();

          const writes: unknown[] = [buildFirestoreModLogWrite(log)];
          if (userModState.strikes >= 2) {
            const alertMsg: ChatMessage = {
              id: makeDocId('msg'),
              channelId,
              userKey: 'ai_automod',
              email: 'automod@adamx.local',
              username: 'AI AutoMod',
              role: 'Mod',
              text: `AI AutoMod blocked a message from ${senderDisplayName} (Strike ${userModState.strikes}/3): ${aiResult.reason}`.slice(
                0,
                950
              ),
              pinned: false,
              isAdminHighlight: false,
              isSystemAlert: true,
              censored: false,
              warned: false,
              createdAt: evalNow,
              updatedAt: evalNow,
            };
            broadcastMessageCreated(alertMsg);
            writes.push(buildFirestoreMessageWrite(alertMsg));
          }
          if (modFsToken) {
            void fsCommit(writes, modFsToken);
          }

          res.status(403).json({
            ok: false,
            error: `AI AutoMod blocked your message: ${aiResult.reason}`,
            aiAutoMod: {
              verdict: 'block',
              category: aiResult.category,
              reason: aiResult.reason,
              strikes: userModState.strikes,
            },
          });
          return;
        } else if (aiResult.verdict === 'mute') {
          userModState.strikes += 1;
          userModState.lastStrikeAt = evalNow;
          const durKey: '1m' | '10m' | '1h' =
            aiResult.muteDurationKey !== 'none'
              ? aiResult.muteDurationKey
              : userModState.strikes >= 3
              ? '10m'
              : '1m';
          const sanction = issueAutonomousAiMute(durKey, aiResult.reason, aiResult.category);
          res.status(403).json({
            ok: false,
            error: `AI AutoMod muted you for ${sanction.durationLabel}: ${aiResult.reason}`,
            sanction,
            aiAutoMod: {
              verdict: 'mute',
              category: aiResult.category,
              reason: aiResult.reason,
              strikes: userModState.strikes,
            },
          });
          return;
        }
      }
    }

    const isGeneralModeAccount =
      email === '500705@bsd48.org' || userKey === '500705_bsd48_org';
    const sendMode = isMod ? body.sendMode || 'normal' : 'normal';
    const isSystemAlert = isMod && sendMode === 'system';
    const isAdminHighlight =
      isMod &&
      !isSystemAlert &&
      (sendMode === 'admin' ||
        (isGeneralModeAccount &&
          (channelId === 'general' || channelId === 'staff-only')));
    const username = isSystemAlert
      ? 'System Alert'
      : (String(body.username || '').trim() || email.split('@')[0]).slice(0, 120);

    // Server-authoritative reply resolution (prevents spoofing & cross-channel leaks)
    let resolvedReplyTo: ChatMessageReply | undefined;
    let replyTargetEmail = '';
    const rawReplyId =
      !isSystemAlert && typeof body.replyToMessageId === 'string'
        ? body.replyToMessageId.trim()
        : '';
    if (rawReplyId && isValidDocId(rawReplyId)) {
      let parentMsg = channelMessages[channelId].find((m) => m.id === rawReplyId);
      if (!parentMsg) {
        const parentSnap = await fsGetDoc(
          `chatMessages/${rawReplyId}`,
          isMod ? modInfo!.fsToken : undefined
        );
        if (parentSnap.ok && parentSnap.exists && parentSnap.data) {
          const parsedParent = parseChatMessage(rawReplyId, parentSnap.data);
          if (parsedParent.channelId === channelId) {
            parentMsg = parsedParent;
          }
        }
      }
      if (parentMsg && !parentMsg.isSystemAlert && isValidDocId(parentMsg.userKey)) {
        const snippet = parentMsg.text.replace(/\s+/g, ' ').trim().slice(0, 240);
        const parentName = parentMsg.username.trim().slice(0, 120) || 'User';
        if (snippet) {
          resolvedReplyTo = {
            messageId: parentMsg.id,
            userKey: parentMsg.userKey,
            username: parentName,
            role: parentMsg.role,
            text: snippet,
          };
          replyTargetEmail = parentMsg.email || '';
        }
      }
    }

    const now = Date.now();
    const message: ChatMessage = {
      id: makeDocId('msg'),
      channelId,
      userKey,
      email,
      username,
      role: isRainbowOwnerIdentity(email, userKey)
        ? 'Owner'
        : isMod
        ? modInfo!.role
        : 'User',
      text: finalText,
      pinned: false,
      isAdminHighlight,
      isSystemAlert,
      censored,
      warned: aiWarned,
      ...(resolvedReplyTo ? { replyTo: resolvedReplyTo } : {}),
      createdAt: now,
      updatedAt: now,
    };

    if (!isMod || !modInfo!.delegated || modInfo!.fsToken) {
      const firestoreMsgPayload =
        !isMod && aiWarned ? { ...message, warned: false } : message;
      const commitRes = await fsCommit(
        [buildFirestoreMessageWrite(firestoreMsgPayload)],
        isMod ? modInfo!.fsToken : undefined
      );
      if (!commitRes.ok && commitRes.status !== 429 && commitRes.status !== 403) {
        console.error('[chatServer] Firestore message commit failed:', commitRes.status, commitRes.errorText);
        res.status(502).json({
          ok: false,
          error: 'Failed to save message to database.',
        });
        return;
      }
      if (!commitRes.ok && commitRes.status === 403) {
        // User already passed server-side whitelist, chat-lock, and sanction checks; deliver live in memory
        // (e.g., pre-whitelisted email or server-overlaid whitelist entry not yet persisted to Firestore).
        console.warn('[chatServer] Firestore rules rejected commit for server-approved user — delivering chat message live in memory.');
      }
      if (!commitRes.ok && commitRes.status === 429) {
        console.warn('[chatServer] Firestore quota reached — delivering chat message live in memory.');
      }
    }

    seedIdleTimestampFromHydratedMessages();
    const isPublicChannel = channelId === 'general' || channelId === 'support';
    let notifiedEveryone = false;
    if (isPublicChannel) {
      const idleDuration =
        lastPublicChatActivityAt === 0
          ? CHAT_IDLE_NOTIFY_MS
          : now - lastPublicChatActivityAt;
      lastPublicChatActivityAt = now;
      if (idleDuration >= CHAT_IDLE_NOTIFY_MS) {
        notifiedEveryone = true;
        broadcastChatActivityAlert({
          id: message.id,
          channelId,
          senderEmail: message.email,
          username: message.username,
          role: message.role,
          preview: message.text.slice(0, 140),
          createdAt: message.createdAt,
        });
      }
    }

    lastSentAtByUser.set(userKey, now);
    broadcastMessageCreated(message);

    // If AI AutoMod issued a live warning, post its system alert right after the warned message
    if (aiFollowUpAlertText) {
      const alertNow = Date.now() + 1;
      const aiWarnAlert: ChatMessage = {
        id: makeDocId('msg'),
        channelId,
        userKey: 'ai_automod',
        email: 'automod@adamx.local',
        username: 'AI AutoMod',
        role: 'Mod',
        text: aiFollowUpAlertText,
        pinned: false,
        isAdminHighlight: false,
        isSystemAlert: true,
        censored: false,
        warned: false,
        createdAt: alertNow,
        updatedAt: alertNow,
      };
      broadcastMessageCreated(aiWarnAlert);
      const onlineModToken = getBestOnlineModeratorFsToken();
      if (onlineModToken) {
        void fsCommit([buildFirestoreMessageWrite(aiWarnAlert)], onlineModToken);
      }
    }

    // Resolve and broadcast real-time @mention & reply ping notifications (works for everyone!)
    if (!message.isSystemAlert) {
      const explicitMentionsList = Array.isArray(body.mentions)
        ? [...body.mentions]
        : [];
      if (message.replyTo && message.replyTo.userKey !== userKey) {
        explicitMentionsList.push(replyTargetEmail || message.replyTo.userKey);
      }
      const resolvedMentions = resolveMessageMentions({
        text: message.text,
        explicitMentions:
          explicitMentionsList.length > 0 ? explicitMentionsList : undefined,
        senderUserKey: userKey,
        channelId,
      });
      if (
        resolvedMentions.mentionsEveryone ||
        resolvedMentions.targetUserKeys.length > 0
      ) {
        broadcastChatMentionAlert({
          id: `ping_${message.id}`,
          messageId: message.id,
          channelId,
          senderEmail: message.email,
          senderUserKey: message.userKey,
          senderUsername: message.username,
          senderRole: message.role,
          targetUserKeys: resolvedMentions.targetUserKeys,
          targetEmails: resolvedMentions.targetEmails,
          mentionsEveryone: resolvedMentions.mentionsEveryone,
          preview: message.replyTo
            ? `Replied to ${message.replyTo.username}: ${message.text}`.slice(0, 160)
            : message.text.slice(0, 160),
          createdAt: message.createdAt,
        });
      }
    }

    // Clear typing indicator for sender immediately
    let presenceChanged = false;
    for (const c of clients) {
      if (c.userKey === userKey && c.typing) {
        c.typing = false;
        if (c.typingTimer) {
          clearTimeout(c.typingTimer);
          c.typingTimer = null;
        }
        presenceChanged = true;
      }
    }
    if (presenceChanged) broadcastPresence();

    res.json({
      ok: true,
      message,
      censored,
      warned: aiWarned,
      ...(aiAutoModActionTaken !== 'none'
        ? {
            aiAutoMod: {
              verdict: aiAutoModActionTaken,
              reason: aiAutoModReason,
            },
          }
        : {}),
      notifiedEveryone,
    });
  });

  // 2b. Verified Moderator AI AutoMod Live Dry-Run Tester (tests a sample message without posting)
  app.post('/api/chat/automod/test', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const mod = await verifyModeratorToken(idToken);
    if (!mod) {
      res.status(403).json({ ok: false, error: 'Verified moderator sign-in required.' });
      return;
    }

    const body = parseJsonBody<{ text?: string; channelId?: string }>(req);
    const sampleText = String(body?.text || '').trim().slice(0, 1000);
    if (!sampleText) {
      res.status(400).json({ ok: false, error: 'Enter a sample message to test.' });
      return;
    }
    if (!isAiAutoModAvailable()) {
      res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const testChannel: 'general' | 'support' =
      body?.channelId === 'support' ? 'support' : 'general';

    try {
      const result = await evaluateMessageWithAiAutoMod({
        messageText: sampleText,
        username: 'SampleUser',
        channelId: testChannel,
        recentChannelMessages: [],
        recentUserMessages: [],
        duplicateCountInWindow: 0,
        messagesLast20s: 0,
        userStrikeCount: 0,
        sensitivity: chatConfig.aiAutoModSensitivity,
        autoMuteEnabled: chatConfig.aiAutoModAutoMute,
        customRules: chatConfig.aiAutoModCustomRules,
        bannedWords: chatConfig.bannedWords,
      });
      res.json({ ok: true, result });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'AI AutoMod test failed.',
      });
    }
  });

  // 3. Moderate Global Chat Config (Lock Chat, Slow Mode, Auto-Mod words & action)
  app.post('/api/chat/moderate/config', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const mod = await verifyModeratorToken(idToken);
    if (!mod) {
      res.status(403).json({ ok: false, error: 'Verified moderator sign-in required.' });
      return;
    }

    const body = parseJsonBody<{
      locked?: boolean;
      slowModeSeconds?: number;
      bannedWords?: string[];
      autoModAction?: string;
      aiAutoModEnabled?: boolean;
      aiAutoModSensitivity?: string;
      aiAutoModAutoMute?: boolean;
      aiAutoModCustomRules?: string;
      actorName?: string;
      logAction?: string;
      logDetail?: string;
      logSeverity?: 'info' | 'warning' | 'danger';
    }>(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON body' });
      return;
    }

    const slowModeSeconds: SlowModeSeconds =
      body.slowModeSeconds === 5 || body.slowModeSeconds === 15 || body.slowModeSeconds === 30
        ? body.slowModeSeconds
        : 0;
    const autoModAction: AutoModAction = body.autoModAction === 'block' ? 'block' : 'censor';
    const rawSens = String(
      body.aiAutoModSensitivity ?? chatConfig.aiAutoModSensitivity ?? 'balanced'
    ).toLowerCase();
    const aiAutoModSensitivity: AiAutoModSensitivity =
      rawSens === 'relaxed' || rawSens === 'strict' ? rawSens : 'balanced';
    const aiAutoModEnabled =
      typeof body.aiAutoModEnabled === 'boolean'
        ? body.aiAutoModEnabled
        : chatConfig.aiAutoModEnabled;
    const aiAutoModAutoMute =
      typeof body.aiAutoModAutoMute === 'boolean'
        ? body.aiAutoModAutoMute
        : chatConfig.aiAutoModAutoMute;
    const aiAutoModCustomRules =
      typeof body.aiAutoModCustomRules === 'string'
        ? body.aiAutoModCustomRules.trim().slice(0, 400)
        : chatConfig.aiAutoModCustomRules;

    const bannedWords = Array.from(
      new Set(
        (Array.isArray(body.bannedWords) ? body.bannedWords : [])
          .map((w) => String(w || '').trim().toLowerCase())
          .filter((w) => w.length > 0 && w.length <= 120)
      )
    ).slice(0, 100);

    const actorName = (String(body.actorName || '').trim() || mod.email).slice(0, 120);
    const now = Date.now();
    const nextConfig: ChatConfig = {
      locked: Boolean(body.locked),
      slowModeSeconds,
      bannedWords,
      autoModAction,
      aiAutoModEnabled,
      aiAutoModSensitivity,
      aiAutoModAutoMute,
      aiAutoModCustomRules,
      updatedBy: actorName,
      updatedAt: now,
    };

    const log: ChatModLog = {
      id: makeDocId('log'),
      action: String(body.logAction || 'Updated chat config').slice(0, 120),
      target: 'Global Chat',
      detail: String(body.logDetail || '').slice(0, 400),
      actor: actorName,
      actorUid: mod.uid,
      severity:
        body.logSeverity === 'danger' || body.logSeverity === 'warning' ? body.logSeverity : 'info',
      createdAt: now,
    };

    if (mod.fsToken) {
      const commitRes = await fsCommit(
        [
          {
            update: {
              name: `${docNamePrefix}/chatConfig/global`,
              fields: {
                locked: { booleanValue: nextConfig.locked },
                slowModeSeconds: { integerValue: String(nextConfig.slowModeSeconds) },
                bannedWords: {
                  arrayValue: {
                    values: nextConfig.bannedWords.map((w) => ({ stringValue: w })),
                  },
                },
                autoModAction: { stringValue: nextConfig.autoModAction },
                aiAutoModEnabled: { booleanValue: nextConfig.aiAutoModEnabled },
                aiAutoModSensitivity: { stringValue: nextConfig.aiAutoModSensitivity },
                aiAutoModAutoMute: { booleanValue: nextConfig.aiAutoModAutoMute },
                aiAutoModCustomRules: { stringValue: nextConfig.aiAutoModCustomRules },
                updatedBy: { stringValue: nextConfig.updatedBy },
              },
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
          buildFirestoreModLogWrite(log),
        ],
        mod.fsToken
      );

      if (!commitRes.ok) {
        res.status(commitRes.status === 403 ? 403 : 502).json({
          ok: false,
          error: 'Failed to update chat configuration.',
        });
        return;
      }
    }

    chatConfig = nextConfig;
    broadcastAll({ type: 'chat:config:updated', config: chatConfig });
    broadcastModLogCreated(log);
    res.json({ ok: true, config: chatConfig });
  });

  // 4. Moderate Pin / Unpin Message
  app.post('/api/chat/moderate/pin', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const mod = await verifyModeratorToken(idToken);
    if (!mod) {
      res.status(403).json({ ok: false, error: 'Verified moderator sign-in required.' });
      return;
    }

    const body = parseJsonBody<{
      messageId?: string;
      channelId?: string;
      pinned?: boolean;
      username?: string;
      text?: string;
      actorName?: string;
    }>(req);
    const messageId = String(body?.messageId || '');
    const channelId: ChatChannelId = isValidChannel(body?.channelId) ? body!.channelId : 'general';
    if (!body || !isValidDocId(messageId)) {
      res.status(400).json({ ok: false, error: 'Invalid message ID.' });
      return;
    }

    const nextPinned = Boolean(body.pinned);
    const actorName = (String(body.actorName || '').trim() || mod.email).slice(0, 120);
    const now = Date.now();
    const log: ChatModLog = {
      id: makeDocId('log'),
      action: nextPinned ? 'Pinned message' : 'Unpinned message',
      target: `#${channelId}`,
      detail: `${String(body.username || 'User')}: "${String(body.text || '').slice(0, 90)}"`,
      actor: actorName,
      actorUid: mod.uid,
      severity: 'info',
      createdAt: now,
    };

    if (mod.fsToken) {
      const commitRes = await fsCommit(
        [
          {
            update: {
              name: `${docNamePrefix}/chatMessages/${messageId}`,
              fields: {
                pinned: { booleanValue: nextPinned },
              },
            },
            updateMask: { fieldPaths: ['pinned'] },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
          buildFirestoreModLogWrite(log),
        ],
        mod.fsToken
      );

      if (!commitRes.ok) {
        res.status(commitRes.status === 403 ? 403 : 502).json({
          ok: false,
          error: 'Failed to update pinned state.',
        });
        return;
      }
    }

    const list = channelMessages[channelId];
    const targetMsg = list.find((m) => m.id === messageId);
    if (targetMsg) {
      targetMsg.pinned = nextPinned;
      targetMsg.updatedAt = now;
    }
    broadcastAll(
      {
        type: 'chat:message:updated',
        channelId,
        messageId,
        patch: { pinned: nextPinned, updatedAt: now },
      },
      (c) => (channelId === 'staff-only' ? c.isModerator : true)
    );
    broadcastModLogCreated(log);
    res.json({ ok: true, pinned: nextPinned });
  });

  // 5. Moderate Delete Message
  app.post('/api/chat/moderate/delete', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const mod = await verifyModeratorToken(idToken);
    if (!mod) {
      res.status(403).json({ ok: false, error: 'Verified moderator sign-in required.' });
      return;
    }

    const body = parseJsonBody<{
      messageId?: string;
      channelId?: string;
      username?: string;
      text?: string;
      actorName?: string;
    }>(req);
    const messageId = String(body?.messageId || '');
    const channelId: ChatChannelId = isValidChannel(body?.channelId) ? body!.channelId : 'general';
    if (!body || !isValidDocId(messageId)) {
      res.status(400).json({ ok: false, error: 'Invalid message ID.' });
      return;
    }

    const actorName = (String(body.actorName || '').trim() || mod.email).slice(0, 120);
    const now = Date.now();
    const log: ChatModLog = {
      id: makeDocId('log'),
      action: 'Deleted message',
      target: String(body.username || 'User').slice(0, 160),
      detail: `Removed from #${channelId}: "${String(body.text || '').slice(0, 80)}"`,
      actor: actorName,
      actorUid: mod.uid,
      severity: 'warning',
      createdAt: now,
    };

    if (mod.fsToken) {
      const commitRes = await fsCommit(
        [
          { delete: `${docNamePrefix}/chatMessages/${messageId}` },
          buildFirestoreModLogWrite(log),
        ],
        mod.fsToken
      );

      if (!commitRes.ok) {
        res.status(commitRes.status === 403 ? 403 : 502).json({
          ok: false,
          error: 'Failed to delete message.',
        });
        return;
      }
    }

    channelMessages[channelId] = channelMessages[channelId].filter((m) => m.id !== messageId);
    broadcastAll(
      { type: 'chat:message:deleted', channelId, messageId },
      (c) => (channelId === 'staff-only' ? c.isModerator : true)
    );
    broadcastModLogCreated(log);
    res.json({ ok: true });
  });

  // 6. Moderate Warn User
  app.post('/api/chat/moderate/warn', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const mod = await verifyModeratorToken(idToken);
    if (!mod) {
      res.status(403).json({ ok: false, error: 'Verified moderator sign-in required.' });
      return;
    }

    const body = parseJsonBody<{
      channelId?: string;
      targetUsername?: string;
      targetEmail?: string;
      reason?: string;
      messageId?: string;
      actorName?: string;
    }>(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON body' });
      return;
    }

    const channelId: ChatChannelId = isValidChannel(body.channelId) ? body.channelId : 'general';
    const targetEmail = normalizeEmail(String(body.targetEmail || ''));
    const targetUsername = (
      String(body.targetUsername || '').trim() ||
      targetEmail.split('@')[0] ||
      'User'
    ).slice(0, 120);
    const actorName = (String(body.actorName || '').trim() || mod.email).slice(0, 120);
    const cleanReason =
      String(body.reason || '').trim().slice(0, 260) ||
      'Please follow adamx community guidelines.';
    const messageId = typeof body.messageId === 'string' && isValidDocId(body.messageId) ? body.messageId : '';

    const now = Date.now();
    const alertMsg: ChatMessage = {
      id: makeDocId('msg'),
      channelId,
      userKey: emailToKey(mod.email),
      email: mod.email,
      username: 'System Alert',
      role: mod.role,
      text: `Warning issued to ${targetUsername} by ${actorName}: ${cleanReason}`,
      pinned: false,
      isAdminHighlight: false,
      isSystemAlert: true,
      censored: false,
      warned: false,
      createdAt: now,
      updatedAt: now,
    };

    const log: ChatModLog = {
      id: makeDocId('log'),
      action: 'Warned user',
      target: targetUsername,
      detail: `${targetEmail} · ${cleanReason}`.slice(0, 400),
      actor: actorName,
      actorUid: mod.uid,
      severity: 'warning',
      createdAt: now,
    };

    const writes: unknown[] = [];
    if (messageId) {
      writes.push({
        update: {
          name: `${docNamePrefix}/chatMessages/${messageId}`,
          fields: { warned: { booleanValue: true } },
        },
        updateMask: { fieldPaths: ['warned'] },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    }
    writes.push(buildFirestoreMessageWrite(alertMsg));
    writes.push(buildFirestoreModLogWrite(log));

    if (mod.fsToken) {
      const commitRes = await fsCommit(writes, mod.fsToken);
      if (!commitRes.ok) {
        res.status(commitRes.status === 403 ? 403 : 502).json({
          ok: false,
          error: 'Failed to issue warning.',
        });
        return;
      }
    }

    if (messageId) {
      const targetMsg = channelMessages[channelId].find((m) => m.id === messageId);
      if (targetMsg) {
        targetMsg.warned = true;
        targetMsg.updatedAt = now;
      }
      broadcastAll(
        {
          type: 'chat:message:updated',
          channelId,
          messageId,
          patch: { warned: true, updatedAt: now },
        },
        (c) => (channelId === 'staff-only' ? c.isModerator : true)
      );
    }

    broadcastMessageCreated(alertMsg);
    broadcastModLogCreated(log);
    res.json({ ok: true, alertMessage: alertMsg });
  });

  // 7. Moderate Clear Channel
  app.post('/api/chat/moderate/clear', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const mod = await verifyModeratorToken(idToken);
    if (!mod) {
      res.status(403).json({ ok: false, error: 'Verified moderator sign-in required.' });
      return;
    }

    const body = parseJsonBody<{ channelId?: string; actorName?: string }>(req);
    const channelId: ChatChannelId = isValidChannel(body?.channelId) ? body!.channelId : 'general';
    const actorName = (String(body?.actorName || '').trim() || mod.email).slice(0, 120);

    const idsToDelete = new Set<string>(channelMessages[channelId].map((m) => m.id));
    if (mod.fsToken) {
      const existingQuery = await fsRunChannelQuery(channelId, mod.fsToken);
      if (existingQuery.ok) {
        for (const m of existingQuery.messages) idsToDelete.add(m.id);
      }
    }

    const idArray = Array.from(idsToDelete);
    if (mod.fsToken) {
      for (let i = 0; i < idArray.length; i += 400) {
        const batchWrites = idArray.slice(i, i + 400).map((id) => ({
          delete: `${docNamePrefix}/chatMessages/${id}`,
        }));
        if (batchWrites.length > 0) {
          const delRes = await fsCommit(batchWrites, mod.fsToken);
          if (!delRes.ok) {
            res.status(502).json({ ok: false, error: 'Failed to clear channel messages.' });
            return;
          }
        }
      }
    }

    const now = Date.now();
    const alertMsg: ChatMessage = {
      id: makeDocId('msg'),
      channelId,
      userKey: emailToKey(mod.email),
      email: mod.email,
      username: 'System Alert',
      role: mod.role,
      text: `Channel #${channelId} history was cleared by ${actorName}.`,
      pinned: false,
      isAdminHighlight: false,
      isSystemAlert: true,
      censored: false,
      warned: false,
      createdAt: now,
      updatedAt: now,
    };

    const log: ChatModLog = {
      id: makeDocId('log'),
      action: 'Cleared channel',
      target: `#${channelId}`,
      detail: `Deleted ${idArray.length} message(s)`,
      actor: actorName,
      actorUid: mod.uid,
      severity: 'danger',
      createdAt: now,
    };

    if (mod.fsToken) {
      await fsCommit([buildFirestoreMessageWrite(alertMsg), buildFirestoreModLogWrite(log)], mod.fsToken);
    }

    channelMessages[channelId] = [alertMsg];
    broadcastAll(
      { type: 'chat:channel:cleared', channelId, alertMessage: alertMsg },
      (c) => (channelId === 'staff-only' ? c.isModerator : true)
    );
    broadcastModLogCreated(log);
    res.json({ ok: true, removed: idArray.length, alertMessage: alertMsg });
  });

  // 8. Moderate Mute / Timeout / Ban User
  app.post('/api/chat/moderate/sanction', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const mod = await verifyModeratorToken(idToken);
    if (!mod) {
      res.status(403).json({ ok: false, error: 'Verified moderator sign-in required.' });
      return;
    }

    const body = parseJsonBody<{
      targetEmail?: string;
      targetUsername?: string;
      type?: 'mute' | 'ban';
      durationKey?: MuteDurationKey;
      reason?: string;
      channelId?: string;
      actorName?: string;
    }>(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON body' });
      return;
    }

    const targetEmail = normalizeEmail(String(body.targetEmail || ''));
    const targetUserKey = emailToKey(targetEmail);
    if (!targetEmail || !isValidDocId(targetUserKey)) {
      res.status(400).json({ ok: false, error: 'Invalid target user email.' });
      return;
    }

    const actorIsOwner = isRainbowOwnerIdentity(mod.email, emailToKey(mod.email));
    const targetIsOwner = isRainbowOwnerIdentity(targetEmail, targetUserKey);
    if (targetIsOwner) {
      res.status(403).json({ ok: false, error: 'Owner accounts cannot be muted or banned in chat.' });
      return;
    }
    const targetIsAdmin = Boolean(deps.staffBridge?.isStandaloneAdminEmail(targetEmail));
    if (targetIsAdmin && !actorIsOwner) {
      res.status(403).json({
        ok: false,
        error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can mute or ban Admin accounts.',
      });
      return;
    }

    const type: 'mute' | 'ban' = body.type === 'ban' ? 'ban' : 'mute';
    const channelId: ChatChannelId = isValidChannel(body.channelId) ? body.channelId : 'general';
    const targetUsername = (
      String(body.targetUsername || '').trim() || targetEmail.split('@')[0]
    ).slice(0, 120);
    const actorName = (String(body.actorName || '').trim() || mod.email).slice(0, 120);

    let durationLabel = 'Permanent';
    let expiresAt = 0;
    const now = Date.now();

    if (type === 'mute') {
      const preset = MUTE_DURATIONS.find((d) => d.key === body.durationKey) || MUTE_DURATIONS[1];
      durationLabel = preset.label;
      expiresAt = preset.ms > 0 ? now + preset.ms : 0;
    }

    const cleanReason =
      String(body.reason || '').trim().slice(0, 300) ||
      (type === 'ban' ? 'Banned from chat by moderator' : `Timed out (${durationLabel})`);

    const alertMsg: ChatMessage = {
      id: makeDocId('msg'),
      channelId,
      userKey: emailToKey(mod.email),
      email: mod.email,
      username: 'System Alert',
      role: mod.role,
      text:
        type === 'ban'
          ? `${targetUsername} was banned from chat by ${actorName}. (${cleanReason})`
          : `${targetUsername} was muted (${durationLabel}) by ${actorName}. (${cleanReason})`,
      pinned: false,
      isAdminHighlight: false,
      isSystemAlert: true,
      censored: false,
      warned: false,
      createdAt: now,
      updatedAt: now,
    };

    const log: ChatModLog = {
      id: makeDocId('log'),
      action: type === 'ban' ? 'Banned from chat' : `Muted (${durationLabel})`,
      target: targetUsername,
      detail: `${targetEmail} · ${cleanReason}`.slice(0, 400),
      actor: actorName,
      actorUid: mod.uid,
      severity: type === 'ban' ? 'danger' : 'warning',
      createdAt: now,
    };

    let existingCreatedAt = sanctions.get(targetUserKey)?.createdAt || now;
    if (mod.fsToken) {
      const existingDoc = await fsGetDoc(`chatSanctions/${targetUserKey}`, mod.fsToken);
      if (existingDoc.exists) {
        existingCreatedAt = Number(existingDoc.data?.createdAt || now);
      }
      const sanctionWrite = existingDoc.exists
        ? {
            update: {
              name: `${docNamePrefix}/chatSanctions/${targetUserKey}`,
              fields: {
                email: { stringValue: targetEmail },
                username: { stringValue: targetUsername },
                type: { stringValue: type },
                durationLabel: { stringValue: durationLabel },
                expiresAt: { integerValue: String(expiresAt) },
                reason: { stringValue: cleanReason },
                issuedBy: { stringValue: actorName },
              },
            },
            updateMask: {
              fieldPaths: [
                'email',
                'username',
                'type',
                'durationLabel',
                'expiresAt',
                'reason',
                'issuedBy',
              ],
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          }
        : {
            update: {
              name: `${docNamePrefix}/chatSanctions/${targetUserKey}`,
              fields: {
                userKey: { stringValue: targetUserKey },
                email: { stringValue: targetEmail },
                username: { stringValue: targetUsername },
                type: { stringValue: type },
                durationLabel: { stringValue: durationLabel },
                expiresAt: { integerValue: String(expiresAt) },
                reason: { stringValue: cleanReason },
                issuedBy: { stringValue: actorName },
              },
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          };

      const commitRes = await fsCommit(
        [sanctionWrite, buildFirestoreMessageWrite(alertMsg), buildFirestoreModLogWrite(log)],
        mod.fsToken
      );

      if (!commitRes.ok) {
        res.status(commitRes.status === 403 ? 403 : 502).json({
          ok: false,
          error: 'Failed to apply chat sanction.',
        });
        return;
      }
    }

    const sanction: ChatSanction = {
      userKey: targetUserKey,
      email: targetEmail,
      username: targetUsername,
      type,
      durationLabel,
      expiresAt,
      reason: cleanReason,
      issuedBy: actorName,
      createdAt: existingCreatedAt,
      updatedAt: now,
    };

    sanctions.set(targetUserKey, sanction);

    // Notify moderators AND the sanctioned user immediately!
    broadcastAll(
      { type: 'chat:sanction:updated', sanction },
      (c) => c.isModerator || c.userKey === targetUserKey
    );
    broadcastMessageCreated(alertMsg);
    broadcastModLogCreated(log);

    res.json({ ok: true, sanction, alertMessage: alertMsg });
  });

  // 9. Moderate Unmute / Unban User
  app.post('/api/chat/moderate/unsanction', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const mod = await verifyModeratorToken(idToken);
    if (!mod) {
      res.status(403).json({ ok: false, error: 'Verified moderator sign-in required.' });
      return;
    }

    const body = parseJsonBody<{
      userKey?: string;
      email?: string;
      username?: string;
      type?: 'mute' | 'ban';
      actorName?: string;
    }>(req);
    const userKey = String(body?.userKey || '');
    if (!body || !isValidDocId(userKey)) {
      res.status(400).json({ ok: false, error: 'Invalid userKey.' });
      return;
    }

    const actorName = (String(body.actorName || '').trim() || mod.email).slice(0, 120);
    const now = Date.now();
    const log: ChatModLog = {
      id: makeDocId('log'),
      action: body.type === 'ban' ? 'Unbanned from chat' : 'Unmuted user',
      target: String(body.username || body.email || userKey).slice(0, 160),
      detail: `Restored chat permissions for ${String(body.email || userKey)}`.slice(0, 400),
      actor: actorName,
      actorUid: mod.uid,
      severity: 'info',
      createdAt: now,
    };

    if (mod.fsToken) {
      const commitRes = await fsCommit(
        [
          { delete: `${docNamePrefix}/chatSanctions/${userKey}` },
          buildFirestoreModLogWrite(log),
        ],
        mod.fsToken
      );

      if (!commitRes.ok) {
        res.status(commitRes.status === 403 ? 403 : 502).json({
          ok: false,
          error: 'Failed to lift chat sanction.',
        });
        return;
      }
    }

    sanctions.delete(userKey);
    sanctionFetchedAt.delete(userKey);
    aiUserHistory.delete(userKey);
    broadcastAll(
      { type: 'chat:sanction:removed', userKey },
      (c) => c.isModerator || c.userKey === userKey
    );
    broadcastModLogCreated(log);

    res.json({ ok: true });
  });

  return {
    handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
      const rawUrl = req.url || '';
      if (!rawUrl.startsWith('/api/ws-chat')) {
        return false;
      }
      chatWss.handleUpgrade(req, socket, head, (clientWs) => {
        chatWss.emit('connection', clientWs, req);
      });
      return true;
    },
  };
}
