import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import type { StaffVerificationBridge } from './staffServer.ts';
import {
  extractAuthTokenFromRequest,
  verifyFirebaseIdToken,
} from './firebaseAuthServer.ts';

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

export interface SupportMessageRecord {
  id: string;
  ticketId: string;
  senderType: SupportSenderType;
  senderName: string;
  senderRole: SupportSenderRole;
  text: string;
  createdAt: number;
}

export interface SupportTicketRecord {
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
  messages: SupportMessageRecord[];
}

export interface SupportServerDeps {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  staffBridge?: StaffVerificationBridge;
}

interface SupportTriageDraft {
  category: SupportCategory;
  urgency: SupportUrgency;
  accountOrItem: string;
  summary: string;
}

interface BotTurnMessage {
  sender: 'user' | 'bot';
  text: string;
}

interface SupportSseClient {
  id: string;
  res: Response;
  userKey: string;
  isStaff: boolean;
  heartbeat: ReturnType<typeof setInterval>;
}

const BOOTSTRAPPED_ADMIN_EMAIL = 'adamfavipad@gmail.com';
const SUPPORT_GEMINI_MODEL = 'gemini-helium';
const MAX_TICKETS = 200;
const MAX_MESSAGES_PER_TICKET = 150;
const MAX_SSE_CLIENTS = 250;
const BOT_LOOP_ESCALATION_TURNS = 4;

const VALID_REPAIR_ACTION_IDS = new Set([
  'reset_proxy_session',
  'switch_proxy_direct',
  'switch_proxy_sw',
  'clear_stale_cache',
  'resync_access',
  'reset_ui_prefs',
  'open_browser',
  'open_games',
  'open_proxys',
  'open_chat',
  'open_settings',
  'start_tutorial',
  'toggle_theme',
  'reload_app',
]);

const VALID_CATEGORIES = new Set<SupportCategory>([
  'proxy_site',
  'games',
  'account_whitelist',
  'stealth_setup',
  'chat_polls',
  'bug_report',
  'other',
]);

const VALID_URGENCIES = new Set<SupportUrgency>(['low', 'normal', 'high', 'urgent']);
const VALID_STATUSES = new Set<SupportTicketStatus>(['open', 'in_progress', 'resolved']);

const HUMAN_REQUEST_REGEX =
  /\b(human|real person|live agent|admin|moderator|mod|staff|escalate|speak to someone|talk to someone|someone real|owner)\b/i;

const SENSITIVE_TOPIC_REGEX =
  /\b(unban|banned|ban appeal|muted|mute appeal|whitelist me|add my email|harass|bully|threat|hacked|account stolen|billing|refund|order number|privacy|abuse)\b/i;

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function emailToKey(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9]/g, '_');
}

function isValidEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidDocId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function makeTicketId(): string {
  return `tkt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function makeMessageId(index = 0): string {
  return `smsg_${Date.now()}_${index}_${crypto.randomBytes(3).toString('hex')}`;
}

function extractMessageSortOrder(id: string): { ts: number; idx: number } {
  const match = /^smsg_(\d+)_(\d+)_/i.exec(id);
  if (!match) return { ts: 0, idx: 0 };
  return {
    ts: Number(match[1]) || 0,
    idx: Number(match[2]) || 0,
  };
}

function sortSupportMessages(list: SupportMessageRecord[]): SupportMessageRecord[] {
  return [...list].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    const ordA = extractMessageSortOrder(a.id);
    const ordB = extractMessageSortOrder(b.id);
    if (ordA.ts !== ordB.ts) return ordA.ts - ordB.ts;
    if (ordA.idx !== ordB.idx) return ordA.idx - ordB.idx;
    return a.id.localeCompare(b.id);
  });
}

function parseJsonSafeFromModel(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // Fall through to null
      }
    }
  }
  return null;
}

function parseJsonBody(req: Request): Record<string, unknown> | null {
  try {
    if (Buffer.isBuffer(req.body)) {
      const txt = req.body.toString('utf-8').trim();
      return txt ? (JSON.parse(txt) as Record<string, unknown>) : {};
    }
    if (typeof req.body === 'string') {
      const txt = req.body.trim();
      return txt ? (JSON.parse(txt) as Record<string, unknown>) : {};
    }
    if (req.body && typeof req.body === 'object') {
      return req.body as Record<string, unknown>;
    }
    return {};
  } catch {
    return null;
  }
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

function decodeDocFields(docObj: { name?: string; fields?: Record<string, unknown> }): {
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

function defaultNextStepsForTicket(
  status: SupportTicketStatus,
  urgency: SupportUrgency,
  escalatedToHuman: boolean,
  assignedStaffName: string
): string {
  if (status === 'resolved') {
    return 'This ticket is marked resolved. If the issue returns, start a new check-in in Support.';
  }
  if (status === 'in_progress') {
    return assignedStaffName
      ? `${assignedStaffName} is actively reviewing your ticket. Watch this thread for live replies.`
      : 'A staff member is actively reviewing your ticket. Watch this thread for live replies.';
  }
  if (escalatedToHuman || urgency === 'urgent' || urgency === 'high') {
    return 'Queued for priority human staff review. An Admin or Moderator will respond here shortly — you do not need to repeat your details.';
  }
  return 'Ticket logged in the Support queue. A human Admin or Moderator will review your summary and reply in this thread.';
}

const SUPPORT_SYSTEM_INSTRUCTION = `You are the adamx AI Support Genius — an elite, multimodal diagnostic engineer built directly into the adamx Support Desk.

Identity & Guardrails:
- Be calm, sharp, genuinely helpful, and transparent that you are an AI support engineer — never pretend to be a human admin or moderator.
- Never claim you can manually whitelist emails, lift bans/mutes, change user roles, or edit server code. Those require a human Admin or Moderator.
- Lead with the exact root cause and concrete fix immediately. Keep responses crisp, structured, and high-signal (never generic fluff or walls of text).
- When a screenshot is attached: carefully inspect EVERY visual clue in the screenshot (error codes, blank canvases, Cloudflare/WAF prompts, broken layouts, stuck loaders, console/banner messages, URL bar, active tab) and populate visualDiagnosis with your exact visual findings.
- When live client diagnostics or auto-detected errors are provided: analyze the exact HTTP status codes, JS errors, failed API routes, proxy mode, and network state to pinpoint root causes automatically without making the user explain technical logs.
- Always provide executable one-click recommendedActions (ONLY from the allowed action IDs below) and interactive actionSteps whenever a concrete repair or navigation step will help!
- Avoid endless loops: if the user asks for a human/admin/mod, reports a sensitive issue (ban/mute appeal, whitelist approval, harassment/report, account security), or if troubleshooting has reached 4 turns without resolving the issue, set needsHumanHandoff=true and write a crisp handoff summary so human staff get everything immediately.

Complete adamx Platform Knowledge:
1. Web Proxy & Sites Not Loading:
   - Supports Service Worker mode and Direct Server mode (switchable via recommendedActions: switch_proxy_direct / switch_proxy_sw).
   - Resetting the proxy session & cookies (reset_proxy_session) fixes stuck logins, Cloudflare loops, and stale cookies.
   - Some domains are blocked by the Admin Domain Filter; heavy DRM/WebRTC cloud sites can fail in proxy frames.
   - Users can also run the Live Site Doctor inside Support to probe any URL, or check the Proxys section (open_proxys) for W3Schools Tryit proxy scripts!
2. Games Arcade & Broken Games:
   - Refreshing the frame, clicking inside the canvas for keyboard focus, switching to Direct mode, or clearing stale browser cache (clear_stale_cache) solves most WebGL / loading stalls.
   - Local game progress is saved in browser storage; full cache resets keep login/whitelist intact while clearing stale temp data.
3. Proxys (W3Schools Scripts):
   - Located in the Proxys sidebar tab (open_proxys). Admins publish copy-and-paste scripts designed for the W3Schools Tryit Editor.
4. Account, Whitelist, Roles & Chat Sanctions:
   - Whitelist approvals, role upgrades (Admin/Mod), and ban/mute appeals require human staff review -> set needsHumanHandoff=true and readyToCreateTicket=true.
   - Re-syncing account access (resync_access) refreshes whitelist & site settings immediately.
5. Stealth, Panic Disguise, Themes & Guided Tutorial:
   - Panic Disguise hides adamx instantly on the Panic Key (default Escape, customizable in Settings) with presets (Math Practice, Class Notes, Study Portal).
   - about:blank stealth tab opens adamx inside an embedded blank tab.
   - Users can toggle light/dark theme (toggle_theme), adjust preferences in Settings (open_settings), or replay the interactive Workspace Tutorial (start_tutorial).
6. Public Chat, Live Polls & Support:
   - Public Chat (open_chat) has #general and #staff-only (verified staff), slow mode, and Auto-Mod.
   - Live Polls sync in real time; Support tickets stream live to My Tickets and Staff Queue.

Allowed One-Click Action IDs (use ONLY these exact IDs in recommendedActions and actionSteps.actionId):
- reset_proxy_session: Reset proxy cookies & session
- switch_proxy_direct: Switch proxy to Direct Server mode
- switch_proxy_sw: Switch proxy to Service Worker mode
- clear_stale_cache: Clear stale app cache (keeps login)
- resync_access: Re-sync account & whitelist status
- reset_ui_prefs: Reset broken UI preferences
- open_browser: Open Web Browser
- open_games: Open Games Arcade
- open_proxys: Open Proxys (W3Schools Scripts)
- open_chat: Open Public Chat
- open_settings: Open Settings
- start_tutorial: Launch Guided Tutorial
- toggle_theme: Switch Light / Dark Theme
- reload_app: Reload adamx Cleanly

Triage Duties (every turn):
- Update detectedCategory, detectedUrgency, collectedAccountOrItem, and conciseSummary (1–2 crisp sentences capturing root cause + evidence + actions tried).
- Provide 2–4 short clickable suggestedQuickReplies (max 42 chars each).
- Provide 1–4 interactive actionSteps when troubleshooting requires step-by-step fixes, and 1–3 recommendedActions when one-click repair/navigation applies.`;

const BOT_RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Sharp, helpful, concise root-cause answer and explanation (2-5 sentences).',
    },
    visualDiagnosis: {
      type: 'string',
      description:
        'Specific error/UI elements spotted in the attached screenshot, or empty string if no screenshot was provided.',
    },
    detectedIssues: {
      type: 'array',
      description: 'Up to 4 concrete problems diagnosed from the user report, screenshot, or live diagnostics.',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['critical', 'warning', 'info'] },
          title: { type: 'string' },
          cause: { type: 'string' },
        },
        required: ['severity', 'title', 'cause'],
      },
    },
    actionSteps: {
      type: 'array',
      description: 'Up to 4 interactive checkable repair steps the user can follow one by one.',
      items: {
        type: 'object',
        properties: {
          step: { type: 'string' },
          detail: { type: 'string' },
          actionId: { type: 'string' },
        },
        required: ['step', 'detail'],
      },
    },
    recommendedActions: {
      type: 'array',
      description: 'Up to 3 one-click executable repair or navigation buttons from the allowed action IDs.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['id', 'label', 'description'],
      },
    },
    suggestedQuickReplies: {
      type: 'array',
      items: { type: 'string' },
      description: '2 to 4 short clickable follow-up replies (max 42 chars each).',
    },
    detectedCategory: {
      type: 'string',
      enum: [
        'proxy_site',
        'games',
        'account_whitelist',
        'stealth_setup',
        'chat_polls',
        'bug_report',
        'other',
      ],
    },
    detectedUrgency: {
      type: 'string',
      enum: ['low', 'normal', 'high', 'urgent'],
    },
    collectedAccountOrItem: {
      type: 'string',
      description: 'Specific site URL, game name, account email, or error ref, or empty string.',
    },
    conciseSummary: {
      type: 'string',
      description: 'Clear 1-2 sentence handoff summary with root cause and details gathered.',
    },
    readyToCreateTicket: {
      type: 'boolean',
    },
    needsHumanHandoff: {
      type: 'boolean',
    },
    handoffReason: {
      type: 'string',
    },
    recommendedNextSteps: {
      type: 'string',
    },
    issueResolvedByBot: {
      type: 'boolean',
    },
  },
  required: [
    'reply',
    'visualDiagnosis',
    'detectedIssues',
    'actionSteps',
    'recommendedActions',
    'suggestedQuickReplies',
    'detectedCategory',
    'detectedUrgency',
    'collectedAccountOrItem',
    'conciseSummary',
    'readyToCreateTicket',
    'needsHumanHandoff',
    'handoffReason',
    'recommendedNextSteps',
    'issueResolvedByBot',
  ],
};

export function attachSupportServer(app: Express, deps: SupportServerDeps) {
  const firestoreRestDocBase = deps.projectId
    ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(deps.projectId)}/databases/${encodeURIComponent(deps.databaseId)}/documents`
    : '';
  const firestoreDocNamePrefix = deps.projectId
    ? `projects/${deps.projectId}/databases/${deps.databaseId}/documents`
    : '';

  const SUPPORT_STATE_FILE = path.resolve(process.cwd(), '.adamx-support-state.json');

  interface SupportStaffAlertPayload {
    id: string;
    kind: 'new_ticket' | 'human_escalation' | 'member_reply' | 'live_request';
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
  }

  interface StaffAlertSseSubscriber {
    id: string;
    res: Response;
    email: string;
    userKey: string;
    heartbeat: ReturnType<typeof setInterval>;
  }

  const ticketsById = new Map<string, SupportTicketRecord>();
  const localOverrideTickets = new Map<string, SupportTicketRecord>();
  const localDeletedTicketIds = new Set<string>();
  const sseClients = new Map<string, SupportSseClient>();
  const staffAlertSubscribers = new Map<string, StaffAlertSseSubscriber>();
  const lastLiveSupportAlertByUser = new Map<string, number>();
  const staffStreamTokens = new Map<string, { email: string; userKey: string; expiresAt: number }>();
  let nextTicketCounter = 1001;
  let hydrated = false;
  let lastHydratedAt = 0;
  let inflightHydrate: Promise<void> | null = null;

  function syncTicketCounterFromNumber(ticketNumber: string) {
    const match = /^SUP-(\d+)$/i.exec(ticketNumber.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n >= nextTicketCounter) {
        nextTicketCounter = n + 1;
      }
    }
  }

  function persistLocalSupportState() {
    try {
      const payload = {
        version: 1,
        updatedAt: Date.now(),
        nextTicketCounter,
        localOverrideTickets: Array.from(localOverrideTickets.values()).slice(-MAX_TICKETS),
        localDeletedTicketIds: Array.from(localDeletedTicketIds).slice(-500),
      };
      const tmpPath = `${SUPPORT_STATE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf-8');
      fs.renameSync(tmpPath, SUPPORT_STATE_FILE);
    } catch {
      // Non-fatal if filesystem is read-only
    }
  }

  function restoreLocalSupportState() {
    try {
      if (!fs.existsSync(SUPPORT_STATE_FILE)) return;
      const raw = fs.readFileSync(SUPPORT_STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as {
        nextTicketCounter?: number;
        localOverrideTickets?: SupportTicketRecord[];
        localDeletedTicketIds?: string[];
      };
      if (typeof parsed.nextTicketCounter === 'number' && parsed.nextTicketCounter > nextTicketCounter) {
        nextTicketCounter = parsed.nextTicketCounter;
      }
      if (Array.isArray(parsed.localDeletedTicketIds)) {
        for (const id of parsed.localDeletedTicketIds) {
          if (typeof id === 'string' && isValidDocId(id)) {
            localDeletedTicketIds.add(id);
          }
        }
      }
      if (Array.isArray(parsed.localOverrideTickets)) {
        for (const t of parsed.localOverrideTickets) {
          if (!t || typeof t !== 'object' || !isValidDocId(String(t.id || ''))) continue;
          if (localDeletedTicketIds.has(t.id)) continue;
          syncTicketCounterFromNumber(String(t.ticketNumber || ''));
          const cleanTicket: SupportTicketRecord = {
            ...t,
            messages: Array.isArray(t.messages) ? sortSupportMessages(t.messages) : [],
          };
          localOverrideTickets.set(cleanTicket.id, cleanTicket);
          ticketsById.set(cleanTicket.id, cleanTicket);
        }
      }
    } catch {
      // Ignore corrupt local state file
    }
  }

  function markTicketLocalOverride(ticket: SupportTicketRecord) {
    localDeletedTicketIds.delete(ticket.id);
    localOverrideTickets.set(ticket.id, {
      ...ticket,
      messages: sortSupportMessages(ticket.messages),
    });
    persistLocalSupportState();
  }

  restoreLocalSupportState();

  function allocateTicketNumber(): string {
    const num = nextTicketCounter;
    nextTicketCounter += 1;
    return `SUP-${num}`;
  }

  async function fetchFsDoc(
    docPath: string,
    authToken?: string
  ): Promise<{ exists: boolean; id: string; data: Record<string, unknown> | null }> {
    const id = docPath.split('/').pop() || '';
    if (!firestoreRestDocBase) return { exists: false, id, data: null };
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (deps.apiKey) headers['X-Goog-Api-Key'] = deps.apiKey;
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch(`${firestoreRestDocBase}/${docPath}`, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (resp.status === 404 || !resp.ok) {
        return { exists: false, id, data: null };
      }
      const json = (await resp.json()) as { name?: string; fields?: Record<string, unknown> };
      const decoded = decodeDocFields(json);
      return { exists: true, id: decoded.id || id, data: decoded.data };
    } catch {
      return { exists: false, id, data: null };
    }
  }

  async function runFsStructuredQuery(
    parentSubpath: string,
    structuredQuery: Record<string, unknown>,
    authToken?: string
  ): Promise<{ ok: boolean; docs: Array<{ id: string; data: Record<string, unknown> }> }> {
    if (!firestoreRestDocBase) return { ok: false, docs: [] };
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (deps.apiKey) headers['X-Goog-Api-Key'] = deps.apiKey;
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const baseUrl = parentSubpath
        ? `${firestoreRestDocBase}/${parentSubpath}:runQuery`
        : `${firestoreRestDocBase}:runQuery`;
      const resp = await fetch(baseUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ structuredQuery }),
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        return { ok: false, docs: [] };
      }
      const rows = (await resp.json()) as Array<{
        document?: { name?: string; fields?: Record<string, unknown> };
      }>;
      if (!Array.isArray(rows)) return { ok: true, docs: [] };
      const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const row of rows) {
        if (row && row.document) {
          const decoded = decodeDocFields(row.document);
          if (decoded.id) docs.push(decoded);
        }
      }
      return { ok: true, docs };
    } catch {
      return { ok: false, docs: [] };
    }
  }

  async function commitFsWrites(
    writes: unknown[],
    authToken?: string
  ): Promise<{ ok: boolean; status: number; detail?: string }> {
    if (!firestoreRestDocBase || writes.length === 0) {
      return { ok: true, status: 200 };
    }
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (deps.apiKey) headers['X-Goog-Api-Key'] = deps.apiKey;
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch(`${firestoreRestDocBase}:commit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ writes }),
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        return { ok: false, status: resp.status, detail: text.slice(0, 240) };
      }
      return { ok: true, status: resp.status };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        detail: err instanceof Error ? err.message : 'Network error',
      };
    }
  }

  function parseTicketMessage(
    id: string,
    ticketId: string,
    data: Record<string, unknown>
  ): SupportMessageRecord | null {
    if (!isValidDocId(id)) return null;
    const text = String(data.text || '').trim();
    if (!text) return null;
    const rawSender = String(data.senderType || 'user');
    const senderType: SupportSenderType =
      rawSender === 'bot' || rawSender === 'staff' || rawSender === 'system'
        ? rawSender
        : 'user';
    const rawRole = String(data.senderRole || 'User');
    const senderRole: SupportSenderRole =
      rawRole === 'Admin' || rawRole === 'Mod' || rawRole === 'Bot' ? rawRole : 'User';
    const createdAt =
      typeof data.createdAt === 'number' && data.createdAt > 0 ? data.createdAt : Date.now();
    return {
      id,
      ticketId,
      senderType,
      senderName: String(data.senderName || 'Member').slice(0, 120),
      senderRole,
      text: text.slice(0, 1500),
      createdAt,
    };
  }

  function parseTicketDoc(
    id: string,
    data: Record<string, unknown>,
    existingMessages?: SupportMessageRecord[]
  ): SupportTicketRecord | null {
    if (!isValidDocId(id)) return null;
    const userKey = String(data.userKey || '').trim();
    const summary = String(data.summary || '').trim();
    if (!isValidDocId(userKey) || summary.length < 3) return null;

    const rawCat = String(data.category || 'other') as SupportCategory;
    const category: SupportCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'other';
    const rawUrg = String(data.urgency || 'normal') as SupportUrgency;
    const urgency: SupportUrgency = VALID_URGENCIES.has(rawUrg) ? rawUrg : 'normal';
    const rawStatus = String(data.status || 'open') as SupportTicketStatus;
    const status: SupportTicketStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : 'open';
    const ticketNumber = String(data.ticketNumber || 'SUP-1001').slice(0, 24);
    syncTicketCounterFromNumber(ticketNumber);

    const createdAt =
      typeof data.createdAt === 'number' && data.createdAt > 0 ? data.createdAt : Date.now();
    const updatedAt =
      typeof data.updatedAt === 'number' && data.updatedAt > 0 ? data.updatedAt : createdAt;

    return {
      id,
      ticketNumber,
      userKey,
      userName: String(data.userName || 'Member').slice(0, 120),
      category,
      urgency,
      accountOrItem: String(data.accountOrItem || '').slice(0, 240),
      summary: summary.slice(0, 800),
      status,
      escalatedToHuman: Boolean(data.escalatedToHuman),
      escalationReason: String(data.escalationReason || '').slice(0, 300),
      assignedStaffUid: String(data.assignedStaffUid || '').slice(0, 128),
      assignedStaffName: String(data.assignedStaffName || '').slice(0, 120),
      nextSteps: String(data.nextSteps || '').slice(0, 500),
      createdAt,
      updatedAt,
      messages: existingMessages ?? [],
    };
  }

  async function hydrateFromFirestore(force = false): Promise<void> {
    if (!firestoreRestDocBase) return;
    const now = Date.now();
    if (!force && hydrated && now - lastHydratedAt < 15 * 60_000) return;
    if (inflightHydrate) return inflightHydrate;

    inflightHydrate = (async () => {
      try {
        // Matches firestore.rules Pillar 8: existing().status in ['open', 'in_progress', 'resolved']
        const ticketsQuery = await runFsStructuredQuery('', {
          from: [{ collectionId: 'supportTickets' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'IN',
              value: {
                arrayValue: {
                  values: [
                    { stringValue: 'open' },
                    { stringValue: 'in_progress' },
                    { stringValue: 'resolved' },
                  ],
                },
              },
            },
          },
          limit: MAX_TICKETS,
        });

        if (!ticketsQuery.ok) {
          return;
        }

        const seenIds = new Set<string>();
        for (const doc of ticketsQuery.docs) {
          if (localDeletedTicketIds.has(doc.id)) continue;
          const localOv = localOverrideTickets.get(doc.id);
          const existing = ticketsById.get(doc.id);
          const parsed = parseTicketDoc(doc.id, doc.data, existing?.messages ?? localOv?.messages);
          if (!parsed) continue;
          seenIds.add(parsed.id);
          if (localOv && localOv.updatedAt >= parsed.updatedAt) {
            ticketsById.set(parsed.id, {
              ...parsed,
              status: localOv.status,
              urgency: localOv.urgency,
              escalatedToHuman: localOv.escalatedToHuman,
              escalationReason: localOv.escalationReason,
              assignedStaffUid: localOv.assignedStaffUid,
              assignedStaffName: localOv.assignedStaffName,
              nextSteps: localOv.nextSteps,
              updatedAt: localOv.updatedAt,
              messages: localOv.messages,
            });
          } else if (!existing || parsed.updatedAt >= existing.updatedAt) {
            ticketsById.set(parsed.id, parsed);
          }
        }

        // Preserve locally-persisted tickets (e.g. created while Owner is offline)
        for (const [ovId, ovTicket] of localOverrideTickets.entries()) {
          if (localDeletedTicketIds.has(ovId)) continue;
          if (!seenIds.has(ovId)) {
            ticketsById.set(ovId, ovTicket);
            seenIds.add(ovId);
          }
        }

        for (const id of Array.from(ticketsById.keys())) {
          if (!seenIds.has(id)) {
            ticketsById.delete(id);
          }
        }

        await Promise.all(
          Array.from(seenIds).map(async (ticketId) => {
            const ticket = ticketsById.get(ticketId);
            if (!ticket) return;
            const msgQuery = await runFsStructuredQuery(
              `supportTickets/${encodeURIComponent(ticketId)}`,
              {
                from: [{ collectionId: 'messages' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'ticketId' },
                    op: 'EQUAL',
                    value: { stringValue: ticketId },
                  },
                },
                limit: MAX_MESSAGES_PER_TICKET,
              }
            );
            const byId = new Map<string, SupportMessageRecord>();
            for (const m of ticket.messages) {
              byId.set(m.id, m);
            }
            const localOv = localOverrideTickets.get(ticketId);
            if (localOv) {
              for (const m of localOv.messages) {
                byId.set(m.id, m);
              }
            }
            if (msgQuery.ok) {
              for (const md of msgQuery.docs) {
                const parsedMsg = parseTicketMessage(md.id, ticketId, md.data);
                if (parsedMsg) {
                  byId.set(parsedMsg.id, parsedMsg);
                }
              }
            }
            ticket.messages = sortSupportMessages(Array.from(byId.values())).slice(
              -MAX_MESSAGES_PER_TICKET
            );
          })
        );

        hydrated = true;
        lastHydratedAt = Date.now();
      } catch {
        // Keep existing cache on transient network error
      } finally {
        inflightHydrate = null;
      }
    })();

    return inflightHydrate;
  }

  function sortTickets(list: SupportTicketRecord[]): SupportTicketRecord[] {
    const statusWeight: Record<SupportTicketStatus, number> = {
      open: 0,
      in_progress: 1,
      resolved: 2,
    };
    const urgencyWeight: Record<SupportUrgency, number> = {
      urgent: 0,
      high: 1,
      normal: 2,
      low: 3,
    };
    return [...list].sort((a, b) => {
      if (statusWeight[a.status] !== statusWeight[b.status]) {
        return statusWeight[a.status] - statusWeight[b.status];
      }
      if (a.status !== 'resolved') {
        if (a.escalatedToHuman !== b.escalatedToHuman) {
          return a.escalatedToHuman ? -1 : 1;
        }
        if (urgencyWeight[a.urgency] !== urgencyWeight[b.urgency]) {
          return urgencyWeight[a.urgency] - urgencyWeight[b.urgency];
        }
      }
      return b.updatedAt - a.updatedAt;
    });
  }

  function listTicketsForCaller(userKey: string, includeAll: boolean): SupportTicketRecord[] {
    const all = Array.from(ticketsById.values());
    const filtered = includeAll ? all : all.filter((t) => t.userKey === userKey);
    return sortTickets(filtered);
  }

  function broadcastTicketEvent(
    eventType: 'ticket_upserted' | 'ticket_deleted',
    ticket: SupportTicketRecord | { id: string; userKey: string }
  ) {
    const payload = JSON.stringify({
      type: eventType,
      ticket,
      serverNow: Date.now(),
    });
    for (const [clientId, client] of sseClients.entries()) {
      if (!client.isStaff && client.userKey !== ticket.userKey) continue;
      try {
        client.res.write(`data: ${payload}\n\n`);
      } catch {
        clearInterval(client.heartbeat);
        sseClients.delete(clientId);
      }
    }
  }

  function countOpenSupportTickets(): { openCount: number; escalatedCount: number } {
    let openCount = 0;
    let escalatedCount = 0;
    for (const t of ticketsById.values()) {
      if (t.status !== 'resolved') {
        openCount += 1;
        if (t.escalatedToHuman) escalatedCount += 1;
      }
    }
    return { openCount, escalatedCount };
  }

  function broadcastStaffSupportAlert(alert: SupportStaffAlertPayload) {
    const counts = countOpenSupportTickets();
    const framePayload = JSON.stringify({
      ...alert,
      openCount: counts.openCount,
      escalatedCount: counts.escalatedCount,
    });
    const sseFrame = `event: support:staff-alert\ndata: ${framePayload}\n\n`;
    for (const [subId, sub] of staffAlertSubscribers.entries()) {
      try {
        sub.res.write(sseFrame);
      } catch {
        clearInterval(sub.heartbeat);
        staffAlertSubscribers.delete(subId);
      }
    }
    const streamPayload = JSON.stringify({
      type: 'staff_support_alert',
      alert,
      openCount: counts.openCount,
      escalatedCount: counts.escalatedCount,
      serverNow: Date.now(),
    });
    for (const [clientId, client] of sseClients.entries()) {
      if (!client.isStaff) continue;
      try {
        client.res.write(`data: ${streamPayload}\n\n`);
      } catch {
        clearInterval(client.heartbeat);
        sseClients.delete(clientId);
      }
    }
  }

  async function isEmailRecognizedAsStaff(rawEmail: string): Promise<boolean> {
    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email)) return false;
    if (email === BOOTSTRAPPED_ADMIN_EMAIL) return true;
    if (
      deps.staffBridge?.isStandaloneStaffEmail?.(email) ||
      deps.staffBridge?.isStandaloneAdminEmail(email) ||
      deps.staffBridge?.isStandaloneModEmail?.(email)
    ) {
      return true;
    }
    const key = emailToKey(email);
    const [adminDoc, userDoc] = await Promise.all([
      fetchFsDoc(`admins/${key}`),
      fetchFsDoc(`users/${key}`),
    ]);
    if (
      adminDoc.exists &&
      adminDoc.data &&
      (adminDoc.data.role === 'admin' || adminDoc.data.role === 'moderator')
    ) {
      return true;
    }
    const rawUser: (Record<string, unknown> & { id: string }) | null =
      userDoc.exists && userDoc.data ? { ...userDoc.data, id: userDoc.id } : null;
    const overlaid = deps.staffBridge
      ? deps.staffBridge.applyOverlayToAccessCheck({
          email,
          emailKey: key,
          whitelist: null,
          user: rawUser,
          copyStrike: null,
          siteSettings: null,
          announcement: null,
          domainFilters: null,
          spotlight: null,
        })
      : { user: rawUser };
    const effectiveRole = String(overlaid.user?.role || '').toLowerCase();
    return effectiveRole === 'admin' || effectiveRole === 'moderator';
  }

  async function verifyStaffCaller(req: Request): Promise<{
    uid: string;
    email: string;
    name: string;
    role: 'Admin' | 'Mod';
    firestoreAuthToken: string;
  } | null> {
    const token = extractAuthTokenFromRequest(req);
    if (!token) return null;

    if (token.startsWith('dlg.') && deps.staffBridge) {
      const delegated = deps.staffBridge.verifyDelegatedToken(token);
      if (!delegated) return null;
      return {
        uid: delegated.relayActorUid || delegated.uid,
        email: delegated.email,
        name: delegated.email.split('@')[0],
        role: delegated.role,
        firestoreAuthToken: delegated.relayToken,
      };
    }

    const verified = await verifyFirebaseIdToken(token, {
      projectId: deps.projectId,
      apiKey: deps.apiKey,
    });
    if (!verified || !verified.emailVerified) return null;

    if (verified.email === BOOTSTRAPPED_ADMIN_EMAIL) {
      return {
        uid: verified.uid,
        email: verified.email,
        name: verified.name || verified.email.split('@')[0],
        role: 'Admin',
        firestoreAuthToken: token,
      };
    }

    const key = emailToKey(verified.email);
    const adminDoc = await fetchFsDoc(`admins/${key}`, token);
    if (
      adminDoc.exists &&
      adminDoc.data &&
      (adminDoc.data.role === 'admin' || adminDoc.data.role === 'moderator')
    ) {
      return {
        uid: verified.uid,
        email: verified.email,
        name: verified.name || verified.email.split('@')[0],
        role: adminDoc.data.role === 'admin' ? 'Admin' : 'Mod',
        firestoreAuthToken: token,
      };
    }

    return null;
  }

  async function verifyMemberCaller(
    req: Request,
    rawEmail: string,
    rawName?: string
  ): Promise<{
    ok: boolean;
    status: number;
    error?: string;
    email: string;
    userKey: string;
    userName: string;
    isStaff: boolean;
    staffRole?: 'Admin' | 'Mod';
    staffUid?: string;
    firestoreAuthToken?: string;
  }> {
    const staff = await verifyStaffCaller(req);
    const email = normalizeEmail(rawEmail || staff?.email || '');
    const userKey = emailToKey(email);

    if (staff && (!rawEmail || normalizeEmail(rawEmail) === staff.email)) {
      return {
        ok: true,
        status: 200,
        email: staff.email,
        userKey: emailToKey(staff.email),
        userName: (rawName || staff.name || staff.email.split('@')[0]).trim().slice(0, 120),
        isStaff: true,
        staffRole: staff.role,
        staffUid: staff.uid,
        firestoreAuthToken: staff.firestoreAuthToken,
      };
    }

    if (!isValidEmail(email) || !isValidDocId(userKey)) {
      return {
        ok: false,
        status: 400,
        error: 'Valid member email is required to use Support.',
        email: '',
        userKey: '',
        userName: '',
        isStaff: false,
      };
    }

    if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
      if (!staff || staff.email !== BOOTSTRAPPED_ADMIN_EMAIL) {
        return {
          ok: false,
          status: 401,
          error: 'Verify with Google as Owner to act with this account.',
          email,
          userKey,
          userName: '',
          isStaff: false,
        };
      }
      return {
        ok: true,
        status: 200,
        email,
        userKey,
        userName: (rawName || staff.name || 'Owner').trim().slice(0, 120),
        isStaff: true,
        staffRole: 'Admin',
        staffUid: staff.uid,
        firestoreAuthToken: staff.firestoreAuthToken,
      };
    }

    const [wlDoc, userDoc, settingsDoc, sanctionDoc] = await Promise.all([
      fetchFsDoc(`whitelist/${userKey}`),
      fetchFsDoc(`users/${userKey}`),
      fetchFsDoc('siteConfig/settings'),
      fetchFsDoc(`chatSanctions/${userKey}`),
    ]);

    // Apply offline/standalone staff overlays (e.g. students whitelisted at school while Owner is offline)
    const rawWl: (Record<string, unknown> & { id: string }) | null =
      wlDoc.exists && wlDoc.data ? { ...wlDoc.data, id: wlDoc.id } : null;
    const rawUser: (Record<string, unknown> & { id: string }) | null =
      userDoc.exists && userDoc.data ? { ...userDoc.data, id: userDoc.id } : null;
    const rawSettings: Record<string, unknown> | null =
      settingsDoc.exists && settingsDoc.data ? { ...settingsDoc.data } : null;
    const overlaid = deps.staffBridge
      ? deps.staffBridge.applyOverlayToAccessCheck({
          email,
          emailKey: userKey,
          whitelist: rawWl,
          user: rawUser,
          copyStrike: null,
          siteSettings: rawSettings,
          announcement: null,
          domainFilters: null,
          spotlight: null,
        })
      : {
          whitelist: rawWl,
          user: rawUser,
          siteSettings: rawSettings,
        };

    const effectiveWl: (Record<string, unknown> & { id: string }) | null = overlaid.whitelist;
    const effectiveUser: (Record<string, unknown> & { id: string }) | null = overlaid.user;
    const effectiveSettings: Record<string, unknown> | null = overlaid.siteSettings;
    const isStandaloneStaff = Boolean(
      deps.staffBridge?.isStandaloneStaffEmail?.(email) ||
        deps.staffBridge?.isStandaloneAdminEmail(email)
    );

    if (!isStandaloneStaff && sanctionDoc.exists && sanctionDoc.data) {
      const sType = String(sanctionDoc.data.type || '');
      const exp = Number(sanctionDoc.data.expiresAt || 0);
      const active = sType === 'ban' || (sType === 'mute' && (exp === 0 || exp > Date.now()));
      if (active) {
        return {
          ok: false,
          status: 403,
          error:
            sType === 'ban'
              ? 'Your account is currently chat-banned.'
              : 'Your account is currently muted in public chat.',
          email,
          userKey,
          userName: '',
          isStaff: false,
        };
      }
    }

    if (!isStandaloneStaff && effectiveUser) {
      const bans = effectiveUser.bans as Record<string, unknown> | undefined;
      const exp = Number(effectiveUser.banExpiresAt || 0);
      const banActive = Boolean(bans?.full) && (exp === 0 || exp > Date.now());
      if (banActive) {
        return {
          ok: false,
          status: 403,
          error: 'Your account is currently restricted.',
          email,
          userKey,
          userName: '',
          isStaff: false,
        };
      }
    }

    const requireWhitelist = effectiveSettings
      ? effectiveSettings.requireWhitelist !== false
      : true;
    const isWhitelisted = Boolean(effectiveWl && effectiveWl.active === true);
    const isStaffProfile =
      isStandaloneStaff ||
      Boolean(
        effectiveUser &&
          (effectiveUser.role === 'admin' || effectiveUser.role === 'moderator')
      );

    if (requireWhitelist && !isWhitelisted && !isStaffProfile) {
      return {
        ok: false,
        status: 403,
        error: 'Only whitelisted adamx members can open support sessions.',
        email,
        userKey,
        userName: '',
        isStaff: false,
      };
    }

    const profileName =
      String(rawName || '').trim() ||
      (effectiveUser && typeof effectiveUser.displayName === 'string'
        ? effectiveUser.displayName.trim()
        : '') ||
      (effectiveWl && typeof effectiveWl.displayName === 'string'
        ? effectiveWl.displayName.trim()
        : '') ||
      email.split('@')[0];

    return {
      ok: true,
      status: 200,
      email,
      userKey,
      userName: profileName.slice(0, 120),
      isStaff: false,
    };
  }

  function buildTicketFirestoreCreateWrite(ticket: SupportTicketRecord) {
    const docName = `${firestoreDocNamePrefix}/supportTickets/${ticket.id}`;
    return {
      update: {
        name: docName,
        fields: {
          ticketNumber: { stringValue: ticket.ticketNumber },
          userKey: { stringValue: ticket.userKey },
          userName: { stringValue: ticket.userName },
          category: { stringValue: ticket.category },
          urgency: { stringValue: ticket.urgency },
          accountOrItem: { stringValue: ticket.accountOrItem },
          summary: { stringValue: ticket.summary },
          status: { stringValue: ticket.status },
          escalatedToHuman: { booleanValue: ticket.escalatedToHuman },
          escalationReason: { stringValue: ticket.escalationReason },
          assignedStaffUid: { stringValue: ticket.assignedStaffUid },
          assignedStaffName: { stringValue: ticket.assignedStaffName },
          nextSteps: { stringValue: ticket.nextSteps },
        },
      },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: false },
    };
  }

  function buildMessageFirestoreCreateWrite(msg: SupportMessageRecord) {
    const docName = `${firestoreDocNamePrefix}/supportTickets/${msg.ticketId}/messages/${msg.id}`;
    return {
      update: {
        name: docName,
        fields: {
          ticketId: { stringValue: msg.ticketId },
          senderType: { stringValue: msg.senderType },
          senderName: { stringValue: msg.senderName },
          senderRole: { stringValue: msg.senderRole },
          text: { stringValue: msg.text },
        },
      },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false },
    };
  }

  // Hydrate existing tickets on startup
  void hydrateFromFirestore(true);

  // Clean up expired short-lived staff stream tokens periodically
  setInterval(() => {
    const now = Date.now();
    for (const [tok, entry] of staffStreamTokens.entries()) {
      if (entry.expiresAt <= now) staffStreamTokens.delete(tok);
    }
  }, 60_000).unref();

  // 1. POST /api/support/bot/message & /api/helpdesk/assist — Gemini 4 Multimodal AI Support Engineer (Vision + Auto-Diagnostics + Self-Repair)
  app.post(['/api/support/bot/message', '/api/helpdesk/assist'], async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
      return;
    }

    const caller = await verifyMemberCaller(
      req,
      String(body.email || ''),
      String(body.username || '')
    );
    if (!caller.ok) {
      res.status(caller.status).json({ ok: false, error: caller.error });
      return;
    }

    const rawScreenshot =
      body.screenshot && typeof body.screenshot === 'object'
        ? (body.screenshot as Record<string, unknown>)
        : null;
    const rawBase64 = rawScreenshot ? String(rawScreenshot.base64 || '').trim() : '';
    const rawMime = rawScreenshot ? String(rawScreenshot.mimeType || 'image/jpeg').trim().toLowerCase() : 'image/jpeg';
    const validMime =
      rawMime === 'image/png' || rawMime === 'image/webp' || rawMime === 'image/jpeg'
        ? rawMime
        : 'image/jpeg';
    // Guard max ~4MB base64 payload (~3MB binary image)
    const cleanScreenshot =
      rawBase64.length > 100 && rawBase64.length <= 4_500_000
        ? {
            base64: rawBase64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, ''),
            mimeType: validMime as 'image/jpeg' | 'image/png' | 'image/webp',
            label: String(rawScreenshot?.label || 'Error Screenshot').slice(0, 120),
          }
        : null;

    const userMessage =
      String(body.message || '').trim().slice(0, 1200) ||
      (cleanScreenshot
        ? 'Please inspect this error screenshot and diagnose what went wrong and how to fix it.'
        : '');
    if (!userMessage) {
      res.status(400).json({ ok: false, error: 'Message or error screenshot is required.' });
      return;
    }

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const history: BotTurnMessage[] = [];
    for (const item of rawHistory.slice(-20)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const sender = rec.sender === 'bot' ? 'bot' : 'user';
      const text = String(rec.text || '').trim().slice(0, 1000);
      if (text) history.push({ sender, text });
    }

    const rawDraft =
      body.triage && typeof body.triage === 'object'
        ? (body.triage as Record<string, unknown>)
        : {};
    const currentCategory = VALID_CATEGORIES.has(String(rawDraft.category || '') as SupportCategory)
      ? (String(rawDraft.category) as SupportCategory)
      : 'other';
    const currentUrgency = VALID_URGENCIES.has(String(rawDraft.urgency || '') as SupportUrgency)
      ? (String(rawDraft.urgency) as SupportUrgency)
      : 'normal';
    const currentDraft: SupportTriageDraft = {
      category: currentCategory,
      urgency: currentUrgency,
      accountOrItem: String(rawDraft.accountOrItem || '').trim().slice(0, 240),
      summary: String(rawDraft.summary || '').trim().slice(0, 800),
    };

    // Parse optional live client telemetry & autonomous error log
    const rawDiag =
      body.diagnostics && typeof body.diagnostics === 'object'
        ? (body.diagnostics as Record<string, unknown>)
        : null;
    const diagSummaryLines: string[] = [];
    if (rawDiag) {
      diagSummaryLines.push(
        `Browser Online: ${rawDiag.online !== false ? 'Yes' : 'NO (OFFLINE)'}`,
        `Connection: ${String(rawDiag.connectionType || 'unknown').slice(0, 60)}`,
        `Proxy Mode: ${String(rawDiag.proxyMode || 'unknown').slice(0, 40)} · SW Active: ${Boolean(rawDiag.serviceWorkerActive)}`,
        `Viewport: ${String(rawDiag.viewport || 'unknown').slice(0, 40)} · Theme: ${String(rawDiag.theme || 'dark').slice(0, 20)} · Storage: ~${Number(rawDiag.localStorageApproxKb || 0)}KB`
      );
      const problems = Array.isArray(rawDiag.detectedProblems) ? rawDiag.detectedProblems : [];
      if (problems.length > 0) {
        diagSummaryLines.push(`Auto-Detected Client Problems (${problems.length}):`);
        for (const p of problems.slice(0, 6)) {
          if (!p || typeof p !== 'object') continue;
          const pr = p as Record<string, unknown>;
          diagSummaryLines.push(
            `  - [${String(pr.severity || 'info').toUpperCase()}] ${String(pr.title || '').slice(0, 120)}: ${String(pr.detail || '').slice(0, 220)}`
          );
        }
      }
      const recentErrors = Array.isArray(rawDiag.recentErrors) ? rawDiag.recentErrors : [];
      if (recentErrors.length > 0) {
        diagSummaryLines.push(`Recent Runtime / Network Errors (${recentErrors.length}):`);
        for (const e of recentErrors.slice(0, 8)) {
          if (!e || typeof e !== 'object') continue;
          const er = e as Record<string, unknown>;
          diagSummaryLines.push(
            `  - (${String(er.kind || 'err')}${er.status ? ` HTTP ${er.status}` : ''}) ${String(er.message || '').slice(0, 220)}${er.source ? ` @ ${String(er.source).slice(0, 100)}` : ''}`
          );
        }
      }
    }

    const botTurnCount = history.filter((h) => h.sender === 'bot').length;
    const explicitHumanRequest = HUMAN_REQUEST_REGEX.test(userMessage);
    const sensitiveTopic = SENSITIVE_TOPIC_REGEX.test(userMessage);
    const loopGuardTriggered = botTurnCount >= BOT_LOOP_ESCALATION_TURNS;

    const geminiApiKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (!geminiApiKey) {
      res.status(503).json({
        ok: false,
        error:
          'The AI Support Assistant is temporarily unavailable because GEMINI_API_KEY is not configured on the server. You can still log a support ticket or escalate directly to human staff.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: geminiApiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const transcriptLines = history
        .slice(-12)
        .map((m) => `${m.sender === 'bot' ? 'Assistant' : caller.userName}: ${m.text}`)
        .join('\n');

      const promptContext = [
        `User Display Name: ${caller.userName}`,
        `User Account Email: ${caller.email}`,
        `User Is Verified Staff: ${caller.isStaff}`,
        `Current Triage Draft:`,
        `- Category: ${currentDraft.category}`,
        `- Urgency: ${currentDraft.urgency}`,
        `- Account / Site / Game / Item: ${currentDraft.accountOrItem || '(not provided yet)'}`,
        `- Current Summary: ${currentDraft.summary || '(none yet)'}`,
        `Guardrail Signals:`,
        `- Bot replies so far in this session: ${botTurnCount}`,
        `- User explicitly asked for a human/staff: ${explicitHumanRequest}`,
        `- Sensitive or admin-only topic detected: ${sensitiveTopic}`,
        `- Anti-loop threshold reached (>= ${BOT_LOOP_ESCALATION_TURNS} bot turns): ${loopGuardTriggered}`,
        `- Screenshot Attached: ${cleanScreenshot ? `YES (${cleanScreenshot.label})` : 'No'}`,
        '',
        diagSummaryLines.length > 0
          ? `Live Client Diagnostics & Autonomous Error Log:\n${diagSummaryLines.join('\n')}\n`
          : '',
        transcriptLines ? `Recent Conversation:\n${transcriptLines}\n` : '',
        `Latest User Message:\n${userMessage}`,
      ].join('\n');

      const multimodalInput = cleanScreenshot
        ? [
            {
              type: 'image' as const,
              mime_type: cleanScreenshot.mimeType,
              data: cleanScreenshot.base64,
            },
            {
              type: 'text' as const,
              text: promptContext,
            },
          ]
        : promptContext;

      const callGeminiInteraction = async (modelName: string, timeoutMs: number) => {
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(
            () => reject(new Error(`Assistant timed out after ${Math.round(timeoutMs / 1000)}s`)),
            timeoutMs
          );
        });
        const requestPayload =
          modelName === SUPPORT_GEMINI_MODEL
            ? {
                model: modelName,
                input: multimodalInput,
                system_instruction: SUPPORT_SYSTEM_INSTRUCTION,
                generation_config: { thinking_level: 'high' as const },
                response_format: {
                  type: 'text' as const,
                  mime_type: 'application/json' as const,
                  schema: BOT_RESPONSE_JSON_SCHEMA,
                },
                store: false,
              }
            : {
                model: modelName,
                input: multimodalInput,
                system_instruction: SUPPORT_SYSTEM_INSTRUCTION,
                response_format: {
                  type: 'text' as const,
                  mime_type: 'application/json' as const,
                  schema: BOT_RESPONSE_JSON_SCHEMA,
                },
                store: false,
              };
        return Promise.race([ai.interactions.create(requestPayload), timeoutPromise]);
      };

      let interaction;
      try {
        interaction = await callGeminiInteraction(SUPPORT_GEMINI_MODEL, 28_000);
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (/400|401|403|404|429|quota|invalid|permission/i.test(firstMsg)) {
          throw firstErr;
        }
        interaction = await callGeminiInteraction('gemini-3.5-flash-lite', 20_000);
      }

      const rawText = (interaction.output_text || '').trim();
      if (!rawText) {
        throw new Error('Empty response from Gemini model.');
      }

      const parsedJson = parseJsonSafeFromModel(rawText);
      const parsed: Record<string, unknown> = parsedJson ?? {
        reply: rawText.slice(0, 1800),
        visualDiagnosis: '',
        detectedIssues: [],
        actionSteps: [],
        recommendedActions: [],
        suggestedQuickReplies: ['Run auto-scan', 'Log support ticket', 'Talk to human staff'],
        detectedCategory: currentDraft.category,
        detectedUrgency: currentDraft.urgency,
        collectedAccountOrItem: currentDraft.accountOrItem,
        conciseSummary: currentDraft.summary || userMessage.slice(0, 600),
        readyToCreateTicket: true,
        needsHumanHandoff: explicitHumanRequest || sensitiveTopic || loopGuardTriggered,
        handoffReason: '',
        recommendedNextSteps: '',
        issueResolvedByBot: false,
      };

      const detectedCategory: SupportCategory = VALID_CATEGORIES.has(
        String(parsed.detectedCategory || '') as SupportCategory
      )
        ? (String(parsed.detectedCategory) as SupportCategory)
        : currentDraft.category;

      const detectedUrgency: SupportUrgency = VALID_URGENCIES.has(
        String(parsed.detectedUrgency || '') as SupportUrgency
      )
        ? (String(parsed.detectedUrgency) as SupportUrgency)
        : currentDraft.urgency;

      const collectedAccountOrItem = String(
        parsed.collectedAccountOrItem || currentDraft.accountOrItem || ''
      )
        .trim()
        .slice(0, 240);

      const conciseSummary = String(parsed.conciseSummary || currentDraft.summary || userMessage)
        .trim()
        .slice(0, 800);

      const issueResolvedByBot = Boolean(parsed.issueResolvedByBot);

      const needsHumanHandoff =
        !issueResolvedByBot &&
        (Boolean(parsed.needsHumanHandoff) ||
          explicitHumanRequest ||
          sensitiveTopic ||
          loopGuardTriggered);

      let handoffReason = String(parsed.handoffReason || '').trim().slice(0, 300);
      if (needsHumanHandoff && !handoffReason) {
        if (explicitHumanRequest) {
          handoffReason = 'User requested a human Admin or Moderator.';
        } else if (sensitiveTopic) {
          handoffReason =
            'Issue involves account access, moderation, or a sensitive request requiring staff action.';
        } else if (loopGuardTriggered) {
          handoffReason =
            'Reached automated troubleshooting limit — handing off with full context to avoid loops.';
        } else {
          handoffReason = 'Complex issue escalated for human staff review.';
        }
      }

      const readyToCreateTicket =
        !issueResolvedByBot &&
        (Boolean(parsed.readyToCreateTicket) || needsHumanHandoff || botTurnCount >= 1);

      const rawQuickReplies = Array.isArray(parsed.suggestedQuickReplies)
        ? parsed.suggestedQuickReplies
        : [];
      const suggestedQuickReplies = rawQuickReplies
        .map((q) => String(q || '').trim().slice(0, 48))
        .filter((q) => q.length > 0)
        .slice(0, 4);

      const visualDiagnosis = String(parsed.visualDiagnosis || '').trim().slice(0, 600);

      const rawDetectedIssues = Array.isArray(parsed.detectedIssues) ? parsed.detectedIssues : [];
      const detectedIssues = rawDetectedIssues
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => {
          const sev = String(it.severity || 'info').toLowerCase();
          return {
            severity: (sev === 'critical' || sev === 'warning' ? sev : 'info') as
              | 'critical'
              | 'warning'
              | 'info',
            title: String(it.title || '').trim().slice(0, 120),
            cause: String(it.cause || '').trim().slice(0, 260),
          };
        })
        .filter((it) => it.title.length > 0)
        .slice(0, 4);

      const rawActionSteps = Array.isArray(parsed.actionSteps) ? parsed.actionSteps : [];
      const actionSteps = rawActionSteps
        .filter((st): st is Record<string, unknown> => Boolean(st && typeof st === 'object'))
        .map((st) => {
          const maybeId = String(st.actionId || '').trim();
          return {
            step: String(st.step || '').trim().slice(0, 120),
            detail: String(st.detail || '').trim().slice(0, 240),
            actionId: VALID_REPAIR_ACTION_IDS.has(maybeId) ? maybeId : undefined,
          };
        })
        .filter((st) => st.step.length > 0)
        .slice(0, 4);

      const rawRecommendedActions = Array.isArray(parsed.recommendedActions)
        ? parsed.recommendedActions
        : [];
      const seenActionIds = new Set<string>();
      const recommendedActions = rawRecommendedActions
        .filter((act): act is Record<string, unknown> => Boolean(act && typeof act === 'object'))
        .map((act) => ({
          id: String(act.id || '').trim(),
          label: String(act.label || '').trim().slice(0, 48),
          description: String(act.description || '').trim().slice(0, 140),
        }))
        .filter((act) => {
          if (!VALID_REPAIR_ACTION_IDS.has(act.id) || !act.label || seenActionIds.has(act.id)) {
            return false;
          }
          seenActionIds.add(act.id);
          return true;
        })
        .slice(0, 3);

      const recommendedNextSteps =
        String(parsed.recommendedNextSteps || '').trim().slice(0, 500) ||
        defaultNextStepsForTicket('open', detectedUrgency, needsHumanHandoff, '');

      const reply = String(parsed.reply || '').trim().slice(0, 2000);
      if (!reply) {
        throw new Error('Model returned an empty reply field.');
      }

      // Immediately notify all online Admins & Mods when a user asks for live human support
      if (needsHumanHandoff) {
        const nowTs = Date.now();
        const prevAlertAt = lastLiveSupportAlertByUser.get(caller.userKey) || 0;
        if (nowTs - prevAlertAt >= 45_000) {
          lastLiveSupportAlertByUser.set(caller.userKey, nowTs);
          broadcastStaffSupportAlert({
            id: `live_${nowTs}_${crypto.randomBytes(3).toString('hex')}`,
            kind: 'live_request',
            ticketId: '',
            ticketNumber: 'LIVE',
            requesterName: caller.userName,
            requesterEmail: caller.email,
            requesterUserKey: caller.userKey,
            category: detectedCategory,
            urgency: detectedUrgency,
            summary: conciseSummary || userMessage.slice(0, 140),
            preview: userMessage.slice(0, 180),
            escalatedToHuman: true,
            createdAt: nowTs,
          });
        }
      }

      res.json({
        ok: true,
        reply,
        visualDiagnosis,
        detectedIssues,
        actionSteps,
        recommendedActions,
        suggestedQuickReplies,
        triage: {
          category: detectedCategory,
          urgency: detectedUrgency,
          accountOrItem: collectedAccountOrItem,
          summary: conciseSummary,
        },
        readyToCreateTicket,
        needsHumanHandoff,
        handoffReason,
        recommendedNextSteps,
        issueResolvedByBot,
        botTurnCount: botTurnCount + 1,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Support assistant request failed.';
      res.status(502).json({
        ok: false,
        error: `AI Support Assistant error: ${detail}. You can retry or log a ticket directly for human staff.`,
      });
    }
  });

  // 1b. GET /api/helpdesk/diagnostics — Live autonomous server & account health check
  app.get(['/api/support/diagnostics', '/api/helpdesk/diagnostics'], async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawEmail = typeof req.query.email === 'string' ? normalizeEmail(req.query.email) : '';
    const userKey = rawEmail ? emailToKey(rawEmail) : '';
    const startedAt = Date.now();
    const checks: Array<{
      id: string;
      label: string;
      status: 'ok' | 'warning' | 'error';
      detail: string;
      fixActionId?: string;
    }> = [];

    const hasGeminiKey = Boolean(String(process.env.GEMINI_API_KEY || '').trim());
    checks.push({
      id: 'ai_engine',
      label: 'AI Vision & Diagnostic Brain',
      status: hasGeminiKey ? 'ok' : 'error',
      detail: hasGeminiKey
        ? 'Gemini 4 multimodal vision & deep-reasoning engine online.'
        : 'Server Gemini API key is not configured.',
    });

    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    checks.push({
      id: 'server_core',
      label: 'Proxy & App Server',
      status: memMb > 1400 ? 'warning' : 'ok',
      detail: `Server responding in ${Math.max(1, Date.now() - startedAt)}ms (uptime ${Math.round(process.uptime())}s).`,
    });

    if (rawEmail && isValidEmail(rawEmail) && isValidDocId(userKey)) {
      const [wlDoc, sanctionDoc, settingsDoc] = await Promise.all([
        fetchFsDoc(`whitelist/${userKey}`),
        fetchFsDoc(`chatSanctions/${userKey}`),
        fetchFsDoc('siteConfig/settings'),
      ]);

      const rawWl: (Record<string, unknown> & { id: string }) | null =
        wlDoc.exists && wlDoc.data ? { ...wlDoc.data, id: wlDoc.id } : null;
      const rawSettings: Record<string, unknown> | null =
        settingsDoc.exists && settingsDoc.data ? { ...settingsDoc.data } : null;
      const overlaid = deps.staffBridge
        ? deps.staffBridge.applyOverlayToAccessCheck({
            email: rawEmail,
            emailKey: userKey,
            whitelist: rawWl,
            user: null,
            copyStrike: null,
            siteSettings: rawSettings,
            announcement: null,
            domainFilters: null,
            spotlight: null,
          })
        : { whitelist: rawWl, siteSettings: rawSettings };

      const isStandaloneStaff = Boolean(
        rawEmail === BOOTSTRAPPED_ADMIN_EMAIL ||
          deps.staffBridge?.isStandaloneStaffEmail?.(rawEmail) ||
          deps.staffBridge?.isStandaloneAdminEmail(rawEmail)
      );
      const effectiveWl: (Record<string, unknown> & { id: string }) | null = overlaid.whitelist;
      const isWhitelisted = Boolean(effectiveWl && effectiveWl.active === true);
      checks.push({
        id: 'account_access',
        label: 'Account & Whitelist Access',
        status: isWhitelisted || isStandaloneStaff ? 'ok' : 'warning',
        detail: isStandaloneStaff
          ? 'Verified staff/admin access active.'
          : isWhitelisted
          ? 'Account is actively whitelisted for full adamx access.'
          : 'Account is not currently active on the whitelist.',
        fixActionId: isWhitelisted || isStandaloneStaff ? undefined : 'resync_access',
      });

      if (sanctionDoc.exists && sanctionDoc.data) {
        const sType = String(sanctionDoc.data.type || '');
        const exp = Number(sanctionDoc.data.expiresAt || 0);
        const active = sType === 'ban' || (sType === 'mute' && (exp === 0 || exp > Date.now()));
        if (active && !isStandaloneStaff) {
          checks.push({
            id: 'chat_sanction',
            label: 'Public Chat Status',
            status: 'warning',
            detail:
              sType === 'ban'
                ? 'Active chat restriction detected. Escalate to human staff to appeal.'
                : 'Temporary chat mute is active on your account.',
          });
        }
      }

      if (overlaid.siteSettings && overlaid.siteSettings.maintenanceMode === true) {
        checks.push({
          id: 'maintenance',
          label: 'Workspace Status',
          status: 'warning',
          detail: String(
            overlaid.siteSettings.maintenanceMessage || 'Workspace maintenance mode is enabled.'
          ).slice(0, 180),
        });
      }
    }

    checks.push({
      id: 'support_queue',
      label: 'Support Ticket Sync',
      status: 'ok',
      detail: `Live ticket engine synced (${ticketsById.size} tracked tickets).`,
    });

    const overallStatus: 'healthy' | 'degraded' | 'issues' = checks.some((c) => c.status === 'error')
      ? 'issues'
      : checks.some((c) => c.status === 'warning')
      ? 'degraded'
      : 'healthy';

    res.json({
      ok: true,
      checkedAt: Date.now(),
      overallStatus,
      checks,
    });
  });

  // 1c. POST /api/helpdesk/test-url — Live Website & Proxy Doctor (SSRF-safe probe + Domain Filter + WAF + Iframe check)
  app.post(['/api/support/test-url', '/api/helpdesk/test-url'], async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
      return;
    }

    const caller = await verifyMemberCaller(
      req,
      String(body.email || ''),
      String(body.username || '')
    );
    if (!caller.ok) {
      res.status(caller.status).json({ ok: false, error: caller.error });
      return;
    }

    let rawUrl = String(body.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Enter a website URL to test (e.g. wikipedia.org).' });
      return;
    }
    if (!/^https?:\/\//i.test(rawUrl)) {
      rawUrl = `https://${rawUrl}`;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ ok: false, error: 'That does not look like a valid website URL.' });
      return;
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      res.status(400).json({ ok: false, error: 'Only http:// and https:// URLs can be tested.' });
      return;
    }

    const host = parsedUrl.hostname.toLowerCase();
    const isPrivateOrLocal =
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '::1' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^0\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
    if (isPrivateOrLocal) {
      res.status(400).json({ ok: false, error: 'Private or local network addresses cannot be probed.' });
      return;
    }

    // 1. Check Admin Domain Filter
    const filterDoc = await fetchFsDoc('siteConfig/domainFilters');
    const blockedDomains = Array.isArray(filterDoc.data?.blockedDomains)
      ? (filterDoc.data.blockedDomains as unknown[]).map((d) => String(d || '').toLowerCase().trim()).filter(Boolean)
      : [];
    const blockedKeywords = Array.isArray(filterDoc.data?.blockedKeywords)
      ? (filterDoc.data.blockedKeywords as unknown[]).map((k) => String(k || '').toLowerCase().trim()).filter(Boolean)
      : [];
    const fullLower = parsedUrl.toString().toLowerCase();
    const matchedDomain = blockedDomains.find((d) => host === d || host.endsWith(`.${d}`));
    const matchedKeyword = blockedKeywords.find((k) => fullLower.includes(k));

    if (matchedDomain || matchedKeyword) {
      res.json({
        ok: true,
        url: parsedUrl.toString(),
        host,
        verdict: 'blocked_by_admin',
        statusCode: 403,
        latencyMs: 0,
        recommendedMode: 'blocked',
        recommendedActionId: 'open_settings',
        explanation: `Blocked by the adamx Admin Domain Filter (${matchedDomain || matchedKeyword}). No proxy mode will bypass an admin-configured block.`,
        checks: [
          { label: 'Admin Domain Filter', status: 'error', detail: `Matched blocked rule: ${matchedDomain || matchedKeyword}` },
        ],
      });
      return;
    }

    // 2. Live timed HTTP probe
    const probeStart = Date.now();
    try {
      const resp = await fetch(parsedUrl.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(7500),
      });
      const latencyMs = Math.max(1, Date.now() - probeStart);
      const xfo = (resp.headers.get('x-frame-options') || '').toLowerCase();
      const csp = (resp.headers.get('content-security-policy') || '').toLowerCase();
      const cfMitigated = (resp.headers.get('cf-mitigated') || '').toLowerCase();
      const contentType = resp.headers.get('content-type') || 'unknown';
      const snippet = (await resp.text().catch(() => '')).slice(0, 2500).toLowerCase();

      const hasWafWall =
        cfMitigated.includes('challenge') ||
        ((resp.status === 403 || resp.status === 503 || resp.status === 429) &&
          (snippet.includes('just a moment') ||
            snippet.includes('cloudflare') ||
            snippet.includes('attention required') ||
            snippet.includes('captcha') ||
            snippet.includes('access denied')));

      const blocksRawIframe =
        xfo.includes('deny') ||
        xfo.includes('sameorigin') ||
        (csp.includes('frame-ancestors') && !csp.includes('frame-ancestors *'));

      const checks: Array<{ label: string; status: 'ok' | 'warning' | 'error'; detail: string }> = [
        {
          label: 'Admin Domain Filter',
          status: 'ok',
          detail: 'Allowed (not restricted by adamx filter).',
        },
        {
          label: 'Upstream Reachability',
          status: resp.ok ? 'ok' : resp.status >= 500 ? 'error' : 'warning',
          detail: `HTTP ${resp.status} in ${latencyMs}ms (${contentType.split(';')[0]}).`,
        },
        {
          label: 'Anti-Bot / Firewall Wall',
          status: hasWafWall ? 'warning' : 'ok',
          detail: hasWafWall
            ? 'Detected Cloudflare / bot-check challenge wall on cloud proxy IPs.'
            : 'No bot-challenge wall detected.',
        },
        {
          label: 'Frame & Proxy Compatibility',
          status: blocksRawIframe ? 'warning' : 'ok',
          detail: blocksRawIframe
            ? 'Site restricts raw iframes (X-Frame-Options / CSP) — adamx proxy header stripping is required.'
            : 'Clean framing headers.',
        },
      ];

      let verdict: 'reachable' | 'waf_challenge' | 'iframe_blocked' | 'unreachable' = 'reachable';
      let recommendedMode: 'direct' | 'sw' | 'w3schools_script' = 'direct';
      let recommendedActionId = 'open_browser';
      let explanation = `${host} responded normally (HTTP ${resp.status} in ${latencyMs}ms). Direct Server proxy mode should load it cleanly.`;

      if (hasWafWall) {
        verdict = 'waf_challenge';
        recommendedMode = 'w3schools_script';
        recommendedActionId = 'reset_proxy_session';
        explanation = `${host} returned a Cloudflare/firewall bot check (HTTP ${resp.status}). Try resetting your proxy session first, switching to Service Worker mode, or using a W3Schools script from the Proxys tab.`;
      } else if (resp.status >= 400) {
        verdict = 'unreachable';
        recommendedMode = 'sw';
        recommendedActionId = 'switch_proxy_sw';
        explanation = `${host} returned HTTP ${resp.status}. Try switching to Service Worker proxy mode or verifying the exact page URL.`;
      } else if (blocksRawIframe) {
        verdict = 'iframe_blocked';
        recommendedMode = 'direct';
        recommendedActionId = 'switch_proxy_direct';
        explanation = `${host} is reachable (HTTP ${resp.status}), and sends iframe-blocking headers. Use adamx Direct Proxy mode (which strips frame-blocking headers automatically).`;
      }

      res.json({
        ok: true,
        url: resp.url || parsedUrl.toString(),
        host,
        verdict,
        statusCode: resp.status,
        latencyMs,
        recommendedMode,
        recommendedActionId,
        explanation,
        checks,
      });
    } catch (err) {
      const latencyMs = Math.max(1, Date.now() - probeStart);
      const msg = err instanceof Error ? err.message : 'Connection failed';
      res.json({
        ok: true,
        url: parsedUrl.toString(),
        host,
        verdict: 'unreachable',
        statusCode: 0,
        latencyMs,
        recommendedMode: 'sw',
        recommendedActionId: 'switch_proxy_sw',
        explanation: `Could not reach ${host} from the proxy server (${msg}). Double-check the domain spelling or try Service Worker mode.`,
        checks: [
          { label: 'Admin Domain Filter', status: 'ok', detail: 'Not blocked by admin filter.' },
          { label: 'Upstream Reachability', status: 'error', detail: `Timed out or refused after ${latencyMs}ms: ${msg}` },
        ],
      });
    }
  });

  // 2. POST /api/support/stream-token & /api/helpdesk/stream-token — Issues short-lived token for verified staff SSE stream
  app.post(['/api/support/stream-token', '/api/helpdesk/stream-token'], async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const staff = await verifyStaffCaller(req);
    if (!staff) {
      res.status(403).json({ ok: false, error: 'Verified Admin or Moderator session required.' });
      return;
    }
    const token = crypto.randomBytes(24).toString('base64url');
    staffStreamTokens.set(token, {
      email: staff.email,
      userKey: emailToKey(staff.email),
      expiresAt: Date.now() + 90_000,
    });
    res.json({ ok: true, streamToken: token });
  });

  // 3. GET /api/support/stream & /api/helpdesk/stream — Live SSE stream scoped strictly to caller's tickets (or all for verified staff)
  app.get(['/api/support/stream', '/api/helpdesk/stream'], async (req: Request, res: Response) => {
    if (sseClients.size >= MAX_SSE_CLIENTS) {
      res.status(503).json({ ok: false, error: 'Too many active support connections.' });
      return;
    }

    const rawEmail = typeof req.query.email === 'string' ? req.query.email : '';
    const streamToken = typeof req.query.streamToken === 'string' ? req.query.streamToken.trim() : '';

    let userKey = '';
    let isStaff = false;

    if (streamToken) {
      const entry = staffStreamTokens.get(streamToken);
      if (entry && entry.expiresAt > Date.now()) {
        staffStreamTokens.delete(streamToken);
        userKey = entry.userKey;
        isStaff = true;
      }
    }

    if (!isStaff) {
      const email = normalizeEmail(rawEmail);
      if (!isValidEmail(email)) {
        res.status(400).json({ ok: false, error: 'Valid email is required for support stream.' });
        return;
      }
      userKey = emailToKey(email);
    }

    await hydrateFromFirestore(false);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const clientId = crypto.randomBytes(8).toString('hex');
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(clientId);
      }
    }, 25_000);

    sseClients.set(clientId, { id: clientId, res, userKey, isStaff, heartbeat });

    const initialPayload = JSON.stringify({
      type: 'support_snapshot',
      tickets: listTicketsForCaller(userKey, isStaff),
      serverNow: Date.now(),
    });
    res.write(`data: ${initialPayload}\n\n`);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(clientId);
    });
  });

  // 3b. GET /api/helpdesk/staff-alerts-stream — Global real-time live support alert stream for all Admins & Moderators
  app.get(
    ['/api/support/staff-alerts-stream', '/api/helpdesk/staff-alerts-stream'],
    async (req: Request, res: Response) => {
      if (staffAlertSubscribers.size >= MAX_SSE_CLIENTS) {
        res.status(503).json({ ok: false, error: 'Too many active staff alert streams.' });
        return;
      }

      const rawEmail = typeof req.query.email === 'string' ? req.query.email : '';
      const streamToken =
        typeof req.query.streamToken === 'string' ? req.query.streamToken.trim() : '';

      let staffEmail = '';
      let staffUserKey = '';
      let allowed = false;

      if (streamToken) {
        const entry = staffStreamTokens.get(streamToken);
        if (entry && entry.expiresAt > Date.now()) {
          staffStreamTokens.delete(streamToken);
          staffEmail = entry.email;
          staffUserKey = entry.userKey;
          allowed = true;
        }
      }

      if (!allowed && rawEmail) {
        const cleanEmail = normalizeEmail(rawEmail);
        if (await isEmailRecognizedAsStaff(cleanEmail)) {
          staffEmail = cleanEmail;
          staffUserKey = emailToKey(cleanEmail);
          allowed = true;
        }
      }

      if (!allowed) {
        res.status(403).json({
          ok: false,
          error: 'Admin or Moderator role required for live support notifications.',
        });
        return;
      }

      await hydrateFromFirestore(false);

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const subId = crypto.randomBytes(8).toString('hex');
      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(heartbeat);
          staffAlertSubscribers.delete(subId);
        }
      }, 25_000);

      staffAlertSubscribers.set(subId, {
        id: subId,
        res,
        email: staffEmail,
        userKey: staffUserKey,
        heartbeat,
      });

      const counts = countOpenSupportTickets();
      try {
        res.write(
          `event: support:staff-ready\ndata: ${JSON.stringify({
            ok: true,
            openCount: counts.openCount,
            escalatedCount: counts.escalatedCount,
            serverNow: Date.now(),
          })}\n\n`
        );
      } catch {
        clearInterval(heartbeat);
        staffAlertSubscribers.delete(subId);
        return;
      }

      req.on('close', () => {
        clearInterval(heartbeat);
        staffAlertSubscribers.delete(subId);
      });
    }
  );

  // 4. GET /api/support/tickets & /api/helpdesk/tickets — Fetch caller's own tickets (or all tickets when scope=all & verified staff)
  app.get(['/api/support/tickets', '/api/helpdesk/tickets'], async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'mine';
    const rawEmail = typeof req.query.email === 'string' ? req.query.email : '';
    const forceRefresh = req.query.refresh === '1';

    if (scope === 'all') {
      const staff = await verifyStaffCaller(req);
      if (!staff) {
        res.status(403).json({
          ok: false,
          error: 'Verified Admin or Moderator session required to view the full support queue.',
        });
        return;
      }
      await hydrateFromFirestore(forceRefresh);
      res.json({
        ok: true,
        tickets: listTicketsForCaller(emailToKey(staff.email), true),
        serverNow: Date.now(),
      });
      return;
    }

    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email)) {
      res.status(400).json({ ok: false, error: 'Valid email is required.' });
      return;
    }
    const userKey = emailToKey(email);

    await hydrateFromFirestore(forceRefresh);
    res.json({
      ok: true,
      tickets: listTicketsForCaller(userKey, false),
      serverNow: Date.now(),
    });
  });

  // 5. POST /api/support/tickets & /api/helpdesk/tickets — Create & persist a new support ticket with full handoff summary & transcript
  app.post(['/api/support/tickets', '/api/helpdesk/tickets'], async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
      return;
    }

    const caller = await verifyMemberCaller(
      req,
      String(body.email || ''),
      String(body.username || '')
    );
    if (!caller.ok) {
      res.status(caller.status).json({ ok: false, error: caller.error });
      return;
    }

    const rawCat = String(body.category || 'other') as SupportCategory;
    const category: SupportCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'other';
    const rawUrg = String(body.urgency || 'normal') as SupportUrgency;
    const urgency: SupportUrgency = VALID_URGENCIES.has(rawUrg) ? rawUrg : 'normal';
    const accountOrItem = String(body.accountOrItem || '').trim().slice(0, 240);
    const summary = String(body.summary || '').trim().slice(0, 800);
    if (summary.length < 3) {
      res.status(400).json({
        ok: false,
        error: 'Please include a short summary of the problem (at least 3 characters).',
      });
      return;
    }

    const escalatedToHuman = Boolean(body.escalatedToHuman);
    const escalationReason = escalatedToHuman
      ? String(body.escalationReason || 'Escalated for human staff review.').trim().slice(0, 300)
      : '';
    const nextSteps =
      String(body.nextSteps || '').trim().slice(0, 500) ||
      defaultNextStepsForTicket('open', urgency, escalatedToHuman, '');

    await hydrateFromFirestore(false);

    const now = Date.now();
    const ticketId = makeTicketId();
    const ticketNumber = allocateTicketNumber();

    const rawTranscript = Array.isArray(body.transcript) ? body.transcript : [];
    const initialMessages: SupportMessageRecord[] = [];
    let msgIdx = 0;
    for (const item of rawTranscript.slice(-20)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const text = String(rec.text || '').trim().slice(0, 1500);
      if (!text) continue;
      const sender = rec.sender === 'bot' ? 'bot' : 'user';
      initialMessages.push({
        id: makeMessageId(msgIdx),
        ticketId,
        senderType: sender,
        senderName: sender === 'bot' ? 'adamx Support Bot' : caller.userName,
        senderRole: sender === 'bot' ? 'Bot' : 'User',
        text,
        createdAt: now + msgIdx,
      });
      msgIdx += 1;
    }

    if (initialMessages.length === 0) {
      initialMessages.push({
        id: makeMessageId(0),
        ticketId,
        senderType: 'user',
        senderName: caller.userName,
        senderRole: 'User',
        text: summary,
        createdAt: now,
      });
      msgIdx = 1;
    }

    initialMessages.push({
      id: makeMessageId(msgIdx),
      ticketId,
      senderType: 'system',
      senderName: 'Support Desk',
      senderRole: 'Bot',
      text: escalatedToHuman
        ? `Ticket ${ticketNumber} logged and escalated to human staff (${urgency.toUpperCase()} priority). Full triage summary attached so you won't need to repeat yourself.`
        : `Ticket ${ticketNumber} logged (${urgency.toUpperCase()} priority). Status: Open. ${nextSteps}`,
      createdAt: now + msgIdx,
    });

    const ticket: SupportTicketRecord = {
      id: ticketId,
      ticketNumber,
      userKey: caller.userKey,
      userName: caller.userName,
      category,
      urgency,
      accountOrItem,
      summary,
      status: 'open',
      escalatedToHuman,
      escalationReason,
      assignedStaffUid: '',
      assignedStaffName: '',
      nextSteps,
      createdAt: now,
      updatedAt: now,
      messages: initialMessages,
    };

    const ticketCommit = await commitFsWrites(
      [buildTicketFirestoreCreateWrite(ticket)],
      caller.firestoreAuthToken
    );
    let savedLocallyOnly = false;
    if (!ticketCommit.ok) {
      // If caller is already verified via staffBridge (offline standalone admin or offline-whitelisted member),
      // persist cleanly to local support store so school sessions never fail while Owner is offline.
      if (caller.isStaff || deps.staffBridge) {
        savedLocallyOnly = true;
      } else {
        res.status(ticketCommit.status === 403 ? 403 : 502).json({
          ok: false,
          error: `Could not save support ticket: ${ticketCommit.detail || 'Firestore write rejected'}`,
        });
        return;
      }
    }

    if (!savedLocallyOnly) {
      const msgWrites = initialMessages.map((m) => buildMessageFirestoreCreateWrite(m));
      if (msgWrites.length > 0) {
        const msgCommit = await commitFsWrites(msgWrites, caller.firestoreAuthToken);
        if (!msgCommit.ok) {
          // Ticket header is saved; preserve initial messages locally too so none are lost
          savedLocallyOnly = true;
          console.warn('Support ticket initial messages write warning:', msgCommit.detail);
        }
      }
    }

    ticketsById.set(ticket.id, ticket);
    if (savedLocallyOnly) {
      markTicketLocalOverride(ticket);
    }
    broadcastTicketEvent('ticket_upserted', ticket);
    broadcastStaffSupportAlert({
      id: `ticket_${ticket.id}_${now}`,
      kind: ticket.escalatedToHuman ? 'human_escalation' : 'new_ticket',
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      requesterName: ticket.userName,
      requesterEmail: caller.email,
      requesterUserKey: ticket.userKey,
      category: ticket.category,
      urgency: ticket.urgency,
      summary: ticket.summary,
      preview: ticket.escalationReason || ticket.summary,
      escalatedToHuman: ticket.escalatedToHuman,
      createdAt: now,
    });

    res.status(201).json({
      ok: true,
      ticket,
      serverNow: Date.now(),
    });
  });

  // 6. POST /api/support/tickets/:ticketId/messages & /api/helpdesk/tickets/:ticketId/messages — Post live reply into a ticket thread
  app.post(['/api/support/tickets/:ticketId/messages', '/api/helpdesk/tickets/:ticketId/messages'], async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ticketId = String(req.params.ticketId || '').trim();
    if (!isValidDocId(ticketId)) {
      res.status(400).json({ ok: false, error: 'Invalid ticket ID.' });
      return;
    }

    const body = parseJsonBody(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
      return;
    }

    const text = String(body.text || '').trim().slice(0, 1500);
    if (!text) {
      res.status(400).json({ ok: false, error: 'Reply message cannot be empty.' });
      return;
    }

    await hydrateFromFirestore(false);
    const ticket = ticketsById.get(ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, error: 'Support ticket not found.' });
      return;
    }

    const staff = await verifyStaffCaller(req);
    let senderType: SupportSenderType = 'user';
    let senderRole: SupportSenderRole = 'User';
    let senderName = '';
    let firestoreAuthToken: string | undefined;

    if (staff) {
      senderType = 'staff';
      senderRole = staff.role;
      senderName = String(body.username || staff.name || staff.email.split('@')[0])
        .trim()
        .slice(0, 120);
      firestoreAuthToken = staff.firestoreAuthToken;
    } else {
      const member = await verifyMemberCaller(
        req,
        String(body.email || ''),
        String(body.username || '')
      );
      if (!member.ok) {
        res.status(member.status).json({ ok: false, error: member.error });
        return;
      }
      if (member.userKey !== ticket.userKey) {
        res.status(403).json({
          ok: false,
          error: 'You can only reply to your own support tickets.',
        });
        return;
      }
      if (ticket.status === 'resolved') {
        res.status(400).json({
          ok: false,
          error: 'This ticket is resolved. Open a new support check-in if you need more help.',
        });
        return;
      }
      senderType = 'user';
      senderRole = 'User';
      senderName = member.userName;
      firestoreAuthToken = member.firestoreAuthToken;
    }

    const now = Date.now();
    const message: SupportMessageRecord = {
      id: makeMessageId(0),
      ticketId,
      senderType,
      senderName,
      senderRole,
      text,
      createdAt: now,
    };

    const writes: unknown[] = [buildMessageFirestoreCreateWrite(message)];

    // If a verified staff member replies to an open ticket, automatically move it to in_progress & assign them
    let autoClaimed = false;
    if (staff && ticket.status === 'open') {
      autoClaimed = true;
      const nextAssignedUid = ticket.assignedStaffUid || staff.uid;
      const nextAssignedName = ticket.assignedStaffName || senderName;
      const nextSteps = defaultNextStepsForTicket(
        'in_progress',
        ticket.urgency,
        ticket.escalatedToHuman,
        nextAssignedName
      );
      writes.push({
        update: {
          name: `${firestoreDocNamePrefix}/supportTickets/${ticket.id}`,
          fields: {
            status: { stringValue: 'in_progress' },
            assignedStaffUid: { stringValue: nextAssignedUid },
            assignedStaffName: { stringValue: nextAssignedName },
            nextSteps: { stringValue: nextSteps },
          },
        },
        updateMask: {
          fieldPaths: ['status', 'assignedStaffUid', 'assignedStaffName', 'nextSteps'],
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: true },
      });
    }

    let persistLocally = false;
    if (!staff || firestoreAuthToken) {
      const commit = await commitFsWrites(writes, firestoreAuthToken);
      if (!commit.ok) {
        if (localOverrideTickets.has(ticket.id) || staff || deps.staffBridge) {
          persistLocally = true;
        } else {
          res.status(commit.status === 403 ? 403 : 502).json({
            ok: false,
            error: `Could not send reply: ${commit.detail || 'Firestore write rejected'}`,
          });
          return;
        }
      }
    } else {
      persistLocally = true;
    }

    ticket.messages = sortSupportMessages([...ticket.messages, message]).slice(
      -MAX_MESSAGES_PER_TICKET
    );
    ticket.updatedAt = now;
    if (autoClaimed && staff) {
      ticket.status = 'in_progress';
      ticket.assignedStaffUid = ticket.assignedStaffUid || staff.uid;
      ticket.assignedStaffName = ticket.assignedStaffName || senderName;
      ticket.nextSteps = defaultNextStepsForTicket(
        'in_progress',
        ticket.urgency,
        ticket.escalatedToHuman,
        ticket.assignedStaffName
      );
    }

    if (persistLocally || localOverrideTickets.has(ticket.id)) {
      markTicketLocalOverride(ticket);
    }

    broadcastTicketEvent('ticket_upserted', ticket);
    if (!staff) {
      broadcastStaffSupportAlert({
        id: `reply_${message.id}`,
        kind: 'member_reply',
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        requesterName: senderName || ticket.userName,
        requesterEmail: String(body.email || ''),
        requesterUserKey: ticket.userKey,
        category: ticket.category,
        urgency: ticket.urgency,
        summary: ticket.summary,
        preview: text.slice(0, 180),
        escalatedToHuman: ticket.escalatedToHuman,
        createdAt: now,
      });
    }
    res.status(201).json({
      ok: true,
      message,
      ticket,
      serverNow: Date.now(),
    });
  });

  // 7. PATCH /api/support/tickets/:ticketId & /api/helpdesk/tickets/:ticketId — Update status / claim / escalate / resolve
  app.patch(['/api/support/tickets/:ticketId', '/api/helpdesk/tickets/:ticketId'], async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ticketId = String(req.params.ticketId || '').trim();
    if (!isValidDocId(ticketId)) {
      res.status(400).json({ ok: false, error: 'Invalid ticket ID.' });
      return;
    }

    const body = parseJsonBody(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
      return;
    }

    await hydrateFromFirestore(false);
    const ticket = ticketsById.get(ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, error: 'Support ticket not found.' });
      return;
    }

    const staff = await verifyStaffCaller(req);
    const now = Date.now();

    if (staff) {
      const staffAction = String(body.action || '');
      const requestedStatus =
        staffAction === 'resolve'
          ? 'resolved'
          : VALID_STATUSES.has(String(body.status || '') as SupportTicketStatus)
          ? (String(body.status) as SupportTicketStatus)
          : ticket.status;
      const nextStatus: SupportTicketStatus = requestedStatus;
      const nextUrgency: SupportUrgency = VALID_URGENCIES.has(
        String(body.urgency || '') as SupportUrgency
      )
        ? (String(body.urgency) as SupportUrgency)
        : ticket.urgency;
      const nextEscalated =
        staffAction === 'escalate'
          ? true
          : typeof body.escalatedToHuman === 'boolean'
          ? body.escalatedToHuman
          : ticket.escalatedToHuman;
      const nextEscalationReason =
        typeof body.escalationReason === 'string'
          ? body.escalationReason.trim().slice(0, 300)
          : ticket.escalationReason;
      const claimByStaff = Boolean(body.claim) || (nextStatus === 'in_progress' && !ticket.assignedStaffName);
      const staffDisplayName = String(body.actorName || staff.name || staff.email.split('@')[0])
        .trim()
        .slice(0, 120);
      const nextAssignedUid = claimByStaff ? staff.uid : ticket.assignedStaffUid;
      const nextAssignedName = claimByStaff ? staffDisplayName : ticket.assignedStaffName;
      const customNextSteps =
        typeof body.nextSteps === 'string' ? body.nextSteps.trim().slice(0, 500) : '';
      const nextSteps =
        customNextSteps ||
        defaultNextStepsForTicket(nextStatus, nextUrgency, nextEscalated, nextAssignedName);

      const writes: unknown[] = [
        {
          update: {
            name: `${firestoreDocNamePrefix}/supportTickets/${ticket.id}`,
            fields: {
              status: { stringValue: nextStatus },
              urgency: { stringValue: nextUrgency },
              escalatedToHuman: { booleanValue: nextEscalated },
              escalationReason: { stringValue: nextEscalationReason },
              assignedStaffUid: { stringValue: nextAssignedUid },
              assignedStaffName: { stringValue: nextAssignedName },
              nextSteps: { stringValue: nextSteps },
            },
          },
          updateMask: {
            fieldPaths: [
              'status',
              'urgency',
              'escalatedToHuman',
              'escalationReason',
              'assignedStaffUid',
              'assignedStaffName',
              'nextSteps',
            ],
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: true },
        },
      ];

      let timelineMsg: SupportMessageRecord | null = null;
      if (nextStatus !== ticket.status || (claimByStaff && nextAssignedName !== ticket.assignedStaffName)) {
        const statusLabel =
          nextStatus === 'in_progress'
            ? 'In Progress'
            : nextStatus === 'resolved'
            ? 'Resolved'
            : 'Open';
        const noteText =
          nextStatus === 'resolved'
            ? `${staffDisplayName} (${staff.role}) marked this ticket as Resolved.${customNextSteps ? ` Note: ${customNextSteps}` : ''}`
            : nextStatus === 'in_progress'
            ? `${staffDisplayName} (${staff.role}) claimed this ticket and set status to In Progress.`
            : `${staffDisplayName} (${staff.role}) updated ticket status to ${statusLabel}.`;
        timelineMsg = {
          id: makeMessageId(0),
          ticketId: ticket.id,
          senderType: 'system',
          senderName: 'Support Desk',
          senderRole: staff.role,
          text: noteText.slice(0, 1500),
          createdAt: now,
        };
        writes.push(buildMessageFirestoreCreateWrite(timelineMsg));
      }

      let persistLocally = false;
      if (staff.firestoreAuthToken) {
        const commit = await commitFsWrites(writes, staff.firestoreAuthToken);
        if (!commit.ok) {
          if (localOverrideTickets.has(ticket.id)) {
            persistLocally = true;
          } else {
            res.status(commit.status === 403 ? 403 : 502).json({
              ok: false,
              error: `Could not update ticket: ${commit.detail || 'Firestore write rejected'}`,
            });
            return;
          }
        }
      } else {
        persistLocally = true;
      }

      ticket.status = nextStatus;
      ticket.urgency = nextUrgency;
      ticket.escalatedToHuman = nextEscalated;
      ticket.escalationReason = nextEscalationReason;
      ticket.assignedStaffUid = nextAssignedUid;
      ticket.assignedStaffName = nextAssignedName;
      ticket.nextSteps = nextSteps;
      ticket.updatedAt = now;
      if (timelineMsg) {
        ticket.messages = sortSupportMessages([...ticket.messages, timelineMsg]).slice(
          -MAX_MESSAGES_PER_TICKET
        );
      }

      if (persistLocally || localOverrideTickets.has(ticket.id)) {
        markTicketLocalOverride(ticket);
      }

      broadcastTicketEvent('ticket_upserted', ticket);
      res.json({ ok: true, ticket, serverNow: Date.now() });
      return;
    }

    // Non-staff ticket owner actions: escalate to human OR mark own ticket resolved (never when already resolved)
    const member = await verifyMemberCaller(
      req,
      String(body.email || ''),
      String(body.username || '')
    );
    if (!member.ok) {
      res.status(member.status).json({ ok: false, error: member.error });
      return;
    }
    if (member.userKey !== ticket.userKey) {
      res.status(403).json({ ok: false, error: 'You can only update your own tickets.' });
      return;
    }
    if (ticket.status === 'resolved') {
      res.status(400).json({ ok: false, error: 'Resolved tickets cannot be modified by members.' });
      return;
    }

    const action = String(body.action || '');
    if (action === 'escalate') {
      const reason =
        String(body.escalationReason || 'Member requested human staff handoff.')
          .trim()
          .slice(0, 300) || 'Member requested human staff handoff.';
      const nextSteps = defaultNextStepsForTicket(
        ticket.status,
        ticket.urgency,
        true,
        ticket.assignedStaffName
      );
      const timelineMsg: SupportMessageRecord = {
        id: makeMessageId(0),
        ticketId: ticket.id,
        senderType: 'system',
        senderName: 'Support Desk',
        senderRole: 'Bot',
        text: `${member.userName} escalated this ticket to a human Admin/Moderator. Reason: ${reason}`,
        createdAt: now,
      };
      const commit = await commitFsWrites(
        [
          {
            update: {
              name: `${firestoreDocNamePrefix}/supportTickets/${ticket.id}`,
              fields: {
                escalatedToHuman: { booleanValue: true },
                escalationReason: { stringValue: reason },
                nextSteps: { stringValue: nextSteps },
              },
            },
            updateMask: {
              fieldPaths: ['escalatedToHuman', 'escalationReason', 'nextSteps'],
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: true },
          },
          buildMessageFirestoreCreateWrite(timelineMsg),
        ],
        member.firestoreAuthToken
      );
      let persistLocally = false;
      if (!commit.ok) {
        if (localOverrideTickets.has(ticket.id) || deps.staffBridge) {
          persistLocally = true;
        } else {
          res.status(commit.status === 403 ? 403 : 502).json({
            ok: false,
            error: `Could not escalate ticket: ${commit.detail || 'Firestore write rejected'}`,
          });
          return;
        }
      }

      ticket.escalatedToHuman = true;
      ticket.escalationReason = reason;
      ticket.nextSteps = nextSteps;
      ticket.updatedAt = now;
      ticket.messages = sortSupportMessages([...ticket.messages, timelineMsg]).slice(
        -MAX_MESSAGES_PER_TICKET
      );
      if (persistLocally || localOverrideTickets.has(ticket.id)) {
        markTicketLocalOverride(ticket);
      }
      broadcastTicketEvent('ticket_upserted', ticket);
      broadcastStaffSupportAlert({
        id: `esc_${ticket.id}_${now}`,
        kind: 'human_escalation',
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        requesterName: member.userName || ticket.userName,
        requesterEmail: member.email,
        requesterUserKey: ticket.userKey,
        category: ticket.category,
        urgency: ticket.urgency,
        summary: ticket.summary,
        preview: reason,
        escalatedToHuman: true,
        createdAt: now,
      });
      res.json({ ok: true, ticket, serverNow: Date.now() });
      return;
    }

    if (action === 'resolve') {
      const nextSteps = defaultNextStepsForTicket(
        'resolved',
        ticket.urgency,
        ticket.escalatedToHuman,
        ticket.assignedStaffName
      );
      const timelineMsg: SupportMessageRecord = {
        id: makeMessageId(0),
        ticketId: ticket.id,
        senderType: 'system',
        senderName: 'Support Desk',
        senderRole: 'Bot',
        text: `${member.userName} marked this ticket as Resolved.`,
        createdAt: now,
      };
      const commit = await commitFsWrites(
        [
          {
            update: {
              name: `${firestoreDocNamePrefix}/supportTickets/${ticket.id}`,
              fields: {
                status: { stringValue: 'resolved' },
                nextSteps: { stringValue: nextSteps },
              },
            },
            updateMask: { fieldPaths: ['status', 'nextSteps'] },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: true },
          },
          buildMessageFirestoreCreateWrite(timelineMsg),
        ],
        member.firestoreAuthToken
      );
      let persistLocally = false;
      if (!commit.ok) {
        if (localOverrideTickets.has(ticket.id) || deps.staffBridge) {
          persistLocally = true;
        } else {
          res.status(commit.status === 403 ? 403 : 502).json({
            ok: false,
            error: `Could not resolve ticket: ${commit.detail || 'Firestore write rejected'}`,
          });
          return;
        }
      }

      ticket.status = 'resolved';
      ticket.nextSteps = nextSteps;
      ticket.updatedAt = now;
      ticket.messages = sortSupportMessages([...ticket.messages, timelineMsg]).slice(
        -MAX_MESSAGES_PER_TICKET
      );
      if (persistLocally || localOverrideTickets.has(ticket.id)) {
        markTicketLocalOverride(ticket);
      }
      broadcastTicketEvent('ticket_upserted', ticket);
      res.json({ ok: true, ticket, serverNow: Date.now() });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unsupported ticket update action.' });
  });

  // 8. DELETE /api/support/tickets/:ticketId & /api/helpdesk/tickets/:ticketId — Staff-only cleanup of spam/duplicate tickets
  app.delete(['/api/support/tickets/:ticketId', '/api/helpdesk/tickets/:ticketId'], async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ticketId = String(req.params.ticketId || '').trim();
    if (!isValidDocId(ticketId)) {
      res.status(400).json({ ok: false, error: 'Invalid ticket ID.' });
      return;
    }
    const staff = await verifyStaffCaller(req);
    if (!staff) {
      res.status(403).json({ ok: false, error: 'Verified Admin or Moderator session required.' });
      return;
    }

    await hydrateFromFirestore(false);
    const ticket = ticketsById.get(ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, error: 'Ticket not found.' });
      return;
    }

    const writes: unknown[] = ticket.messages.map((m) => ({
      delete: `${firestoreDocNamePrefix}/supportTickets/${ticketId}/messages/${m.id}`,
    }));
    writes.push({
      delete: `${firestoreDocNamePrefix}/supportTickets/${ticketId}`,
    });

    if (staff.firestoreAuthToken) {
      const commit = await commitFsWrites(writes, staff.firestoreAuthToken);
      if (!commit.ok && !localOverrideTickets.has(ticketId)) {
        res.status(commit.status === 403 ? 403 : 502).json({
          ok: false,
          error: `Could not delete ticket: ${commit.detail || 'Firestore delete rejected'}`,
        });
        return;
      }
    }

    if (!staff.firestoreAuthToken) {
      localDeletedTicketIds.add(ticketId);
    }
    localOverrideTickets.delete(ticketId);
    persistLocalSupportState();
    ticketsById.delete(ticketId);
    broadcastTicketEvent('ticket_deleted', { id: ticketId, userKey: ticket.userKey });
    res.json({ ok: true, deletedId: ticketId });
  });
}
