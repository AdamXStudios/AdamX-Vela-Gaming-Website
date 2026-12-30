import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import {
  extractAuthTokenFromRequest,
  verifyFirebaseIdToken,
} from './firebaseAuthServer.ts';

const BOOTSTRAPPED_ADMIN_EMAIL = 'adamfavipad@gmail.com';
export const OWNER_EMAILS = [
  'adamfavipad@gmail.com',
  '516749@bsd48.org',
] as const;
const OWNER_EMAIL_SET = new Set<string>(OWNER_EMAILS);
const OWNER_KEY_SET = new Set<string>(
  OWNER_EMAILS.map((e) => e.replace(/[^a-z0-9]/g, '_'))
);

export function isOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  return OWNER_EMAIL_SET.has(String(email).trim().toLowerCase());
}

export function isOwnerKey(key?: string | null): boolean {
  if (!key) return false;
  return OWNER_KEY_SET.has(String(key).trim().toLowerCase());
}

export const STANDALONE_ADMIN_EMAILS = [
  '516749@bsd48.org',
  '504758@bsd48.org',
  '520624@bsd48.org',
  '501031@bsd48.org',
  '523161@bsd48.org',
  '500152@bsd48.org',
  '500705@bsd48.org',
] as const;
export const STANDALONE_MOD_EMAILS = [
  '500286@bsd48.org',
] as const;
export const PRE_WHITELISTED_EMAILS = [
  'nemanamil5@gmail.com',
  '501494@bsd48.org',
  '500705@bsd48.org',
  'testing@gmail.com',
  '501359@bsd48.org',
] as const;
const STANDALONE_ADMIN_EMAIL_SET = new Set<string>(STANDALONE_ADMIN_EMAILS);
const STANDALONE_ADMIN_KEY_SET = new Set<string>(
  STANDALONE_ADMIN_EMAILS.map((e) => e.replace(/[^a-z0-9]/g, '_'))
);
const STANDALONE_MOD_EMAIL_SET = new Set<string>(STANDALONE_MOD_EMAILS);
const STANDALONE_MOD_KEY_SET = new Set<string>(
  STANDALONE_MOD_EMAILS.map((e) => e.replace(/[^a-z0-9]/g, '_'))
);
const PRE_WHITELISTED_EMAIL_SET = new Set<string>(PRE_WHITELISTED_EMAILS);
const PRE_WHITELISTED_KEY_SET = new Set<string>(
  PRE_WHITELISTED_EMAILS.map((e) => e.replace(/[^a-z0-9]/g, '_'))
);

export function isStandaloneAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return STANDALONE_ADMIN_EMAIL_SET.has(String(email).trim().toLowerCase());
}

export function isStandaloneModEmail(email?: string | null): boolean {
  if (!email) return false;
  return STANDALONE_MOD_EMAIL_SET.has(String(email).trim().toLowerCase());
}

export function isStandaloneStaffEmail(email?: string | null): boolean {
  return isStandaloneAdminEmail(email) || isStandaloneModEmail(email);
}

export function getStandaloneStaffRole(email?: string | null, key?: string | null): StaffRole | null {
  if (isStandaloneAdminEmail(email) || (key && STANDALONE_ADMIN_KEY_SET.has(key))) {
    return 'admin';
  }
  if (isStandaloneModEmail(email) || (key && STANDALONE_MOD_KEY_SET.has(key))) {
    return 'moderator';
  }
  return null;
}

const TOKEN_PREFIX = 'dlg.';
const STAFF_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30-day rolling token, auto-renewed until Owner unverifies
const PENDING_REQUEST_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Signing key strictly in memory (uses env secret when configured, random 256-bit fallback otherwise)
const SESSION_SIGNING_KEY = process.env.STAFF_SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.STAFF_SESSION_SECRET).digest()
  : crypto.randomBytes(32);

export type StaffRole = 'admin' | 'moderator';

export interface VerifiedDelegatedStaff {
  verified: true;
  delegated: true;
  standalone?: boolean;
  uid: string;
  email: string;
  role: 'Admin' | 'Mod';
  rawRole: StaffRole;
  verifiedBy: string;
  relayToken: string;
  relayActorUid: string;
  relayActorEmail: string;
}

export interface AccessCheckOverlayInput {
  email: string;
  emailKey: string;
  whitelist: (Record<string, unknown> & { id: string }) | null;
  user: (Record<string, unknown> & { id: string }) | null;
  copyStrike: (Record<string, unknown> & { id: string }) | null;
  siteSettings: Record<string, unknown> | null;
  announcement: Record<string, unknown> | null;
  domainFilters: Record<string, unknown> | null;
  spotlight: Record<string, unknown> | null;
}

export interface StaffVerificationBridge {
  verifyDelegatedToken: (token: string) => VerifiedDelegatedStaff | null;
  revokeUser: (email: string) => void;
  recordUserSnapshot: (
    userDoc: (Record<string, unknown> & { id: string }) | null,
    whitelistDoc?: (Record<string, unknown> & { id: string }) | null,
    copyStrikeDoc?: (Record<string, unknown> & { id: string }) | null
  ) => void;
  applyOverlayToAccessCheck: (input: AccessCheckOverlayInput) => AccessCheckOverlayInput;
  isStandaloneAdminEmail: (email?: string | null) => boolean;
  isStandaloneModEmail?: (email?: string | null) => boolean;
  isStandaloneStaffEmail?: (email?: string | null) => boolean;
}

interface OwnerRelayLease {
  idToken: string;
  uid: string;
  email: string;
  expiresAt: number;
  updatedAt: number;
}

interface OwnerGrantRecord {
  email: string;
  emailKey: string;
  role: StaffRole;
  verifiedBy: string;
  verifiedAt: number;
  codeHash: string | null;
  codeSalt: string | null;
  activeSessions: number;
}

interface PendingVerifyRequest {
  id: string;
  email: string;
  emailKey: string;
  displayName: string;
  role: StaffRole;
  pairingCode: string;
  claimSecretHash: string;
  status: 'pending' | 'approved' | 'denied';
  createdAt: number;
  expiresAt: number;
  approvedToken?: string;
  approvedBy?: string;
  approvedRole?: StaffRole;
  approvedExpiresAt?: number;
}

interface FailedAttemptBucket {
  count: number;
  resetAt: number;
}

export interface StaffServerDeps {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  isQuotaDegraded?: () => boolean;
}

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
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

function generateStaffCode(): string {
  const bytes = crypto.randomBytes(16);
  const chars: string[] = [];
  for (let i = 0; i < 16; i++) {
    chars.push(CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]);
  }
  return `ADMX-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

function normalizeStaffCode(code: string): string {
  return String(code || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

function generatePairingCode(): string {
  const num = crypto.randomInt(100000, 1000000);
  const s = String(num);
  return `${s.slice(0, 3)}-${s.slice(3)}`;
}

function hashSecret(secret: string, saltHex: string): string {
  return crypto.scryptSync(secret, saltHex, 32).toString('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  try {
    const a = Buffer.from(aHex, 'hex');
    const b = Buffer.from(bHex, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function signDelegatedToken(payload: {
  email: string;
  emailKey: string;
  role: StaffRole;
  verifiedBy: string;
  iat: number;
  exp: number;
}): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  return `${TOKEN_PREFIX}${encoded}.${sig}`;
}

function decodeAndVerifyDelegatedToken(token: string): {
  email: string;
  emailKey: string;
  role: StaffRole;
  verifiedBy: string;
  iat: number;
  exp: number;
} | null {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const body = token.slice(TOKEN_PREFIX.length);
  const dot = body.indexOf('.');
  if (dot <= 0) return null;
  const encoded = body.slice(0, dot);
  const providedSig = body.slice(dot + 1);
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(providedSig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf-8')
    ) as Record<string, unknown>;
    const email = normalizeEmail(String(parsed.email || ''));
    const emailKey = String(parsed.emailKey || '');
    const role = parsed.role === 'admin' ? 'admin' : parsed.role === 'moderator' ? 'moderator' : null;
    const verifiedBy = normalizeEmail(String(parsed.verifiedBy || ''));
    const iat = Number(parsed.iat || 0);
    const exp = Number(parsed.exp || 0);
    if (!email || !emailKey || !role || !verifiedBy || !iat || !exp) return null;
    if (Date.now() > exp) return null;
    return { email, emailKey, role, verifiedBy, iat, exp };
  } catch {
    return null;
  }
}

// --- Firestore REST Value Codecs ---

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

function encodeFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function encodeFields(obj: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = encodeFirestoreValue(v);
  }
  return fields;
}

export function attachStaffVerificationServer(
  app: Express,
  deps: StaffServerDeps
): StaffVerificationBridge {
  const restBase = deps.projectId
    ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(deps.projectId)}/databases/${encodeURIComponent(deps.databaseId)}/documents`
    : '';
  const docNamePrefix = deps.projectId
    ? `projects/${deps.projectId}/databases/${deps.databaseId}/documents`
    : '';
  const commitUrl = restBase ? `${restBase}:commit` : '';

  // Server-memory-only owner Firestore relay lease (never persisted to disk, never returned to clients)
  let ownerLease: OwnerRelayLease | null = null;

  // Delegated staff grants, revocations, live verification requests, and brute-force rate limits
  const grants = new Map<string, OwnerGrantRecord>();
  const revokedBefore = new Map<string, number>();
  const pendingRequests = new Map<string, PendingVerifyRequest>();
  const failedCodeAttempts = new Map<string, FailedAttemptBucket>();

  // Server-private disk persistence for non-secret operational admin mirror & offline mutation queue.
  // NEVER persists ownerLease, idToken, staffToken, codeHash, or codeSalt!
  const ADMIN_STATE_FILE = path.join(process.cwd(), '.adamx-admin-state.json');

  // Defense-in-depth: block any direct HTTP request for the server-private state file in dev & prod
  app.use((req: Request, res: Response, next) => {
    if (req.path.toLowerCase().includes('.adamx-admin-state')) {
      res.status(404).end();
      return;
    }
    next();
  });

  interface TimestampedDoc {
    data: Record<string, unknown> & { id: string };
    updatedAt: number;
  }

  interface TimestampedSingleton {
    data: Record<string, unknown>;
    updatedAt: number;
  }

  interface PendingFirestoreOp {
    id: string;
    action: string;
    params: Record<string, unknown>;
    actorEmail: string;
    actorRole: StaffRole;
    createdAt: number;
  }

  const COPY_STRIKE_PLEDGE_PHRASE = 'I DELETED THE SCRIPT';
  const DEFAULT_COPY_STRIKE_TASKS = [
    {
      id: 'delete_script',
      label: 'Delete the copied about:blank script, HTML file, or bookmarklet everywhere you saved or posted it.',
      required: true,
    },
    {
      id: 'unsend_shared',
      label: 'Unsend or remove any messages, Docs, or links where you shared the script without permission.',
      required: true,
    },
    {
      id: 'notify_recipients',
      label: 'Tell everyone you shared the script with to delete their copy right away.',
      required: true,
    },
    {
      id: 'accept_terms',
      label: 'Agree to the adamx Terms of Copying: never share about:blank scripts, cloak links, or private URLs without Owner permission.',
      required: true,
    },
  ];

  function sanitizeCopyStrikeTasks(
    raw: unknown
  ): Array<{ id: string; label: string; required: boolean }> {
    if (!Array.isArray(raw) || raw.length === 0) {
      return DEFAULT_COPY_STRIKE_TASKS.map((t) => ({ ...t }));
    }
    const seen = new Set<string>();
    const out: Array<{ id: string; label: string; required: boolean }> = [];
    for (let i = 0; i < raw.length && out.length < 8; i++) {
      const item = raw[i];
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawId = String(obj.id || `task_${i + 1}`)
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 32);
      const id = rawId || `task_${i + 1}`;
      if (seen.has(id)) continue;
      const label = String(obj.label || '').trim().slice(0, 200);
      if (!label) continue;
      seen.add(id);
      out.push({ id, label, required: obj.required !== false });
    }
    return out.length > 0 ? out : DEFAULT_COPY_STRIKE_TASKS.map((t) => ({ ...t }));
  }

  function sanitizeViolationType(raw: unknown): string {
    const v = String(raw || '').trim();
    if (
      v === 'about_blank_script' ||
      v === 'cloak_bookmarklet' ||
      v === 'private_link_share' ||
      v === 'custom_copy_violation'
    ) {
      return v;
    }
    return 'about_blank_script';
  }

  const overrides = {
    users: new Map<string, TimestampedDoc>(),
    deletedUserKeys: new Map<string, number>(),
    whitelist: new Map<string, TimestampedDoc>(),
    deletedWhitelistKeys: new Map<string, number>(),
    appeals: new Map<string, TimestampedDoc>(),
    deletedAppealIds: new Map<string, number>(),
    copyStrikes: new Map<string, TimestampedDoc>(),
    deletedCopyStrikeKeys: new Map<string, number>(),
    updates: new Map<string, TimestampedDoc>(),
    deletedUpdateIds: new Map<string, number>(),
    announcement: null as TimestampedSingleton | null,
    siteSettings: null as TimestampedSingleton | null,
    domainFilters: null as TimestampedSingleton | null,
    spotlight: null as TimestampedSingleton | null,
  };

  let pendingFirestoreOps: PendingFirestoreOp[] = [];
  let persistStateTimer: ReturnType<typeof setTimeout> | null = null;
  let isFlushingPendingOps = false;
  let standaloneSyncDoneForLease = false;

  // Authoritative live server mirror for delegated Admin Panels (fed by Owner onSnapshot, Firestore REST, standalone admin mutations, and live user presence)
  const liveMirror = {
    users: new Map<string, Record<string, unknown> & { id: string }>(),
    whitelist: new Map<string, Record<string, unknown> & { id: string }>(),
    appeals: new Map<string, Record<string, unknown> & { id: string }>(),
    copyStrikes: new Map<string, Record<string, unknown> & { id: string }>(),
    auditLogs: [] as Array<Record<string, unknown> & { id: string }>,
    updates: [] as Array<Record<string, unknown> & { id: string }>,
    announcement: null as Record<string, unknown> | null,
    siteSettings: null as Record<string, unknown> | null,
    domainFilters: null as Record<string, unknown> | null,
    spotlight: null as Record<string, unknown> | null,
    lastOwnerSyncAt: 0,
    lastFirestoreSyncAt: 0,
    updatedAt: 0,
  };

  interface SseStaffClient {
    emailKey: string;
    email: string;
    role: StaffRole;
    verifiedBy: string;
    res: Response;
  }
  const sseClients = new Set<SseStaffClient>();
  let sseBroadcastTimer: ReturnType<typeof setTimeout> | null = null;

  function toNum(val: unknown): number {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string') {
      const parsed = Date.parse(val);
      if (Number.isFinite(parsed)) return parsed;
      const n = Number(val);
      if (Number.isFinite(n)) return n;
    }
    return 0;
  }

  function getAllStandaloneStaffEntries(): Array<{ email: string; role: StaffRole; label: string }> {
    return [
      ...STANDALONE_ADMIN_EMAILS.map((email) => ({
        email,
        role: 'admin' as StaffRole,
        label: 'Standalone Admin',
      })),
      ...STANDALONE_MOD_EMAILS.map((email) => ({
        email,
        role: 'moderator' as StaffRole,
        label: 'Standalone Moderator',
      })),
    ];
  }

  function ensureStandaloneAdminGrants(): void {
    const now = Date.now();
    for (const { email, role } of getAllStandaloneStaffEntries()) {
      const key = emailToKey(email);
      const prev = grants.get(key);
      grants.set(key, {
        email,
        emailKey: key,
        role,
        verifiedBy: BOOTSTRAPPED_ADMIN_EMAIL,
        verifiedAt: prev?.verifiedAt || now,
        codeHash: prev?.codeHash || null,
        codeSalt: prev?.codeSalt || null,
        activeSessions: Math.max(prev?.activeSessions || 0, 1),
      });
      revokedBefore.delete(key);
    }
  }

  function ensureStandaloneAdminState(): void {
    const now = Date.now();
    const emptyBans = {
      search: false,
      games: false,
      apps: false,
      history: false,
      settings: false,
      full: false,
    };
    for (const { email, role, label } of getAllStandaloneStaffEntries()) {
      const key = emailToKey(email);
      const ownerAccount = isOwnerEmail(email) || isOwnerKey(key);
      const existingUser = liveMirror.users.get(key);
      const userDeletedAt = overrides.deletedUserKeys.get(key) || 0;
      const userOverride = overrides.users.get(key);
      if (ownerAccount || userDeletedAt === 0 || (userOverride && userOverride.updatedAt >= userDeletedAt)) {
        const effectiveRole = ownerAccount
          ? role
          : (existingUser?.role === 'admin' || existingUser?.role === 'moderator' || existingUser?.role === 'viewer'
              ? existingUser.role
              : role);
        const existingBans =
          existingUser?.bans && typeof existingUser.bans === 'object'
            ? existingUser.bans
            : emptyBans;
        liveMirror.users.set(key, {
          uid: key,
          displayName: email.split('@')[0],
          online: false,
          currentSection: 'browser',
          lastActivity: label,
          lastActiveAt: 0,
          joinedAt: now,
          ...(existingUser || {}),
          id: key,
          email,
          role: effectiveRole,
          whitelisted: ownerAccount ? true : (existingUser?.whitelisted ?? true),
          bans: ownerAccount ? emptyBans : existingBans,
          banReason: ownerAccount ? '' : String(existingUser?.banReason || ''),
          banExpiresAt: ownerAccount ? 0 : toNum(existingUser?.banExpiresAt),
        });
      }

      const wlDeletedAt = overrides.deletedWhitelistKeys.get(key) || 0;
      const wlOverride = overrides.whitelist.get(key);
      if (ownerAccount || wlDeletedAt === 0 || (wlOverride && wlOverride.updatedAt >= wlDeletedAt)) {
        const existingWl = liveMirror.whitelist.get(key);
        liveMirror.whitelist.set(key, {
          email,
          displayName:
            String(existingWl?.displayName || existingUser?.displayName || '').trim() ||
            email.split('@')[0],
          note: String(existingWl?.note || label),
          addedBy: BOOTSTRAPPED_ADMIN_EMAIL,
          addedByEmail: BOOTSTRAPPED_ADMIN_EMAIL,
          createdAt: toNum(existingWl?.createdAt) || now,
          ...(existingWl || {}),
          id: key,
          active: ownerAccount ? true : (existingWl?.active ?? true),
          updatedAt: Math.max(toNum(existingWl?.updatedAt), now),
        });
      }
    }

    for (const email of PRE_WHITELISTED_EMAILS) {
      const key = emailToKey(email);
      if ((overrides.deletedWhitelistKeys.get(key) || 0) > 0) continue;
      const existingWl = liveMirror.whitelist.get(key);
      if (!existingWl) {
        liveMirror.whitelist.set(key, {
          id: key,
          email,
          displayName: email.split('@')[0],
          note: 'Whitelisted by Owner',
          addedBy: BOOTSTRAPPED_ADMIN_EMAIL,
          addedByEmail: BOOTSTRAPPED_ADMIN_EMAIL,
          active: true,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }

  function applyOverridesToMirror(): void {
    for (const [key, deletedAt] of overrides.deletedUserKeys.entries()) {
      if (isOwnerKey(key)) continue;
      const existing = liveMirror.users.get(key);
      if (existing && deletedAt >= toNum(existing.updatedAt)) {
        liveMirror.users.delete(key);
      }
    }
    for (const [key, ov] of overrides.users.entries()) {
      const existing = liveMirror.users.get(key);
      if (!existing || ov.updatedAt >= toNum(existing.updatedAt)) {
        mergeUserRecord(ov.data);
      }
    }

    for (const [key, deletedAt] of overrides.deletedWhitelistKeys.entries()) {
      if (isOwnerKey(key)) continue;
      const existing = liveMirror.whitelist.get(key);
      if (existing && deletedAt >= toNum(existing.updatedAt)) {
        liveMirror.whitelist.delete(key);
      }
    }
    for (const [key, ov] of overrides.whitelist.entries()) {
      const existing = liveMirror.whitelist.get(key);
      if (!existing || ov.updatedAt >= toNum(existing.updatedAt)) {
        liveMirror.whitelist.set(key, { ...ov.data, id: key });
      }
    }

    for (const [id, deletedAt] of overrides.deletedAppealIds.entries()) {
      const existing = liveMirror.appeals.get(id);
      if (existing && deletedAt >= toNum(existing.updatedAt)) {
        liveMirror.appeals.delete(id);
      }
    }
    for (const [id, ov] of overrides.appeals.entries()) {
      const existing = liveMirror.appeals.get(id);
      if (!existing || ov.updatedAt >= toNum(existing.updatedAt)) {
        liveMirror.appeals.set(id, { ...ov.data, id });
      }
    }

    for (const [key, deletedAt] of overrides.deletedCopyStrikeKeys.entries()) {
      const existing = liveMirror.copyStrikes.get(key);
      if (existing && deletedAt >= toNum(existing.updatedAt)) {
        liveMirror.copyStrikes.delete(key);
      }
    }
    for (const [key, ov] of overrides.copyStrikes.entries()) {
      if (isOwnerKey(key)) continue;
      const existing = liveMirror.copyStrikes.get(key);
      if (!existing || ov.updatedAt >= toNum(existing.updatedAt)) {
        liveMirror.copyStrikes.set(key, { ...ov.data, id: key });
      }
    }

    if (overrides.deletedUpdateIds.size > 0 || overrides.updates.size > 0) {
      const byId = new Map<string, Record<string, unknown> & { id: string }>();
      for (const u of liveMirror.updates) {
        if (u?.id) byId.set(u.id, u);
      }
      for (const [id, deletedAt] of overrides.deletedUpdateIds.entries()) {
        const existing = byId.get(id);
        if (existing && deletedAt >= toNum(existing.updatedAt)) {
          byId.delete(id);
        }
      }
      for (const [id, ov] of overrides.updates.entries()) {
        const existing = byId.get(id);
        if (!existing || ov.updatedAt >= toNum(existing.updatedAt)) {
          byId.set(id, { ...ov.data, id });
        }
      }
      liveMirror.updates = Array.from(byId.values()).sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return toNum(b.createdAt) - toNum(a.createdAt);
      });
    }

    if (
      overrides.announcement &&
      overrides.announcement.updatedAt >= toNum(liveMirror.announcement?.updatedAt)
    ) {
      liveMirror.announcement = { ...overrides.announcement.data };
    }
    if (
      overrides.siteSettings &&
      overrides.siteSettings.updatedAt >= toNum(liveMirror.siteSettings?.updatedAt)
    ) {
      liveMirror.siteSettings = { ...overrides.siteSettings.data };
    }
    if (
      overrides.domainFilters &&
      overrides.domainFilters.updatedAt >= toNum(liveMirror.domainFilters?.updatedAt)
    ) {
      liveMirror.domainFilters = { ...overrides.domainFilters.data };
    }
    if (
      overrides.spotlight &&
      overrides.spotlight.updatedAt >= toNum(liveMirror.spotlight?.updatedAt)
    ) {
      liveMirror.spotlight = { ...overrides.spotlight.data };
    }

    ensureStandaloneAdminState();
  }

  function schedulePersistState(): void {
    if (persistStateTimer) return;
    persistStateTimer = setTimeout(() => {
      persistStateTimer = null;
      try {
        const payload = {
          version: 1,
          savedAt: Date.now(),
          mirror: {
            users: Array.from(liveMirror.users.values()).slice(0, 350),
            whitelist: Array.from(liveMirror.whitelist.values()).slice(0, 350),
            appeals: Array.from(liveMirror.appeals.values()).slice(0, 200),
            copyStrikes: Array.from(liveMirror.copyStrikes.values()).slice(0, 200),
            auditLogs: liveMirror.auditLogs.slice(0, 200),
            updates: liveMirror.updates.slice(0, 120),
            announcement: liveMirror.announcement,
            siteSettings: liveMirror.siteSettings,
            domainFilters: liveMirror.domainFilters,
            spotlight: liveMirror.spotlight,
            updatedAt: liveMirror.updatedAt,
          },
          overrides: {
            users: Array.from(overrides.users.entries()),
            deletedUserKeys: Array.from(overrides.deletedUserKeys.entries()),
            whitelist: Array.from(overrides.whitelist.entries()),
            deletedWhitelistKeys: Array.from(overrides.deletedWhitelistKeys.entries()),
            appeals: Array.from(overrides.appeals.entries()),
            deletedAppealIds: Array.from(overrides.deletedAppealIds.entries()),
            copyStrikes: Array.from(overrides.copyStrikes.entries()),
            deletedCopyStrikeKeys: Array.from(overrides.deletedCopyStrikeKeys.entries()),
            updates: Array.from(overrides.updates.entries()),
            deletedUpdateIds: Array.from(overrides.deletedUpdateIds.entries()),
            announcement: overrides.announcement,
            siteSettings: overrides.siteSettings,
            domainFilters: overrides.domainFilters,
            spotlight: overrides.spotlight,
          },
          pendingFirestoreOps: pendingFirestoreOps.slice(-200),
        };
        const tmpPath = `${ADMIN_STATE_FILE}.tmp.${process.pid}`;
        fs.writeFileSync(tmpPath, JSON.stringify(payload), { encoding: 'utf-8', mode: 0o600 });
        fs.renameSync(tmpPath, ADMIN_STATE_FILE);
      } catch (err) {
        console.warn(
          '[staffServer] Failed to persist operational admin state:',
          err instanceof Error ? err.message : String(err)
        );
      }
    }, 350);
  }

  function loadPersistedState(): void {
    try {
      if (!fs.existsSync(ADMIN_STATE_FILE)) return;
      const raw = fs.readFileSync(ADMIN_STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as {
        mirror?: {
          users?: Array<Record<string, unknown> & { id: string }>;
          whitelist?: Array<Record<string, unknown> & { id: string }>;
          appeals?: Array<Record<string, unknown> & { id: string }>;
          copyStrikes?: Array<Record<string, unknown> & { id: string }>;
          auditLogs?: Array<Record<string, unknown> & { id: string }>;
          updates?: Array<Record<string, unknown> & { id: string }>;
          announcement?: Record<string, unknown> | null;
          siteSettings?: Record<string, unknown> | null;
          domainFilters?: Record<string, unknown> | null;
          spotlight?: Record<string, unknown> | null;
          updatedAt?: number;
        };
        overrides?: {
          users?: Array<[string, TimestampedDoc]>;
          deletedUserKeys?: Array<[string, number]>;
          whitelist?: Array<[string, TimestampedDoc]>;
          deletedWhitelistKeys?: Array<[string, number]>;
          appeals?: Array<[string, TimestampedDoc]>;
          deletedAppealIds?: Array<[string, number]>;
          copyStrikes?: Array<[string, TimestampedDoc]>;
          deletedCopyStrikeKeys?: Array<[string, number]>;
          updates?: Array<[string, TimestampedDoc]>;
          deletedUpdateIds?: Array<[string, number]>;
          announcement?: TimestampedSingleton | null;
          siteSettings?: TimestampedSingleton | null;
          domainFilters?: TimestampedSingleton | null;
          spotlight?: TimestampedSingleton | null;
        };
        pendingFirestoreOps?: PendingFirestoreOp[];
      };

      if (parsed.mirror) {
        if (Array.isArray(parsed.mirror.users)) {
          for (const u of parsed.mirror.users) {
            if (u && typeof u.id === 'string') liveMirror.users.set(u.id, u);
          }
        }
        if (Array.isArray(parsed.mirror.whitelist)) {
          for (const w of parsed.mirror.whitelist) {
            if (w && typeof w.id === 'string') liveMirror.whitelist.set(w.id, w);
          }
        }
        if (Array.isArray(parsed.mirror.appeals)) {
          for (const a of parsed.mirror.appeals) {
            if (a && typeof a.id === 'string') liveMirror.appeals.set(a.id, a);
          }
        }
        if (Array.isArray(parsed.mirror.copyStrikes)) {
          for (const s of parsed.mirror.copyStrikes) {
            if (s && typeof s.id === 'string') liveMirror.copyStrikes.set(s.id, s);
          }
        }
        if (Array.isArray(parsed.mirror.auditLogs)) {
          liveMirror.auditLogs = parsed.mirror.auditLogs.filter((l) => l && typeof l.id === 'string');
        }
        if (Array.isArray(parsed.mirror.updates)) {
          liveMirror.updates = parsed.mirror.updates.filter((u) => u && typeof u.id === 'string');
        }
        if (parsed.mirror.announcement) liveMirror.announcement = parsed.mirror.announcement;
        if (parsed.mirror.siteSettings) liveMirror.siteSettings = parsed.mirror.siteSettings;
        if (parsed.mirror.domainFilters) liveMirror.domainFilters = parsed.mirror.domainFilters;
        if (parsed.mirror.spotlight) liveMirror.spotlight = parsed.mirror.spotlight;
        if (typeof parsed.mirror.updatedAt === 'number') liveMirror.updatedAt = parsed.mirror.updatedAt;
      }

      if (parsed.overrides) {
        if (Array.isArray(parsed.overrides.users)) {
          for (const [k, v] of parsed.overrides.users) overrides.users.set(k, v);
        }
        if (Array.isArray(parsed.overrides.deletedUserKeys)) {
          for (const [k, v] of parsed.overrides.deletedUserKeys) overrides.deletedUserKeys.set(k, v);
        }
        if (Array.isArray(parsed.overrides.whitelist)) {
          for (const [k, v] of parsed.overrides.whitelist) overrides.whitelist.set(k, v);
        }
        if (Array.isArray(parsed.overrides.deletedWhitelistKeys)) {
          for (const [k, v] of parsed.overrides.deletedWhitelistKeys) overrides.deletedWhitelistKeys.set(k, v);
        }
        if (Array.isArray(parsed.overrides.appeals)) {
          for (const [k, v] of parsed.overrides.appeals) overrides.appeals.set(k, v);
        }
        if (Array.isArray(parsed.overrides.deletedAppealIds)) {
          for (const [k, v] of parsed.overrides.deletedAppealIds) overrides.deletedAppealIds.set(k, v);
        }
        if (Array.isArray(parsed.overrides.copyStrikes)) {
          for (const [k, v] of parsed.overrides.copyStrikes) overrides.copyStrikes.set(k, v);
        }
        if (Array.isArray(parsed.overrides.deletedCopyStrikeKeys)) {
          for (const [k, v] of parsed.overrides.deletedCopyStrikeKeys) overrides.deletedCopyStrikeKeys.set(k, v);
        }
        if (Array.isArray(parsed.overrides.updates)) {
          for (const [k, v] of parsed.overrides.updates) overrides.updates.set(k, v);
        }
        if (Array.isArray(parsed.overrides.deletedUpdateIds)) {
          for (const [k, v] of parsed.overrides.deletedUpdateIds) overrides.deletedUpdateIds.set(k, v);
        }
        overrides.announcement = parsed.overrides.announcement || null;
        overrides.siteSettings = parsed.overrides.siteSettings || null;
        overrides.domainFilters = parsed.overrides.domainFilters || null;
        overrides.spotlight = parsed.overrides.spotlight || null;
      }

      if (Array.isArray(parsed.pendingFirestoreOps)) {
        pendingFirestoreOps = parsed.pendingFirestoreOps.filter(
          (op) => op && typeof op.id === 'string' && typeof op.action === 'string'
        );
      }
    } catch (err) {
      console.warn(
        '[staffServer] Could not load persisted admin state (starting fresh):',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  function mergeUserRecord(
    incoming: Record<string, unknown> & { id: string }
  ): void {
    const email = normalizeEmail(String(incoming.email || ''));
    const key = incoming.id || (email ? emailToKey(email) : '');
    if (!key) return;
    const prev = liveMirror.users.get(key);
    const prevActive = prev ? toNum(prev.lastActiveAt) : 0;
    const nextActive = toNum(incoming.lastActiveAt);
    const merged: Record<string, unknown> & { id: string } = {
      ...(prev || {}),
      ...incoming,
      id: key,
    };
    // Never regress live presence telemetry backward to a stale Firestore timestamp
    if (prev && prevActive > nextActive) {
      merged.online = prev.online;
      merged.currentSection = prev.currentSection;
      merged.lastActivity = prev.lastActivity;
      merged.lastActiveAt = prev.lastActiveAt;
    }
    const ownerAccount = isOwnerEmail(email) || isOwnerKey(key);
    const standaloneRole = getStandaloneStaffRole(email, key);
    if (ownerAccount) {
      merged.role = 'admin';
      merged.whitelisted = true;
      merged.bans = {
        search: false,
        games: false,
        apps: false,
        history: false,
        settings: false,
        full: false,
      };
      merged.banReason = '';
      merged.banExpiresAt = 0;
    } else if (standaloneRole) {
      if (merged.role !== 'admin' && merged.role !== 'moderator' && merged.role !== 'viewer') {
        merged.role = standaloneRole;
      }
      if (typeof merged.whitelisted !== 'boolean') {
        merged.whitelisted = true;
      }
    }
    liveMirror.users.set(key, merged);
  }

  function buildMirrorPayload(staff: {
    email?: string;
    rawRole: StaffRole;
    verifiedBy: string;
  }) {
    const lease = getActiveOwnerLease();
    const standalone = isStandaloneStaffEmail(staff.email);
    return {
      ok: true,
      role: staff.rawRole,
      verifiedBy: staff.verifiedBy,
      leaseActive: Boolean(lease) || standalone,
      ownerLeaseActive: Boolean(lease),
      standaloneAdmin: standalone,
      pendingSyncCount: pendingFirestoreOps.length,
      serverNow: Date.now(),
      updatedAt: liveMirror.updatedAt || Date.now(),
      users: Array.from(liveMirror.users.values()),
      whitelist: Array.from(liveMirror.whitelist.values()),
      appeals: Array.from(liveMirror.appeals.values()),
      copyStrikes: Array.from(liveMirror.copyStrikes.values()),
      auditLogs: liveMirror.auditLogs,
      updates: liveMirror.updates,
      announcement: liveMirror.announcement,
      siteSettings: liveMirror.siteSettings,
      domainFilters: liveMirror.domainFilters,
      spotlight: liveMirror.spotlight,
    };
  }

  function pushSseSnapshotNow(): void {
    if (sseClients.size === 0) return;
    for (const client of Array.from(sseClients)) {
      const activeGrant = grants.get(client.emailKey);
      if (!activeGrant) {
        try {
          client.res.write(`event: revoked\ndata: ${JSON.stringify({ revoked: true })}\n\n`);
          client.res.end();
        } catch {
          // Ignore broken pipe
        }
        sseClients.delete(client);
        continue;
      }
      const payload = buildMirrorPayload({
        email: client.email,
        rawRole: activeGrant.role,
        verifiedBy: activeGrant.verifiedBy,
      });
      try {
        client.res.write(`event: snapshot\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  function scheduleSseBroadcast(): void {
    liveMirror.updatedAt = Date.now();
    if (sseClients.size === 0) return;
    if (sseBroadcastTimer) return;
    sseBroadcastTimer = setTimeout(() => {
      sseBroadcastTimer = null;
      pushSseSnapshotNow();
    }, 200);
  }

  function recordUserSnapshot(
    userDoc: (Record<string, unknown> & { id: string }) | null,
    whitelistDoc?: (Record<string, unknown> & { id: string }) | null,
    copyStrikeDoc?: (Record<string, unknown> & { id: string }) | null
  ): void {
    let changed = false;
    if (userDoc && userDoc.id) {
      const delAt = overrides.deletedUserKeys.get(userDoc.id) || 0;
      const ov = overrides.users.get(userDoc.id);
      const docUpdated = toNum(userDoc.updatedAt);
      if (delAt === 0 || docUpdated > delAt) {
        if (!ov || docUpdated > ov.updatedAt) {
          mergeUserRecord(userDoc);
          changed = true;
        }
      }
    }
    if (whitelistDoc && whitelistDoc.id) {
      const delAt = overrides.deletedWhitelistKeys.get(whitelistDoc.id) || 0;
      const ov = overrides.whitelist.get(whitelistDoc.id);
      const docUpdated = toNum(whitelistDoc.updatedAt);
      if (delAt === 0 || docUpdated > delAt) {
        if (!ov || docUpdated > ov.updatedAt) {
          liveMirror.whitelist.set(whitelistDoc.id, whitelistDoc);
          changed = true;
        }
      }
    }
    if (copyStrikeDoc && copyStrikeDoc.id) {
      const delAt = overrides.deletedCopyStrikeKeys.get(copyStrikeDoc.id) || 0;
      const ov = overrides.copyStrikes.get(copyStrikeDoc.id);
      const docUpdated = toNum(copyStrikeDoc.updatedAt);
      if (delAt === 0 || docUpdated > delAt) {
        if (!ov || docUpdated > ov.updatedAt) {
          liveMirror.copyStrikes.set(copyStrikeDoc.id, copyStrikeDoc);
          changed = true;
        }
      }
    }
    if (changed) {
      ensureStandaloneAdminState();
      schedulePersistState();
      scheduleSseBroadcast();
    }
  }

  function applyOverlayToAccessCheck(input: AccessCheckOverlayInput): AccessCheckOverlayInput {
    let { whitelist, user, copyStrike, siteSettings, announcement, domainFilters, spotlight } = input;
    const email = normalizeEmail(input.email);
    const key = input.emailKey || (email ? emailToKey(email) : '');

    if (
      overrides.siteSettings &&
      overrides.siteSettings.updatedAt >= toNum(siteSettings?.updatedAt)
    ) {
      siteSettings = { ...overrides.siteSettings.data };
    }
    if (
      overrides.announcement &&
      overrides.announcement.updatedAt >= toNum(announcement?.updatedAt)
    ) {
      announcement = { ...overrides.announcement.data };
    }
    if (
      overrides.domainFilters &&
      overrides.domainFilters.updatedAt >= toNum(domainFilters?.updatedAt)
    ) {
      domainFilters = { ...overrides.domainFilters.data };
    }
    if (
      overrides.spotlight &&
      overrides.spotlight.updatedAt >= toNum(spotlight?.updatedAt)
    ) {
      spotlight = { ...overrides.spotlight.data };
    }

    if (key) {
      const wlDelAt = overrides.deletedWhitelistKeys.get(key) || 0;
      const wlOv = overrides.whitelist.get(key);
      const fsWlUpdated = toNum(whitelist?.updatedAt);
      if (wlDelAt > 0 && wlDelAt >= fsWlUpdated && (!wlOv || wlDelAt > wlOv.updatedAt)) {
        whitelist = null;
      } else if (wlOv && wlOv.updatedAt >= fsWlUpdated) {
        whitelist = { ...wlOv.data, id: key };
      } else if (
        !whitelist &&
        wlDelAt === 0 &&
        (PRE_WHITELISTED_EMAIL_SET.has(email) || PRE_WHITELISTED_KEY_SET.has(key))
      ) {
        const now = Date.now();
        const mirrorWl = liveMirror.whitelist.get(key);
        const resolvedEmail =
          email ||
          String(mirrorWl?.email || '') ||
          PRE_WHITELISTED_EMAILS.find((e) => emailToKey(e) === key) ||
          '';
        whitelist = {
          id: key,
          email: resolvedEmail,
          displayName:
            String(mirrorWl?.displayName || user?.displayName || '').trim() ||
            (resolvedEmail ? resolvedEmail.split('@')[0] : key),
          note: String(mirrorWl?.note || 'Whitelisted by Owner'),
          addedBy: BOOTSTRAPPED_ADMIN_EMAIL,
          addedByEmail: BOOTSTRAPPED_ADMIN_EMAIL,
          active: true,
          createdAt: toNum(mirrorWl?.createdAt) || now,
          updatedAt: Math.max(toNum(mirrorWl?.updatedAt), now),
        };
      }

      const userDelAt = overrides.deletedUserKeys.get(key) || 0;
      const userOv = overrides.users.get(key);
      const fsUserUpdated = toNum(user?.updatedAt);
      if (userDelAt > 0 && userDelAt >= fsUserUpdated && (!userOv || userDelAt > userOv.updatedAt)) {
        user = null;
      } else if (userOv && userOv.updatedAt >= fsUserUpdated) {
        user = { ...(user || {}), ...userOv.data, id: key };
      }

      const strikeDelAt = overrides.deletedCopyStrikeKeys.get(key) || 0;
      const strikeOv = overrides.copyStrikes.get(key);
      const fsStrikeUpdated = toNum(copyStrike?.updatedAt);
      if (strikeDelAt > 0 && strikeDelAt >= fsStrikeUpdated && (!strikeOv || strikeDelAt > strikeOv.updatedAt)) {
        copyStrike = null;
      } else if (strikeOv && strikeOv.updatedAt >= fsStrikeUpdated) {
        copyStrike = { ...strikeOv.data, id: key };
      } else if (!copyStrike && liveMirror.copyStrikes.has(key) && strikeDelAt === 0) {
        copyStrike = { ...liveMirror.copyStrikes.get(key)!, id: key };
      }

      const ownerAccount = isOwnerEmail(email) || isOwnerKey(key);
      const standaloneRole = getStandaloneStaffRole(email, key);
      if (ownerAccount) {
        copyStrike = null;
      }

      if (standaloneRole) {
        const now = Date.now();
        const roleLabel = ownerAccount
          ? 'Owner'
          : standaloneRole === 'admin'
            ? 'Standalone Admin'
            : 'Standalone Moderator';
        const emptyBans = {
          search: false,
          games: false,
          apps: false,
          history: false,
          settings: false,
          full: false,
        };
        const mirrorUser = liveMirror.users.get(key);
        const mirrorWl = liveMirror.whitelist.get(key);
        const resolvedRole = ownerAccount
          ? 'admin'
          : user?.role === 'admin' || user?.role === 'moderator' || user?.role === 'viewer'
            ? user.role
            : mirrorUser?.role === 'admin' || mirrorUser?.role === 'moderator' || mirrorUser?.role === 'viewer'
              ? mirrorUser.role
              : standaloneRole;
        const resolvedBans = ownerAccount
          ? emptyBans
          : (user?.bans && typeof user.bans === 'object'
              ? user.bans
              : mirrorUser?.bans && typeof mirrorUser.bans === 'object'
                ? mirrorUser.bans
                : emptyBans);
        const resolvedBanReason = ownerAccount
          ? ''
          : String(user?.banReason ?? mirrorUser?.banReason ?? '');
        const resolvedBanExpiresAt = ownerAccount
          ? 0
          : toNum(user?.banExpiresAt ?? mirrorUser?.banExpiresAt);
        const resolvedWhitelisted = ownerAccount
          ? true
          : typeof user?.whitelisted === 'boolean'
            ? user.whitelisted
            : typeof mirrorUser?.whitelisted === 'boolean'
              ? mirrorUser.whitelisted
              : true;

        if (ownerAccount || userDelAt === 0 || (userOv && userOv.updatedAt >= userDelAt)) {
          user = {
            uid: key,
            email: email || String(mirrorUser?.email || ''),
            displayName:
              String(user?.displayName || mirrorUser?.displayName || '').trim() ||
              (email ? email.split('@')[0] : key),
            online: Boolean(user?.online ?? mirrorUser?.online),
            currentSection: String(user?.currentSection || mirrorUser?.currentSection || 'browser'),
            lastActivity: String(user?.lastActivity || mirrorUser?.lastActivity || 'Active in adamx'),
            lastActiveAt: Math.max(toNum(user?.lastActiveAt), toNum(mirrorUser?.lastActiveAt)),
            joinedAt: toNum(user?.joinedAt) || toNum(mirrorUser?.joinedAt) || now,
            ...(mirrorUser || {}),
            ...(user || {}),
            id: key,
            role: resolvedRole,
            whitelisted: resolvedWhitelisted,
            bans: resolvedBans,
            banReason: resolvedBanReason,
            banExpiresAt: resolvedBanExpiresAt,
            updatedAt: Math.max(toNum(user?.updatedAt), toNum(mirrorUser?.updatedAt), now),
          };
        }
        if (ownerAccount || wlDelAt === 0 || (wlOv && wlOv.updatedAt >= wlDelAt)) {
          whitelist = {
            email: email || String(mirrorWl?.email || ''),
            displayName:
              String(whitelist?.displayName || user?.displayName || '').trim() ||
              (email ? email.split('@')[0] : key),
            note: String(whitelist?.note || mirrorWl?.note || roleLabel),
            addedBy: BOOTSTRAPPED_ADMIN_EMAIL,
            addedByEmail: BOOTSTRAPPED_ADMIN_EMAIL,
            createdAt: toNum(whitelist?.createdAt) || toNum(mirrorWl?.createdAt) || now,
            ...(mirrorWl || {}),
            ...(whitelist || {}),
            id: key,
            active: ownerAccount ? true : Boolean(whitelist?.active ?? mirrorWl?.active ?? true),
            updatedAt: Math.max(toNum(whitelist?.updatedAt), toNum(mirrorWl?.updatedAt), now),
          };
        }
      }
    }

    return {
      email: input.email,
      emailKey: key,
      whitelist,
      user,
      copyStrike,
      siteSettings,
      announcement,
      domainFilters,
      spotlight,
    };
  }

  function getActiveOwnerLease(): OwnerRelayLease | null {
    if (!ownerLease) return null;
    if (Date.now() > ownerLease.expiresAt - 15_000) {
      ownerLease = null;
      return null;
    }
    return ownerLease;
  }

  function pruneExpiredRequests(): void {
    const now = Date.now();
    for (const [id, reqItem] of pendingRequests.entries()) {
      if (now > reqItem.expiresAt + 60_000) {
        pendingRequests.delete(id);
      }
    }
  }

  function listPendingRequestsForOwner() {
    pruneExpiredRequests();
    const now = Date.now();
    return Array.from(pendingRequests.values())
      .filter((r) => r.status === 'pending' && now <= r.expiresAt)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => ({
        id: r.id,
        email: r.email,
        displayName: r.displayName,
        role: r.role,
        pairingCode: r.pairingCode,
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
      }));
  }

  function listGrantsForOwner() {
    return Array.from(grants.values())
      .sort((a, b) => b.verifiedAt - a.verifiedAt)
      .map((g) => ({
        email: g.email,
        emailKey: g.emailKey,
        role: g.role,
        verifiedBy: g.verifiedBy,
        verifiedAt: g.verifiedAt,
        hasCode: Boolean(g.codeHash),
        activeSessions: g.activeSessions,
      }));
  }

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

  async function fsCommit(
    writes: unknown[],
    idToken?: string
  ): Promise<{ ok: boolean; status: number; errorText?: string }> {
    if (!commitUrl) return { ok: false, status: 503, errorText: 'Firebase not configured' };
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    if (deps.apiKey) headers['X-Goog-Api-Key'] = deps.apiKey;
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
   * Cryptographically verifies that `idToken` is a real Google-verified Firebase token
   * belonging exclusively to the primary Owner (`adamfavipad@gmail.com`).
   */
  async function verifyGoogleOwnerToken(idToken: string): Promise<{
    uid: string;
    email: string;
    expMs: number;
  } | null> {
    if (!idToken || idToken.startsWith(TOKEN_PREFIX) || idToken.length < 40) return null;
    const verified = await verifyFirebaseIdToken(idToken, {
      projectId: deps.projectId,
      apiKey: deps.apiKey,
    });
    if (!verified || !verified.emailVerified || verified.email !== BOOTSTRAPPED_ADMIN_EMAIL) {
      return null;
    }
    return {
      uid: verified.uid,
      email: verified.email,
      expMs: verified.expMs,
    };
  }

  function updateOwnerLeaseFromOwner(
    idToken: string,
    owner: { uid: string; email: string; expMs: number }
  ): void {
    if (owner.email !== BOOTSTRAPPED_ADMIN_EMAIL) return;
    if (!ownerLease || owner.expMs >= ownerLease.expiresAt) {
      ownerLease = {
        idToken,
        uid: owner.uid,
        email: owner.email,
        expiresAt: owner.expMs,
        updatedAt: Date.now(),
      };
    }
  }

  function revokeUser(email: string): void {
    const key = emailToKey(email);
    if (!key) return;
    if (getStandaloneStaffRole(email, key)) {
      ensureStandaloneAdminGrants();
      return;
    }
    grants.delete(key);
    revokedBefore.set(key, Date.now());
    for (const reqItem of pendingRequests.values()) {
      if (reqItem.emailKey === key && reqItem.status === 'pending') {
        reqItem.status = 'denied';
      }
    }
    for (const client of Array.from(sseClients)) {
      if (client.emailKey === key) {
        try {
          client.res.write(`event: revoked\ndata: ${JSON.stringify({ revoked: true })}\n\n`);
          client.res.end();
        } catch {
          // Ignore closed connection
        }
        sseClients.delete(client);
      }
    }
  }

  async function persistStaffGrantToFirestore(params: {
    email: string;
    emailKey: string;
    role: StaffRole;
    verifiedBy: string;
    idToken: string;
  }): Promise<void> {
    const existingDoc = await fsGetDoc(`staffGrants/${params.emailKey}`, params.idToken);
    const write = existingDoc.exists
      ? buildPatchWrite(
          `staffGrants/${params.emailKey}`,
          {
            role: params.role,
            active: true,
            verifiedBy: params.verifiedBy,
          },
          ['updatedAt']
        )
      : buildCreateWrite(
          `staffGrants/${params.emailKey}`,
          {
            email: params.email,
            role: params.role,
            active: true,
            verifiedBy: params.verifiedBy,
          },
          ['verifiedAt', 'updatedAt']
        );
    const res = await fsCommit([write], params.idToken);
    if (!res.ok) {
      console.warn('[staffServer] Failed to persist staffGrant in Firestore:', res.status, res.errorText);
    }
  }

  async function deleteStaffGrantFromFirestore(
    emailKey: string,
    idToken: string
  ): Promise<void> {
    if (!isValidDocId(emailKey) || !docNamePrefix) return;
    const res = await fsCommit(
      [{ delete: `${docNamePrefix}/staffGrants/${emailKey}` }],
      idToken
    );
    if (!res.ok && res.status !== 404) {
      console.warn('[staffServer] Failed to delete staffGrant in Firestore:', res.status, res.errorText);
    }
  }

  const GRANTS_HYDRATE_COOLDOWN_MS = 30 * 60_000;
  let grantsHydratedAt = 0;

  async function hydrateGrantsFromFirestore(idToken: string, force = false): Promise<void> {
    if (deps.isQuotaDegraded?.()) return;
    if (!force && grantsHydratedAt > 0 && Date.now() - grantsHydratedAt < GRANTS_HYDRATE_COOLDOWN_MS) {
      return;
    }
    const res = await fsListCollection('staffGrants', 100, idToken);
    if (!res.ok) return;
    grantsHydratedAt = Date.now();
    const seenKeys = new Set<string>();
    for (const doc of res.docs) {
      const key = doc.id;
      const email = normalizeEmail(String(doc.data.email || ''));
      const role: StaffRole | null =
        doc.data.role === 'admin'
          ? 'admin'
          : doc.data.role === 'moderator'
          ? 'moderator'
          : null;
      const active = doc.data.active === true;
      const verifiedBy = normalizeEmail(String(doc.data.verifiedBy || BOOTSTRAPPED_ADMIN_EMAIL));
      if (!key || !email || !role || !active || verifiedBy !== BOOTSTRAPPED_ADMIN_EMAIL) {
        continue;
      }
      seenKeys.add(key);
      const prev = grants.get(key);
      grants.set(key, {
        email,
        emailKey: key,
        role,
        verifiedBy,
        verifiedAt: toNum(doc.data.verifiedAt) || prev?.verifiedAt || Date.now(),
        codeHash: prev?.codeHash || null,
        codeSalt: prev?.codeSalt || null,
        activeSessions: prev?.activeSessions || 0,
      });
    }
    // Keep grants map aligned with Firestore deletions (only drop grants not present in Firestore)
    for (const existingKey of Array.from(grants.keys())) {
      if (STANDALONE_ADMIN_KEY_SET.has(existingKey)) continue;
      if (!seenKeys.has(existingKey)) {
        const g = grants.get(existingKey);
        if (g && Date.now() - g.verifiedAt > 5000) {
          grants.delete(existingKey);
        }
      }
    }
    ensureStandaloneAdminGrants();
  }

  async function loadSingleGrantFromFirestore(emailKey: string): Promise<OwnerGrantRecord | null> {
    if (!isValidDocId(emailKey) || emailKey === emailToKey(BOOTSTRAPPED_ADMIN_EMAIL)) {
      return null;
    }
    const doc = await fsGetDoc(`staffGrants/${emailKey}`);
    if (!doc.ok || !doc.exists || !doc.data) return null;
    const active = doc.data.active === true;
    const email = normalizeEmail(String(doc.data.email || ''));
    const role: StaffRole | null =
      doc.data.role === 'admin'
        ? 'admin'
        : doc.data.role === 'moderator'
        ? 'moderator'
        : null;
    const verifiedBy = normalizeEmail(String(doc.data.verifiedBy || ''));
    if (!active || !email || !role || verifiedBy !== BOOTSTRAPPED_ADMIN_EMAIL) {
      return null;
    }
    const prev = grants.get(emailKey);
    const record: OwnerGrantRecord = {
      email,
      emailKey,
      role,
      verifiedBy,
      verifiedAt: toNum(doc.data.verifiedAt) || prev?.verifiedAt || Date.now(),
      codeHash: prev?.codeHash || null,
      codeSalt: prev?.codeSalt || null,
      activeSessions: prev?.activeSessions || 0,
    };
    grants.set(emailKey, record);
    return record;
  }

  const MIRROR_SYNC_COOLDOWN_MS = 60 * 60_000;
  let mirrorRefreshInFlight: Promise<boolean> | null = null;

  async function refreshMirrorFromFirestore(idToken?: string, force = false): Promise<boolean> {
    if (deps.isQuotaDegraded?.()) return false;
    const now = Date.now();
    if (
      !force &&
      liveMirror.lastFirestoreSyncAt > 0 &&
      now - liveMirror.lastFirestoreSyncAt < MIRROR_SYNC_COOLDOWN_MS
    ) {
      return true;
    }
    if (mirrorRefreshInFlight) return mirrorRefreshInFlight;
    mirrorRefreshInFlight = runRefreshMirrorFromFirestore(idToken).finally(() => {
      mirrorRefreshInFlight = null;
    });
    return mirrorRefreshInFlight;
  }

  async function runRefreshMirrorFromFirestore(idToken?: string): Promise<boolean> {
    const token = idToken || getActiveOwnerLease()?.idToken || '';
    if (!token) {
      // Without an active Owner lease, hydrate public config docs + known user/whitelist docs (Owner + standalone admins + previously seen keys)
      const knownKeys = new Set<string>([
        emailToKey(BOOTSTRAPPED_ADMIN_EMAIL),
        ...Array.from(STANDALONE_ADMIN_KEY_SET),
        ...Array.from(liveMirror.users.keys()).slice(0, 40),
        ...Array.from(liveMirror.whitelist.keys()).slice(0, 40),
      ]);
      const keyList = Array.from(knownKeys).filter((k) => isValidDocId(k));

      const [annRes, settingsRes, filtersRes, spotlightRes, ...docResults] = await Promise.all([
        fsGetDoc('announcements/current'),
        fsGetDoc('siteConfig/settings'),
        fsGetDoc('siteConfig/filters'),
        fsGetDoc('siteConfig/spotlight'),
        ...keyList.flatMap((k) => [
          fsGetDoc(`users/${k}`),
          fsGetDoc(`whitelist/${k}`),
          fsGetDoc(`copyStrikes/${k}`),
        ]),
      ]);
      if (annRes.exists) liveMirror.announcement = annRes.data;
      if (settingsRes.exists) liveMirror.siteSettings = settingsRes.data;
      if (filtersRes.exists) liveMirror.domainFilters = filtersRes.data;
      if (spotlightRes.exists) liveMirror.spotlight = spotlightRes.data;

      for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        const uRes = docResults[i * 3];
        const wRes = docResults[i * 3 + 1];
        const sRes = docResults[i * 3 + 2];
        if (uRes?.exists && uRes.data) {
          mergeUserRecord({ id: key, ...uRes.data });
        }
        if (wRes?.exists && wRes.data) {
          liveMirror.whitelist.set(key, { id: key, ...wRes.data });
        }
        if (sRes?.exists && sRes.data) {
          liveMirror.copyStrikes.set(key, { id: key, ...sRes.data });
        }
      }

      applyOverridesToMirror();
      liveMirror.updatedAt = Date.now();
      schedulePersistState();
      return false;
    }

    const [
      usersRes,
      wlRes,
      appealsRes,
      strikesRes,
      logsRes,
      updatesRes,
      annRes,
      settingsRes,
      filtersRes,
      spotlightRes,
    ] = await Promise.all([
      fsListCollection('users', 200, token),
      fsListCollection('whitelist', 200, token),
      fsListCollection('appeals', 60, token),
      fsListCollection('copyStrikes', 60, token),
      fsListCollection('auditLogs', 60, token),
      fsListCollection('updates', 40, token),
      fsGetDoc('announcements/current', token),
      fsGetDoc('siteConfig/settings', token),
      fsGetDoc('siteConfig/filters', token),
      fsGetDoc('siteConfig/spotlight', token),
    ]);

    if (usersRes.status === 401 || usersRes.status === 403) {
      return false;
    }

    if (usersRes.ok) {
      const seen = new Set<string>();
      for (const d of usersRes.docs) {
        seen.add(d.id);
        mergeUserRecord({ id: d.id, ...d.data });
      }
      for (const existingKey of Array.from(liveMirror.users.keys())) {
        if (!seen.has(existingKey) && !overrides.users.has(existingKey) && !STANDALONE_ADMIN_KEY_SET.has(existingKey)) {
          liveMirror.users.delete(existingKey);
        }
      }
    }
    if (wlRes.ok) {
      liveMirror.whitelist.clear();
      for (const d of wlRes.docs) {
        liveMirror.whitelist.set(d.id, { id: d.id, ...d.data });
      }
    }
    if (appealsRes.ok) {
      liveMirror.appeals.clear();
      for (const d of appealsRes.docs) {
        liveMirror.appeals.set(d.id, { id: d.id, ...d.data });
      }
    }
    if (strikesRes.ok) {
      liveMirror.copyStrikes.clear();
      for (const d of strikesRes.docs) {
        liveMirror.copyStrikes.set(d.id, { id: d.id, ...d.data });
      }
    }
    if (logsRes.ok) {
      liveMirror.auditLogs = logsRes.docs.map((d) => ({ id: d.id, ...d.data }));
    }
    if (updatesRes.ok) {
      liveMirror.updates = updatesRes.docs.map((d) => ({ id: d.id, ...d.data }));
    }
    if (annRes.ok) liveMirror.announcement = annRes.exists ? annRes.data : null;
    if (settingsRes.ok) liveMirror.siteSettings = settingsRes.exists ? settingsRes.data : null;
    if (filtersRes.ok) liveMirror.domainFilters = filtersRes.exists ? filtersRes.data : null;
    if (spotlightRes.ok) liveMirror.spotlight = spotlightRes.exists ? spotlightRes.data : null;

    applyOverridesToMirror();
    liveMirror.lastFirestoreSyncAt = Date.now();
    liveMirror.updatedAt = Date.now();
    schedulePersistState();
    return true;
  }

  function isUserRecordFullBanned(record: Record<string, unknown> | undefined | null): boolean {
    if (!record) return false;
    const bans = record.bans as Record<string, unknown> | undefined;
    if (!bans || bans.full !== true) return false;
    const exp = toNum(record.banExpiresAt);
    if (exp > 0 && exp <= Date.now()) return false;
    return true;
  }

  function getNonOwnerStaffStatus(email: string, emailKey: string): {
    blocked: boolean;
    reason?: string;
    overrideRole?: StaffRole;
  } {
    if (isOwnerEmail(email) || isOwnerKey(emailKey)) {
      return { blocked: false };
    }
    const delAt = overrides.deletedUserKeys.get(emailKey) || 0;
    const ov = overrides.users.get(emailKey);
    if (delAt > 0 && (!ov || delAt > ov.updatedAt)) {
      return { blocked: true, reason: 'Account was removed by an Owner.' };
    }
    const record = ov?.data || liveMirror.users.get(emailKey);
    if (isUserRecordFullBanned(record)) {
      return { blocked: true, reason: 'Account is currently banned by an Owner.' };
    }
    const r = String(record?.role || '');
    if (r === 'viewer') {
      return { blocked: true, reason: 'Staff access was revoked by an Owner.' };
    }
    if (r === 'moderator' || r === 'admin') {
      return { blocked: false, overrideRole: r };
    }
    return { blocked: false };
  }

  function verifyDelegatedToken(token: string): VerifiedDelegatedStaff | null {
    const decoded = decodeAndVerifyDelegatedToken(token);
    if (!decoded) return null;
    const status = getNonOwnerStaffStatus(decoded.email, decoded.emailKey);
    if (status.blocked) return null;
    const standaloneRole = getStandaloneStaffRole(decoded.email, decoded.emailKey);
    const standalone = Boolean(standaloneRole);
    if (standalone) {
      ensureStandaloneAdminGrants();
    }
    const grant = grants.get(decoded.emailKey);
    if (!grant) return null;
    if (!standalone) {
      const revokedTs = revokedBefore.get(decoded.emailKey) || 0;
      if (decoded.iat <= revokedTs) return null;
    }
    const effectiveRawRole: StaffRole = status.overrideRole || standaloneRole || grant.role;
    const lease = getActiveOwnerLease();
    return {
      verified: true,
      delegated: true,
      standalone,
      uid: decoded.emailKey,
      email: decoded.email,
      role: effectiveRawRole === 'admin' ? 'Admin' : 'Mod',
      rawRole: effectiveRawRole,
      verifiedBy: grant.verifiedBy,
      relayToken: lease?.idToken || '',
      relayActorUid: lease?.uid || '',
      relayActorEmail: lease?.email || grant.verifiedBy,
    };
  }

  function buildCreateWrite(
    docPath: string,
    fieldsObj: Record<string, unknown>,
    timestampFields: string[]
  ) {
    return {
      update: {
        name: `${docNamePrefix}/${docPath}`,
        fields: encodeFields(fieldsObj),
      },
      updateTransforms: timestampFields.map((fieldPath) => ({
        fieldPath,
        setToServerValue: 'REQUEST_TIME',
      })),
    };
  }

  function buildPatchWrite(
    docPath: string,
    fieldsObj: Record<string, unknown>,
    timestampFields: string[]
  ) {
    return {
      update: {
        name: `${docNamePrefix}/${docPath}`,
        fields: encodeFields(fieldsObj),
      },
      updateMask: {
        fieldPaths: Object.keys(fieldsObj),
      },
      updateTransforms: timestampFields.map((fieldPath) => ({
        fieldPath,
        setToServerValue: 'REQUEST_TIME',
      })),
    };
  }

  function buildAuditWrite(params: {
    action: string;
    category: 'whitelist' | 'ban' | 'role' | 'announcement' | 'update' | 'config' | 'appeal' | 'strike';
    targetEmail: string;
    details: string;
    lease: OwnerRelayLease;
    delegatedEmail: string;
  }) {
    const logId = makeDocId('log');
    return buildCreateWrite(
      `auditLogs/${logId}`,
      {
        action: params.action.slice(0, 120),
        category: params.category,
        actorUid: params.lease.uid,
        actorEmail: params.lease.email,
        targetEmail: normalizeEmail(params.targetEmail).slice(0, 320),
        details: `[By ${params.delegatedEmail} · Verified by ${params.lease.email}] ${params.details}`.slice(
          0,
          500
        ),
      },
      ['createdAt']
    );
  }

  function appendLocalAuditLog(params: {
    action: string;
    category: 'whitelist' | 'ban' | 'role' | 'announcement' | 'update' | 'config' | 'appeal' | 'strike';
    targetEmail: string;
    details: string;
    actorEmail: string;
  }): void {
    const now = Date.now();
    liveMirror.auditLogs = [
      {
        id: makeDocId('log'),
        action: params.action.slice(0, 120),
        category: params.category,
        actorUid: emailToKey(params.actorEmail),
        actorEmail: params.actorEmail,
        targetEmail: normalizeEmail(params.targetEmail).slice(0, 320),
        details: `[By ${params.actorEmail} · Standalone Admin] ${params.details}`.slice(0, 500),
        createdAt: now,
      },
      ...liveMirror.auditLogs,
    ].slice(0, 200);
  }

  function applyAdminActionLocally(
    action: string,
    p: Record<string, unknown>,
    actor: { email: string; role: StaffRole }
  ): { ok: true; createdId?: string } | { ok: false; status: number; error: string } {
    const isOwner = isOwnerEmail(actor.email);
    const isAdmin = isOwner || actor.role === 'admin' || isStandaloneAdminEmail(actor.email);
    const now = Date.now();
    const actorKey = emailToKey(actor.email);

    if (action === 'upsertWhitelist') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email);
      if (!isValidEmail(email) || !isValidDocId(key)) {
        return { ok: false, status: 400, error: 'Invalid email address.' };
      }
      const displayName = String(p.displayName || '').trim().slice(0, 120);
      const note = String(p.note || '').trim().slice(0, 300);
      const active = p.active !== false;
      const existingWl = liveMirror.whitelist.get(key);
      const preserveEmpty = Boolean(p.preserveEmptyFields);

      const nextWl: Record<string, unknown> & { id: string } = {
        id: key,
        email,
        displayName:
          displayName ||
          String(existingWl?.displayName || '').trim() ||
          email.split('@')[0],
        note: preserveEmpty && !note ? String(existingWl?.note || '') : note,
        active,
        addedBy: actorKey,
        addedByEmail: actor.email,
        createdAt: toNum(existingWl?.createdAt) || now,
        updatedAt: now,
      };
      liveMirror.whitelist.set(key, nextWl);
      overrides.whitelist.set(key, { data: nextWl, updatedAt: now });
      overrides.deletedWhitelistKeys.delete(key);

      const existingUser = liveMirror.users.get(key);
      if (existingUser) {
        const nextUser: Record<string, unknown> & { id: string } = {
          ...existingUser,
          id: key,
          whitelisted: active,
          updatedAt: now,
        };
        liveMirror.users.set(key, nextUser);
        overrides.users.set(key, { data: nextUser, updatedAt: now });
      }

      appendLocalAuditLog({
        action: existingWl
          ? active
            ? 'Enabled whitelist entry'
            : 'Paused whitelist entry'
          : 'Added email to whitelist',
        category: 'whitelist',
        targetEmail: email,
        details: note || `Whitelist active: ${active ? 'yes' : 'no'}`,
        actorEmail: actor.email,
      });
    } else if (action === 'deleteWhitelist') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email);
      if (
        !isValidDocId(key) ||
        isOwnerEmail(email) ||
        (isStandaloneAdminEmail(email) && !isOwner)
      ) {
        return { ok: false, status: 403, error: 'Only Owners can remove an Admin whitelist entry.' };
      }
      liveMirror.whitelist.delete(key);
      overrides.whitelist.delete(key);
      overrides.deletedWhitelistKeys.set(key, now);

      const existingUser = liveMirror.users.get(key);
      if (existingUser) {
        const nextUser: Record<string, unknown> & { id: string } = {
          ...existingUser,
          id: key,
          whitelisted: false,
          updatedAt: now,
        };
        liveMirror.users.set(key, nextUser);
        overrides.users.set(key, { data: nextUser, updatedAt: now });
      }
      appendLocalAuditLog({
        action: 'Removed from whitelist',
        category: 'whitelist',
        targetEmail: email,
        details: `Revoked whitelist access for ${email}`,
        actorEmail: actor.email,
      });
    } else if (action === 'updateUserBans' || action === 'banUserByEmail') {
      const email = normalizeEmail(
        String(
          action === 'banUserByEmail'
            ? p.email || ''
            : (p.targetUser as Record<string, unknown> | undefined)?.email || ''
        )
      );
      const key = emailToKey(email);
      if (!isValidEmail(email) || !isValidDocId(key) || isOwnerEmail(email)) {
        return { ok: false, status: 403, error: 'Owner accounts cannot be banned.' };
      }
      const existingUser = liveMirror.users.get(key);
      const targetIsAdmin = isStandaloneAdminEmail(email) || existingUser?.role === 'admin';
      if (targetIsAdmin && !isOwner) {
        return {
          ok: false,
          status: 403,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can ban Admin accounts.',
        };
      }
      if (!existingUser && !isAdmin) {
        return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      }
      const rawBans = (p.bans || {}) as Record<string, unknown>;
      const bans = {
        search: Boolean(rawBans.search),
        games: Boolean(rawBans.games),
        apps: Boolean(rawBans.apps),
        history: Boolean(rawBans.history),
        settings: Boolean(rawBans.settings),
        full: Boolean(rawBans.full),
      };
      const banReason = String(p.banReason || '').trim().slice(0, 400);
      const banExpiresAt = Math.max(0, Math.floor(Number(p.banExpiresAt || 0) || 0));
      const displayName =
        String(p.displayName || existingUser?.displayName || '').trim().slice(0, 120) ||
        email.split('@')[0];

      const nextUser: Record<string, unknown> & { id: string } = existingUser
        ? {
            ...existingUser,
            id: key,
            bans,
            banReason,
            banExpiresAt,
            updatedAt: now,
          }
        : {
            id: key,
            uid: key,
            email,
            displayName,
            role: 'viewer',
            whitelisted: false,
            bans,
            banReason,
            banExpiresAt,
            online: false,
            currentSection: 'browser',
            lastActivity: 'Restricted by admin',
            lastActiveAt: now,
            joinedAt: now,
            updatedAt: now,
          };

      liveMirror.users.set(key, nextUser);
      overrides.users.set(key, { data: nextUser, updatedAt: now });
      overrides.deletedUserKeys.delete(key);

      const activeFlags = Object.entries(bans)
        .filter(([, v]) => v)
        .map(([k]) => k);
      appendLocalAuditLog({
        action: activeFlags.length ? 'Updated user restrictions' : 'Lifted all restrictions',
        category: 'ban',
        targetEmail: email,
        details: activeFlags.length
          ? `Restricted: ${activeFlags.join(', ')}${banReason ? ` · ${banReason}` : ''}`
          : 'Cleared all section/full bans',
        actorEmail: actor.email,
      });
    } else if (action === 'deleteUser') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const target = (p.targetUser || {}) as Record<string, unknown>;
      const email = normalizeEmail(String(target.email || ''));
      const key = emailToKey(email);
      const existingTarget = liveMirror.users.get(key);
      const targetIsAdmin = isStandaloneAdminEmail(email) || existingTarget?.role === 'admin';
      if (!isValidDocId(key) || isOwnerEmail(email)) {
        return { ok: false, status: 403, error: 'Owner accounts cannot be deleted.' };
      }
      if (targetIsAdmin && !isOwner) {
        return {
          ok: false,
          status: 403,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can delete Admin accounts.',
        };
      }
      revokeUser(email);
      liveMirror.users.delete(key);
      liveMirror.whitelist.delete(key);
      overrides.users.delete(key);
      overrides.whitelist.delete(key);
      overrides.deletedUserKeys.set(key, now);
      overrides.deletedWhitelistKeys.set(key, now);
      appendLocalAuditLog({
        action: 'Deleted user record',
        category: 'whitelist',
        targetEmail: email,
        details: `Removed ${email} from directory, roles, and whitelist`,
        actorEmail: actor.email,
      });
    } else if (action === 'updateUserRole' || action === 'assignRoleByEmail') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const email = normalizeEmail(
        String(
          action === 'assignRoleByEmail'
            ? p.email || ''
            : (p.targetUser as Record<string, unknown> | undefined)?.email || ''
        )
      );
      const newRole =
        p.newRole === 'admin' || p.newRole === 'moderator' || p.newRole === 'viewer'
          ? p.newRole
          : null;
      const key = emailToKey(email);
      const existingUser = liveMirror.users.get(key);
      const targetIsAdmin = isStandaloneAdminEmail(email) || existingUser?.role === 'admin';
      if (!isValidEmail(email) || !isValidDocId(key) || !newRole || isOwnerEmail(email)) {
        return { ok: false, status: 400, error: 'Invalid role assignment.' };
      }
      if (targetIsAdmin && !isOwner) {
        return {
          ok: false,
          status: 403,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can change an Admin role.',
        };
      }
      const displayName =
        String(
          action === 'assignRoleByEmail'
            ? p.displayName || ''
            : (p.targetUser as Record<string, unknown> | undefined)?.displayName || ''
        )
          .trim()
          .slice(0, 120) ||
        String(existingUser?.displayName || '').trim() ||
        email.split('@')[0];

      const nextUser: Record<string, unknown> & { id: string } = existingUser
        ? {
            ...existingUser,
            id: key,
            role: newRole,
            ...(newRole !== 'viewer' ? { whitelisted: true } : {}),
            updatedAt: now,
          }
        : {
            id: key,
            uid: key,
            email,
            displayName,
            role: newRole,
            whitelisted: true,
            bans: {
              search: false,
              games: false,
              apps: false,
              history: false,
              settings: false,
              full: false,
            },
            banReason: '',
            banExpiresAt: 0,
            online: false,
            currentSection: 'browser',
            lastActivity: `Assigned ${newRole} role`,
            lastActiveAt: now,
            joinedAt: now,
            updatedAt: now,
          };

      liveMirror.users.set(key, nextUser);
      overrides.users.set(key, { data: nextUser, updatedAt: now });
      overrides.deletedUserKeys.delete(key);

      if (newRole === 'viewer') {
        revokeUser(email);
      } else {
        const existingWl = liveMirror.whitelist.get(key);
        const nextWl: Record<string, unknown> & { id: string } = existingWl
          ? {
              ...existingWl,
              id: key,
              active: true,
              addedBy: actorKey,
              addedByEmail: actor.email,
              updatedAt: now,
            }
          : {
              id: key,
              email,
              displayName,
              note: `Auto-whitelisted (${newRole})`,
              active: true,
              addedBy: actorKey,
              addedByEmail: actor.email,
              createdAt: now,
              updatedAt: now,
            };
        liveMirror.whitelist.set(key, nextWl);
        overrides.whitelist.set(key, { data: nextWl, updatedAt: now });
        overrides.deletedWhitelistKeys.delete(key);

        const existingGrant = grants.get(key);
        if (existingGrant) {
          existingGrant.role = newRole;
        }
      }

      appendLocalAuditLog({
        action: `Changed role to ${newRole}`,
        category: 'role',
        targetEmail: email,
        details: `Updated ${email} to ${newRole}`,
        actorEmail: actor.email,
      });
    } else if (action === 'saveAnnouncement') {
      const enabled = Boolean(p.enabled);
      const message = String(p.message || '').trim().slice(0, 400);
      const style = p.style === 'warning' || p.style === 'urgent' ? p.style : 'info';
      const linkText = String(p.linkText || '').trim().slice(0, 80);
      const linkUrl = String(p.linkUrl || '').trim().slice(0, 400);
      const nextAnn = {
        enabled,
        message,
        style,
        linkText,
        linkUrl,
        updatedBy: actor.email.slice(0, 120),
        updatedAt: now,
      };
      liveMirror.announcement = nextAnn;
      overrides.announcement = { data: nextAnn, updatedAt: now };
      appendLocalAuditLog({
        action: enabled ? 'Published live announcement' : 'Disabled live announcement',
        category: 'announcement',
        targetEmail: '',
        details: message || 'Banner disabled',
        actorEmail: actor.email,
      });
    } else if (action === 'createUpdate') {
      const id =
        typeof p._docId === 'string' && isValidDocId(p._docId) ? p._docId : makeDocId('upd');
      const title = String(p.title || '').trim().slice(0, 140);
      const version = String(p.version || 'v1.0').trim().slice(0, 40);
      const dateLabel = String(p.dateLabel || '').trim().slice(0, 40) || 'Today';
      const description = String(p.description || '').trim().slice(0, 2000);
      const category =
        p.category === 'fix' ||
        p.category === 'security' ||
        p.category === 'announcement' ||
        p.category === 'games'
          ? p.category
          : 'feature';
      if (!title || !description) {
        return { ok: false, status: 400, error: 'Title and description are required.' };
      }
      const nextUpd: Record<string, unknown> & { id: string } = {
        id,
        title,
        version,
        dateLabel,
        description,
        category,
        pinned: Boolean(p.pinned),
        published: p.published !== false,
        authorUid: actorKey,
        authorName: String(p.authorName || actor.email.split('@')[0]).slice(0, 120),
        createdAt: now,
        updatedAt: now,
      };
      overrides.updates.set(id, { data: nextUpd, updatedAt: now });
      overrides.deletedUpdateIds.delete(id);
      liveMirror.updates = [nextUpd, ...liveMirror.updates.filter((u) => u.id !== id)].sort(
        (a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
          return toNum(b.createdAt) - toNum(a.createdAt);
        }
      );
      appendLocalAuditLog({
        action: 'Published update log entry',
        category: 'update',
        targetEmail: '',
        details: `${version} · ${title}`,
        actorEmail: actor.email,
      });
      ensureStandaloneAdminState();
      schedulePersistState();
      scheduleSseBroadcast();
      return { ok: true, createdId: id };
    } else if (action === 'updateUpdateEntry') {
      const id = String(p.id || '');
      if (!isValidDocId(id)) {
        return { ok: false, status: 400, error: 'Invalid update ID.' };
      }
      const patch = (p.patch || {}) as Record<string, unknown>;
      const existing = liveMirror.updates.find((u) => u.id === id);
      const allowed: Record<string, unknown> = {};
      if (typeof patch.title === 'string') allowed.title = patch.title.trim().slice(0, 140);
      if (typeof patch.version === 'string') allowed.version = patch.version.trim().slice(0, 40);
      if (typeof patch.dateLabel === 'string') allowed.dateLabel = patch.dateLabel.trim().slice(0, 40);
      if (typeof patch.description === 'string') allowed.description = patch.description.trim().slice(0, 2000);
      if (
        patch.category === 'feature' ||
        patch.category === 'fix' ||
        patch.category === 'security' ||
        patch.category === 'announcement' ||
        patch.category === 'games'
      ) {
        allowed.category = patch.category;
      }
      if (typeof patch.pinned === 'boolean') allowed.pinned = patch.pinned;
      if (typeof patch.published === 'boolean') allowed.published = patch.published;

      if (existing) {
        const nextUpd: Record<string, unknown> & { id: string } = {
          ...existing,
          ...allowed,
          id,
          updatedAt: now,
        };
        overrides.updates.set(id, { data: nextUpd, updatedAt: now });
        liveMirror.updates = [nextUpd, ...liveMirror.updates.filter((u) => u.id !== id)].sort(
          (a, b) => {
            if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
            return toNum(b.createdAt) - toNum(a.createdAt);
          }
        );
      }
      appendLocalAuditLog({
        action: 'Updated changelog entry',
        category: 'update',
        targetEmail: '',
        details: `Edited update ${id}`,
        actorEmail: actor.email,
      });
    } else if (action === 'deleteUpdateEntry') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const id = String(p.id || '');
      if (!isValidDocId(id)) {
        return { ok: false, status: 400, error: 'Invalid update ID.' };
      }
      overrides.updates.delete(id);
      overrides.deletedUpdateIds.set(id, now);
      liveMirror.updates = liveMirror.updates.filter((u) => u.id !== id);
      appendLocalAuditLog({
        action: 'Deleted changelog entry',
        category: 'update',
        targetEmail: '',
        details: String(p.title || id).slice(0, 300),
        actorEmail: actor.email,
      });
    } else if (action === 'saveSiteSettings') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const s = (p.settings || {}) as Record<string, unknown>;
      const nextSettings = {
        requireWhitelist: s.requireWhitelist !== false,
        maintenanceMode: Boolean(s.maintenanceMode),
        maintenanceMessage: String(s.maintenanceMessage || '').slice(0, 400),
        allowBrowser: s.allowBrowser !== false,
        allowGames: s.allowGames !== false,
        allowApps: s.allowApps !== false,
        allowHistory: s.allowHistory !== false,
        allowSettings: s.allowSettings !== false,
        allowAppeals: s.allowAppeals !== false,
        updatedBy: actor.email.slice(0, 120),
        updatedAt: now,
      };
      liveMirror.siteSettings = nextSettings;
      overrides.siteSettings = { data: nextSettings, updatedAt: now };
      appendLocalAuditLog({
        action: 'Updated site settings',
        category: 'config',
        targetEmail: '',
        details: `Whitelist: ${nextSettings.requireWhitelist ? 'on' : 'off'} · Maintenance: ${nextSettings.maintenanceMode ? 'on' : 'off'}`,
        actorEmail: actor.email,
      });
    } else if (action === 'saveDomainFilters') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const f = (p.filters || {}) as Record<string, unknown>;
      const blockedDomains = Array.isArray(f.blockedDomains)
        ? f.blockedDomains
            .map((v) => String(v || '').trim().toLowerCase().slice(0, 120))
            .filter(Boolean)
            .slice(0, 100)
        : [];
      const blockedKeywords = Array.isArray(f.blockedKeywords)
        ? f.blockedKeywords
            .map((v) => String(v || '').trim().toLowerCase().slice(0, 120))
            .filter(Boolean)
            .slice(0, 100)
        : [];
      const blockMessage = String(
        f.blockMessage || 'This site is restricted by adamx.'
      ).slice(0, 300);
      const nextFilters = {
        blockedDomains,
        blockedKeywords,
        blockMessage,
        updatedBy: actor.email.slice(0, 120),
        updatedAt: now,
      };
      liveMirror.domainFilters = nextFilters;
      overrides.domainFilters = { data: nextFilters, updatedAt: now };
      appendLocalAuditLog({
        action: 'Updated content filters',
        category: 'config',
        targetEmail: '',
        details: `${blockedDomains.length} domains · ${blockedKeywords.length} keywords`,
        actorEmail: actor.email,
      });
    } else if (action === 'saveSpotlight') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const rawItems = Array.isArray(p.items) ? p.items : [];
      const items = rawItems
        .filter((it) => it && typeof it === 'object')
        .map((it) => {
          const obj = it as Record<string, unknown>;
          return {
            id: String(obj.id || makeDocId('spot')).slice(0, 64),
            title: String(obj.title || '').trim().slice(0, 80),
            url: String(obj.url || '').trim().slice(0, 400),
            description: String(obj.description || '').trim().slice(0, 180),
            badge: String(obj.badge || '').trim().slice(0, 32),
          };
        })
        .filter((it) => it.title && it.url)
        .slice(0, 12);
      const nextSpotlight = {
        items,
        updatedBy: actor.email.slice(0, 120),
        updatedAt: now,
      };
      liveMirror.spotlight = nextSpotlight;
      overrides.spotlight = { data: nextSpotlight, updatedAt: now };
      appendLocalAuditLog({
        action: 'Updated featured spotlight',
        category: 'config',
        targetEmail: '',
        details: `Saved ${items.length} spotlight item(s)`,
        actorEmail: actor.email,
      });
    } else if (action === 'resolveAppeal') {
      const appeal = (p.appeal || {}) as Record<string, unknown>;
      const appealId = String(appeal.id || '');
      const appealEmail = normalizeEmail(String(appeal.email || ''));
      const appealKey = emailToKey(appealEmail);
      const kind = appeal.kind === 'ban_appeal' ? 'ban_appeal' : 'whitelist_request';
      const decision = p.decision === 'approved' ? 'approved' : 'dismissed';
      const note = String(p.resolutionNote || '').trim().slice(0, 400);
      if (!isValidDocId(appealId) || !isValidDocId(appealKey)) {
        return { ok: false, status: 400, error: 'Invalid appeal.' };
      }
      if (decision === 'approved' && kind === 'whitelist_request' && !isAdmin) {
        return {
          ok: false,
          status: 403,
          error: 'Only full Admins can approve whitelist requests.',
        };
      }
      const existingAppeal = liveMirror.appeals.get(appealId) || appeal;
      const nextAppeal: Record<string, unknown> & { id: string } = {
        ...existingAppeal,
        id: appealId,
        status: decision,
        resolutionNote: note,
        resolvedBy: actor.email.slice(0, 120),
        updatedAt: now,
      };
      liveMirror.appeals.set(appealId, nextAppeal);
      overrides.appeals.set(appealId, { data: nextAppeal, updatedAt: now });
      overrides.deletedAppealIds.delete(appealId);

      if (decision === 'approved') {
        if (kind === 'whitelist_request') {
          const existingWl = liveMirror.whitelist.get(appealKey);
          const nextWl: Record<string, unknown> & { id: string } = existingWl
            ? {
                ...existingWl,
                id: appealKey,
                active: true,
                addedBy: actorKey,
                addedByEmail: actor.email,
                updatedAt: now,
              }
            : {
                id: appealKey,
                email: appealEmail,
                displayName: String(appeal.displayName || appealEmail.split('@')[0]).slice(0, 120),
                note: note || 'Approved from access request',
                active: true,
                addedBy: actorKey,
                addedByEmail: actor.email,
                createdAt: now,
                updatedAt: now,
              };
          liveMirror.whitelist.set(appealKey, nextWl);
          overrides.whitelist.set(appealKey, { data: nextWl, updatedAt: now });
          overrides.deletedWhitelistKeys.delete(appealKey);

          const existingUser = liveMirror.users.get(appealKey);
          if (existingUser) {
            const nextUser: Record<string, unknown> & { id: string } = {
              ...existingUser,
              id: appealKey,
              whitelisted: true,
              updatedAt: now,
            };
            liveMirror.users.set(appealKey, nextUser);
            overrides.users.set(appealKey, { data: nextUser, updatedAt: now });
          }
        } else {
          const existingUser = liveMirror.users.get(appealKey);
          if (existingUser) {
            const nextUser: Record<string, unknown> & { id: string } = {
              ...existingUser,
              id: appealKey,
              bans: {
                search: false,
                games: false,
                apps: false,
                history: false,
                settings: false,
                full: false,
              },
              banReason: '',
              banExpiresAt: 0,
              updatedAt: now,
            };
            liveMirror.users.set(appealKey, nextUser);
            overrides.users.set(appealKey, { data: nextUser, updatedAt: now });
          }
        }
      }
      appendLocalAuditLog({
        action: `${decision === 'approved' ? 'Approved' : 'Dismissed'} ${kind === 'whitelist_request' ? 'access request' : 'ban appeal'}`,
        category: 'appeal',
        targetEmail: appealEmail,
        details: note || `Appeal ${decision}`,
        actorEmail: actor.email,
      });
    } else if (action === 'deleteAppeal') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const appealId = String(p.appealId || '');
      if (!isValidDocId(appealId)) {
        return { ok: false, status: 400, error: 'Invalid appeal ID.' };
      }
      liveMirror.appeals.delete(appealId);
      overrides.appeals.delete(appealId);
      overrides.deletedAppealIds.set(appealId, now);
      appendLocalAuditLog({
        action: 'Deleted appeal record',
        category: 'appeal',
        targetEmail: String(p.email || ''),
        details: `Removed appeal ${appealId}`,
        actorEmail: actor.email,
      });
    } else if (action === 'issueCopyStrike') {
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email);
      if (!isValidEmail(email) || !isValidDocId(key) || isOwnerEmail(email)) {
        return { ok: false, status: 403, error: 'Cannot issue a copying strike to an Owner account.' };
      }
      const existingUser = liveMirror.users.get(key);
      const targetIsAdmin = isStandaloneAdminEmail(email) || existingUser?.role === 'admin';
      if (targetIsAdmin && !isOwner) {
        return {
          ok: false,
          status: 403,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can strike Admin accounts.',
        };
      }
      const reason = String(p.reason || '').trim().slice(0, 500);
      if (reason.length < 3) {
        return { ok: false, status: 400, error: 'Please include a clear violation reason.' };
      }
      const existingStrike = liveMirror.copyStrikes.get(key);
      const prevCount = existingStrike ? Math.max(0, Math.floor(Number(existingStrike.strikeCount || 0))) : 0;
      const strikeCount = Math.min(100, prevCount + 1);
      const displayName =
        String(p.displayName || existingUser?.displayName || existingStrike?.displayName || '')
          .trim()
          .slice(0, 120) || email.split('@')[0];
      const violationType = sanitizeViolationType(p.violationType);
      const leakLocation = String(p.leakLocation || '').trim().slice(0, 200);
      const adminNotes = String(p.adminNotes || '').trim().slice(0, 600);
      const enforcementMode = p.enforcementMode === 'warning' ? 'warning' : 'lockout';
      const requiredTasks = sanitizeCopyStrikeTasks(p.requiredTasks);

      const nextStrike: Record<string, unknown> & { id: string } = {
        id: key,
        emailKey: key,
        email,
        displayName,
        strikeCount,
        violationType,
        reason,
        leakLocation,
        adminNotes,
        enforcementMode,
        status: 'active',
        requiredTasks,
        completedTaskIds: [],
        deletionProof: '',
        sharedWithNote: '',
        pledgeText: '',
        agreedToTerms: false,
        submittedAt: 0,
        adminFeedback: '',
        issuedByEmail: actor.email,
        resolvedByEmail: '',
        resolvedAt: 0,
        createdAt: existingStrike ? toNum(existingStrike.createdAt) || now : now,
        updatedAt: now,
      };

      liveMirror.copyStrikes.set(key, nextStrike);
      overrides.copyStrikes.set(key, { data: nextStrike, updatedAt: now });
      overrides.deletedCopyStrikeKeys.delete(key);

      appendLocalAuditLog({
        action: `Issued Terms of Copying strike #${strikeCount}`,
        category: 'strike',
        targetEmail: email,
        details: `${enforcementMode === 'lockout' ? 'Lockout' : 'Warning'} · ${reason}`,
        actorEmail: actor.email,
      });
    } else if (action === 'reviewCopyStrike') {
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email);
      const decision = String(p.decision || '');
      if (
        !isValidEmail(email) ||
        !isValidDocId(key) ||
        (decision !== 'approve' && decision !== 'request_revision' && decision !== 'escalate_ban')
      ) {
        return { ok: false, status: 400, error: 'Invalid strike review request.' };
      }
      const existingStrike = liveMirror.copyStrikes.get(key);
      if (!existingStrike) {
        return { ok: false, status: 404, error: 'Copying strike record not found.' };
      }
      const adminFeedback = String(p.adminFeedback || '').trim().slice(0, 500);
      if (decision === 'approve') {
        const nextStrike: Record<string, unknown> & { id: string } = {
          ...existingStrike,
          id: key,
          status: 'resolved',
          adminFeedback: adminFeedback || 'Takedown verified and strike lifted.',
          resolvedByEmail: actor.email,
          resolvedAt: now,
          updatedAt: now,
        };
        liveMirror.copyStrikes.set(key, nextStrike);
        overrides.copyStrikes.set(key, { data: nextStrike, updatedAt: now });
        appendLocalAuditLog({
          action: 'Approved & lifted copying strike',
          category: 'strike',
          targetEmail: email,
          details: adminFeedback || 'Verified script deletion and restored access',
          actorEmail: actor.email,
        });
      } else if (decision === 'request_revision') {
        const feedback =
          adminFeedback ||
          'Please finish every required takedown step and explain clearly where you deleted the script.';
        const nextStrike: Record<string, unknown> & { id: string } = {
          ...existingStrike,
          id: key,
          status: 'revision_requested',
          adminFeedback: feedback,
          resolvedByEmail: '',
          resolvedAt: 0,
          updatedAt: now,
        };
        liveMirror.copyStrikes.set(key, nextStrike);
        overrides.copyStrikes.set(key, { data: nextStrike, updatedAt: now });
        appendLocalAuditLog({
          action: 'Requested more proof for copying strike',
          category: 'strike',
          targetEmail: email,
          details: feedback,
          actorEmail: actor.email,
        });
      } else {
        // Escalate strike to full ban
        const existingUser = liveMirror.users.get(key);
        const banReason = (
          adminFeedback ||
          `Escalated from Terms of Copying strike: ${String(existingStrike.reason || 'Unauthorized script sharing')}`
        ).slice(0, 400);
        const bans = {
          search: false,
          games: false,
          apps: false,
          history: false,
          settings: false,
          full: true,
        };
        const nextUser: Record<string, unknown> & { id: string } = existingUser
          ? {
              ...existingUser,
              id: key,
              bans,
              banReason,
              banExpiresAt: 0,
              updatedAt: now,
            }
          : {
              id: key,
              uid: key,
              email,
              displayName: String(existingStrike.displayName || email.split('@')[0]).slice(0, 120),
              role: 'viewer',
              whitelisted: false,
              bans,
              banReason,
              banExpiresAt: 0,
              online: false,
              currentSection: 'browser',
              lastActivity: 'Full ban escalated from copying strike',
              lastActiveAt: now,
              joinedAt: now,
              updatedAt: now,
            };
        liveMirror.users.set(key, nextUser);
        overrides.users.set(key, { data: nextUser, updatedAt: now });
        overrides.deletedUserKeys.delete(key);

        const nextStrike: Record<string, unknown> & { id: string } = {
          ...existingStrike,
          id: key,
          status: 'active',
          enforcementMode: 'lockout',
          adminFeedback: `Escalated to full ban. ${adminFeedback}`.trim().slice(0, 500),
          updatedAt: now,
        };
        liveMirror.copyStrikes.set(key, nextStrike);
        overrides.copyStrikes.set(key, { data: nextStrike, updatedAt: now });
        appendLocalAuditLog({
          action: 'Escalated copying strike to full ban',
          category: 'strike',
          targetEmail: email,
          details: banReason,
          actorEmail: actor.email,
        });
      }
    } else if (action === 'deleteCopyStrike') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email) || String(p.emailKey || '');
      if (!isValidDocId(key)) {
        return { ok: false, status: 400, error: 'Invalid strike target.' };
      }
      liveMirror.copyStrikes.delete(key);
      overrides.copyStrikes.delete(key);
      overrides.deletedCopyStrikeKeys.set(key, now);
      appendLocalAuditLog({
        action: 'Deleted copying strike record',
        category: 'strike',
        targetEmail: email || key,
        details: `Deleted strike record for ${email || key}`,
        actorEmail: actor.email,
      });
    } else if (action === 'syncCopyStrikeProof') {
      // Internal offline-queue sync helper (no-op locally since submit-proof already applied locally)
    } else {
      return { ok: false, status: 400, error: `Unknown admin action: ${action}` };
    }

    ensureStandaloneAdminState();
    schedulePersistState();
    scheduleSseBroadcast();
    return { ok: true };
  }

  async function executeAdminActionInFirestore(
    action: string,
    p: Record<string, unknown>,
    actor: { email: string; role: StaffRole },
    lease: OwnerRelayLease
  ): Promise<{ ok: true } | { ok: false; status: number; error: string; leaseExpired?: boolean }> {
    const isOwner = isOwnerEmail(actor.email);
    const isAdmin = isOwner || actor.role === 'admin' || isStandaloneAdminEmail(actor.email);
    const writes: unknown[] = [];
    const bestEffortWrites: unknown[] = [];

    if (action === 'upsertWhitelist') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email);
      if (!isValidEmail(email) || !isValidDocId(key)) {
        return { ok: false, status: 400, error: 'Invalid email address.' };
      }
      const displayName = String(p.displayName || '').trim().slice(0, 120);
      const note = String(p.note || '').trim().slice(0, 300);
      const active = p.active !== false;
      const existingWl = await fsGetDoc(`whitelist/${key}`, lease.idToken);
      if (existingWl.exists) {
        const preserveEmpty = Boolean(p.preserveEmptyFields);
        writes.push(
          buildPatchWrite(
            `whitelist/${key}`,
            {
              displayName: displayName || String(existingWl.data?.displayName || ''),
              note: preserveEmpty && !note ? String(existingWl.data?.note || '') : note,
              active,
              addedBy: lease.uid,
              addedByEmail: lease.email,
            },
            ['updatedAt']
          )
        );
      } else {
        writes.push(
          buildCreateWrite(
            `whitelist/${key}`,
            {
              email,
              displayName: displayName || email.split('@')[0],
              note,
              active,
              addedBy: lease.uid,
              addedByEmail: lease.email,
            },
            ['createdAt', 'updatedAt']
          )
        );
      }
      const existingUser = await fsGetDoc(`users/${key}`, lease.idToken);
      if (existingUser.exists) {
        bestEffortWrites.push(
          buildPatchWrite(`users/${key}`, { whitelisted: active }, ['updatedAt'])
        );
      }
      writes.push(
        buildAuditWrite({
          action: existingWl.exists
            ? active
              ? 'Enabled whitelist entry'
              : 'Paused whitelist entry'
            : 'Added email to whitelist',
          category: 'whitelist',
          targetEmail: email,
          details: note || `Whitelist active: ${active ? 'yes' : 'no'}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'deleteWhitelist') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email);
      if (
        !isValidDocId(key) ||
        isOwnerEmail(email) ||
        (isStandaloneAdminEmail(email) && !isOwner)
      ) {
        return { ok: false, status: 403, error: 'Only Owners can remove an Admin whitelist entry.' };
      }
      writes.push({ delete: `${docNamePrefix}/whitelist/${key}` });
      const existingUser = await fsGetDoc(`users/${key}`, lease.idToken);
      if (existingUser.exists) {
        bestEffortWrites.push(
          buildPatchWrite(`users/${key}`, { whitelisted: false }, ['updatedAt'])
        );
      }
      writes.push(
        buildAuditWrite({
          action: 'Removed from whitelist',
          category: 'whitelist',
          targetEmail: email,
          details: `Revoked whitelist access for ${email}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'updateUserBans' || action === 'banUserByEmail') {
      const email = normalizeEmail(
        String(
          action === 'banUserByEmail'
            ? p.email || ''
            : (p.targetUser as Record<string, unknown> | undefined)?.email || ''
        )
      );
      const key = emailToKey(email);
      if (!isValidEmail(email) || !isValidDocId(key) || isOwnerEmail(email)) {
        return { ok: false, status: 403, error: 'Owner accounts cannot be banned.' };
      }
      const existingUser = await fsGetDoc(`users/${key}`, lease.idToken);
      const targetIsAdmin =
        isStandaloneAdminEmail(email) || (existingUser.exists && existingUser.data?.role === 'admin');
      if (targetIsAdmin && !isOwner) {
        return {
          ok: false,
          status: 403,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can ban Admin accounts.',
        };
      }
      const rawBans = (p.bans || {}) as Record<string, unknown>;
      const bans = {
        search: Boolean(rawBans.search),
        games: Boolean(rawBans.games),
        apps: Boolean(rawBans.apps),
        history: Boolean(rawBans.history),
        settings: Boolean(rawBans.settings),
        full: Boolean(rawBans.full),
      };
      const banReason = String(p.banReason || '').trim().slice(0, 400);
      const banExpiresAt = Math.max(0, Math.floor(Number(p.banExpiresAt || 0) || 0));

      if (existingUser.exists) {
        writes.push(
          buildPatchWrite(`users/${key}`, { bans, banReason, banExpiresAt }, ['updatedAt'])
        );
      } else {
        if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
        const displayName =
          String(p.displayName || '').trim().slice(0, 120) || email.split('@')[0];
        writes.push(
          buildCreateWrite(
            `users/${key}`,
            {
              uid: key,
              email,
              displayName,
              role: 'viewer',
              whitelisted: false,
              bans,
              banReason,
              banExpiresAt,
              online: false,
              currentSection: 'browser',
              lastActivity: 'Restricted by admin',
            },
            ['lastActiveAt', 'joinedAt', 'updatedAt']
          )
        );
      }
      const activeFlags = Object.entries(bans)
        .filter(([, v]) => v)
        .map(([k]) => k);
      writes.push(
        buildAuditWrite({
          action: activeFlags.length ? 'Updated user restrictions' : 'Lifted all restrictions',
          category: 'ban',
          targetEmail: email,
          details: activeFlags.length
            ? `Restricted: ${activeFlags.join(', ')}${banReason ? ` · ${banReason}` : ''}`
            : 'Cleared all section/full bans',
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'deleteUser') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const target = (p.targetUser || {}) as Record<string, unknown>;
      const email = normalizeEmail(String(target.email || ''));
      const key = emailToKey(email);
      if (!isValidDocId(key) || isOwnerEmail(email)) {
        return { ok: false, status: 403, error: 'Owner accounts cannot be deleted.' };
      }
      const existingTarget = await fsGetDoc(`users/${key}`, lease.idToken);
      const targetIsAdmin =
        isStandaloneAdminEmail(email) ||
        (existingTarget.exists && existingTarget.data?.role === 'admin');
      if (targetIsAdmin && !isOwner) {
        return {
          ok: false,
          status: 403,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can delete Admin accounts.',
        };
      }
      revokeUser(email);
      writes.push({ delete: `${docNamePrefix}/users/${key}` });
      writes.push({ delete: `${docNamePrefix}/whitelist/${key}` });
      writes.push({ delete: `${docNamePrefix}/admins/${key}` });
      writes.push(
        buildAuditWrite({
          action: 'Deleted user record',
          category: 'whitelist',
          targetEmail: email,
          details: `Removed ${email} from directory, roles, and whitelist`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'updateUserRole' || action === 'assignRoleByEmail') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const email = normalizeEmail(
        String(
          action === 'assignRoleByEmail'
            ? p.email || ''
            : (p.targetUser as Record<string, unknown> | undefined)?.email || ''
        )
      );
      const newRole =
        p.newRole === 'admin' || p.newRole === 'moderator' || p.newRole === 'viewer'
          ? p.newRole
          : null;
      const key = emailToKey(email);
      if (!isValidEmail(email) || !isValidDocId(key) || !newRole || isOwnerEmail(email)) {
        return { ok: false, status: 400, error: 'Invalid role assignment.' };
      }
      const existingUser = await fsGetDoc(`users/${key}`, lease.idToken);
      const targetIsAdmin =
        isStandaloneAdminEmail(email) ||
        (existingUser.exists && existingUser.data?.role === 'admin');
      if (targetIsAdmin && !isOwner) {
        return {
          ok: false,
          status: 403,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can change an Admin role.',
        };
      }
      const displayName =
        String(
          action === 'assignRoleByEmail'
            ? p.displayName || ''
            : (p.targetUser as Record<string, unknown> | undefined)?.displayName || ''
        )
          .trim()
          .slice(0, 120) || email.split('@')[0];

      if (existingUser.exists) {
        writes.push(
          buildPatchWrite(
            `users/${key}`,
            {
              role: newRole,
              ...(newRole !== 'viewer' ? { whitelisted: true } : {}),
            },
            ['updatedAt']
          )
        );
      } else {
        writes.push(
          buildCreateWrite(
            `users/${key}`,
            {
              uid: key,
              email,
              displayName,
              role: newRole,
              whitelisted: true,
              bans: {
                search: false,
                games: false,
                apps: false,
                history: false,
                settings: false,
                full: false,
              },
              banReason: '',
              banExpiresAt: 0,
              online: false,
              currentSection: 'browser',
              lastActivity: `Assigned ${newRole} role`,
            },
            ['lastActiveAt', 'joinedAt', 'updatedAt']
          )
        );
      }

      if (newRole === 'viewer') {
        revokeUser(email);
        writes.push({ delete: `${docNamePrefix}/admins/${key}` });
      } else {
        const existingAdmin = await fsGetDoc(`admins/${key}`, lease.idToken);
        if (existingAdmin.exists) {
          writes.push(
            buildPatchWrite(
              `admins/${key}`,
              { role: newRole, email, grantedBy: actor.email },
              ['updatedAt']
            )
          );
        } else {
          writes.push(
            buildCreateWrite(
              `admins/${key}`,
              { uid: key, email, role: newRole, grantedBy: actor.email },
              ['createdAt', 'updatedAt']
            )
          );
        }
        const existingWl = await fsGetDoc(`whitelist/${key}`, lease.idToken);
        if (!existingWl.exists) {
          writes.push(
            buildCreateWrite(
              `whitelist/${key}`,
              {
                email,
                displayName,
                note: `Auto-whitelisted (${newRole})`,
                active: true,
                addedBy: lease.uid,
                addedByEmail: lease.email,
              },
              ['createdAt', 'updatedAt']
            )
          );
        } else if (!existingWl.data?.active) {
          writes.push(
            buildPatchWrite(
              `whitelist/${key}`,
              { active: true, addedBy: lease.uid, addedByEmail: lease.email },
              ['updatedAt']
            )
          );
        }
        const existingGrant = grants.get(key);
        if (existingGrant) {
          existingGrant.role = newRole;
        }
      }
      writes.push(
        buildAuditWrite({
          action: `Changed role to ${newRole}`,
          category: 'role',
          targetEmail: email,
          details: `Updated ${email} to ${newRole}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'saveAnnouncement') {
      const enabled = Boolean(p.enabled);
      const message = String(p.message || '').trim().slice(0, 400);
      const style = p.style === 'warning' || p.style === 'urgent' ? p.style : 'info';
      const linkText = String(p.linkText || '').trim().slice(0, 80);
      const linkUrl = String(p.linkUrl || '').trim().slice(0, 400);
      writes.push(
        buildCreateWrite(
          'announcements/current',
          {
            enabled,
            message,
            style,
            linkText,
            linkUrl,
            updatedBy: actor.email.slice(0, 120),
          },
          ['updatedAt']
        )
      );
      writes.push(
        buildAuditWrite({
          action: enabled ? 'Published live announcement' : 'Disabled live announcement',
          category: 'announcement',
          targetEmail: '',
          details: message || 'Banner disabled',
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'createUpdate') {
      const id =
        typeof p._docId === 'string' && isValidDocId(p._docId) ? p._docId : makeDocId('upd');
      const title = String(p.title || '').trim().slice(0, 140);
      const version = String(p.version || 'v1.0').trim().slice(0, 40);
      const dateLabel = String(p.dateLabel || '').trim().slice(0, 40) || 'Today';
      const description = String(p.description || '').trim().slice(0, 2000);
      const category =
        p.category === 'fix' ||
        p.category === 'security' ||
        p.category === 'announcement' ||
        p.category === 'games'
          ? p.category
          : 'feature';
      if (!title || !description) {
        return { ok: false, status: 400, error: 'Title and description are required.' };
      }
      writes.push(
        buildCreateWrite(
          `updates/${id}`,
          {
            title,
            version,
            dateLabel,
            description,
            category,
            pinned: Boolean(p.pinned),
            published: p.published !== false,
            authorUid: lease.uid,
            authorName: String(p.authorName || actor.email.split('@')[0]).slice(0, 120),
          },
          ['createdAt', 'updatedAt']
        )
      );
      writes.push(
        buildAuditWrite({
          action: 'Published update log entry',
          category: 'update',
          targetEmail: '',
          details: `${version} · ${title}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'updateUpdateEntry') {
      const id = String(p.id || '');
      if (!isValidDocId(id)) {
        return { ok: false, status: 400, error: 'Invalid update ID.' };
      }
      const patch = (p.patch || {}) as Record<string, unknown>;
      const allowed: Record<string, unknown> = {};
      if (typeof patch.title === 'string') allowed.title = patch.title.trim().slice(0, 140);
      if (typeof patch.version === 'string') allowed.version = patch.version.trim().slice(0, 40);
      if (typeof patch.dateLabel === 'string') allowed.dateLabel = patch.dateLabel.trim().slice(0, 40);
      if (typeof patch.description === 'string') allowed.description = patch.description.trim().slice(0, 2000);
      if (
        patch.category === 'feature' ||
        patch.category === 'fix' ||
        patch.category === 'security' ||
        patch.category === 'announcement' ||
        patch.category === 'games'
      ) {
        allowed.category = patch.category;
      }
      if (typeof patch.pinned === 'boolean') allowed.pinned = patch.pinned;
      if (typeof patch.published === 'boolean') allowed.published = patch.published;
      writes.push(buildPatchWrite(`updates/${id}`, allowed, ['updatedAt']));
      writes.push(
        buildAuditWrite({
          action: 'Updated changelog entry',
          category: 'update',
          targetEmail: '',
          details: `Edited update ${id}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'deleteUpdateEntry') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const id = String(p.id || '');
      if (!isValidDocId(id)) {
        return { ok: false, status: 400, error: 'Invalid update ID.' };
      }
      writes.push({ delete: `${docNamePrefix}/updates/${id}` });
      writes.push(
        buildAuditWrite({
          action: 'Deleted changelog entry',
          category: 'update',
          targetEmail: '',
          details: String(p.title || id).slice(0, 300),
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'saveSiteSettings') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const s = (p.settings || {}) as Record<string, unknown>;
      writes.push(
        buildCreateWrite(
          'siteConfig/settings',
          {
            requireWhitelist: s.requireWhitelist !== false,
            maintenanceMode: Boolean(s.maintenanceMode),
            maintenanceMessage: String(s.maintenanceMessage || '').slice(0, 400),
            allowBrowser: s.allowBrowser !== false,
            allowGames: s.allowGames !== false,
            allowApps: s.allowApps !== false,
            allowHistory: s.allowHistory !== false,
            allowSettings: s.allowSettings !== false,
            allowAppeals: s.allowAppeals !== false,
            updatedBy: actor.email.slice(0, 120),
          },
          ['updatedAt']
        )
      );
      writes.push(
        buildAuditWrite({
          action: 'Updated site settings',
          category: 'config',
          targetEmail: '',
          details: `Whitelist: ${s.requireWhitelist !== false ? 'on' : 'off'} · Maintenance: ${s.maintenanceMode ? 'on' : 'off'}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'saveDomainFilters') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const f = (p.filters || {}) as Record<string, unknown>;
      const blockedDomains = Array.isArray(f.blockedDomains)
        ? f.blockedDomains
            .map((v) => String(v || '').trim().toLowerCase().slice(0, 120))
            .filter(Boolean)
            .slice(0, 100)
        : [];
      const blockedKeywords = Array.isArray(f.blockedKeywords)
        ? f.blockedKeywords
            .map((v) => String(v || '').trim().toLowerCase().slice(0, 120))
            .filter(Boolean)
            .slice(0, 100)
        : [];
      const blockMessage = String(
        f.blockMessage || 'This site is restricted by adamx.'
      ).slice(0, 300);
      writes.push(
        buildCreateWrite(
          'siteConfig/filters',
          {
            blockedDomains,
            blockedKeywords,
            blockMessage,
            updatedBy: actor.email.slice(0, 120),
          },
          ['updatedAt']
        )
      );
      writes.push(
        buildAuditWrite({
          action: 'Updated content filters',
          category: 'config',
          targetEmail: '',
          details: `${blockedDomains.length} domains · ${blockedKeywords.length} keywords`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'saveSpotlight') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const rawItems = Array.isArray(p.items) ? p.items : [];
      const items = rawItems
        .filter((it) => it && typeof it === 'object')
        .map((it) => {
          const obj = it as Record<string, unknown>;
          return {
            id: String(obj.id || makeDocId('spot')).slice(0, 64),
            title: String(obj.title || '').trim().slice(0, 80),
            url: String(obj.url || '').trim().slice(0, 400),
            description: String(obj.description || '').trim().slice(0, 180),
            badge: String(obj.badge || '').trim().slice(0, 32),
          };
        })
        .filter((it) => it.title && it.url)
        .slice(0, 12);
      writes.push(
        buildCreateWrite(
          'siteConfig/spotlight',
          {
            items,
            updatedBy: actor.email.slice(0, 120),
          },
          ['updatedAt']
        )
      );
      writes.push(
        buildAuditWrite({
          action: 'Updated featured spotlight',
          category: 'config',
          targetEmail: '',
          details: `Saved ${items.length} spotlight item(s)`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'resolveAppeal') {
      const appeal = (p.appeal || {}) as Record<string, unknown>;
      const appealId = String(appeal.id || '');
      const appealEmail = normalizeEmail(String(appeal.email || ''));
      const appealKey = emailToKey(appealEmail);
      const kind = appeal.kind === 'ban_appeal' ? 'ban_appeal' : 'whitelist_request';
      const decision = p.decision === 'approved' ? 'approved' : 'dismissed';
      const note = String(p.resolutionNote || '').trim().slice(0, 400);
      if (!isValidDocId(appealId) || !isValidDocId(appealKey)) {
        return { ok: false, status: 400, error: 'Invalid appeal.' };
      }
      if (decision === 'approved' && kind === 'whitelist_request' && !isAdmin) {
        return {
          ok: false,
          status: 403,
          error: 'Only full Admins can approve whitelist requests.',
        };
      }
      writes.push(
        buildPatchWrite(
          `appeals/${appealId}`,
          {
            status: decision,
            resolutionNote: note,
            resolvedBy: actor.email.slice(0, 120),
          },
          ['updatedAt']
        )
      );
      if (decision === 'approved') {
        if (kind === 'whitelist_request') {
          const existingWl = await fsGetDoc(`whitelist/${appealKey}`, lease.idToken);
          if (existingWl.exists) {
            writes.push(
              buildPatchWrite(
                `whitelist/${appealKey}`,
                { active: true, addedBy: lease.uid, addedByEmail: lease.email },
                ['updatedAt']
              )
            );
          } else {
            writes.push(
              buildCreateWrite(
                `whitelist/${appealKey}`,
                {
                  email: appealEmail,
                  displayName: String(appeal.displayName || appealEmail.split('@')[0]).slice(0, 120),
                  note: note || 'Approved from access request',
                  active: true,
                  addedBy: lease.uid,
                  addedByEmail: lease.email,
                },
                ['createdAt', 'updatedAt']
              )
            );
          }
          const existingUser = await fsGetDoc(`users/${appealKey}`, lease.idToken);
          if (existingUser.exists) {
            writes.push(buildPatchWrite(`users/${appealKey}`, { whitelisted: true }, ['updatedAt']));
          }
        } else {
          const existingUser = await fsGetDoc(`users/${appealKey}`, lease.idToken);
          if (existingUser.exists) {
            writes.push(
              buildPatchWrite(
                `users/${appealKey}`,
                {
                  bans: {
                    search: false,
                    games: false,
                    apps: false,
                    history: false,
                    settings: false,
                    full: false,
                  },
                  banReason: '',
                  banExpiresAt: 0,
                },
                ['updatedAt']
              )
            );
          }
        }
      }
      writes.push(
        buildAuditWrite({
          action: `${decision === 'approved' ? 'Approved' : 'Dismissed'} ${kind === 'whitelist_request' ? 'access request' : 'ban appeal'}`,
          category: 'appeal',
          targetEmail: appealEmail,
          details: note || `Appeal ${decision}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'deleteAppeal') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const appealId = String(p.appealId || '');
      if (!isValidDocId(appealId)) {
        return { ok: false, status: 400, error: 'Invalid appeal ID.' };
      }
      writes.push({ delete: `${docNamePrefix}/appeals/${appealId}` });
      writes.push(
        buildAuditWrite({
          action: 'Deleted appeal record',
          category: 'appeal',
          targetEmail: String(p.email || ''),
          details: `Removed appeal ${appealId}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'issueCopyStrike') {
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email);
      if (!isValidEmail(email) || !isValidDocId(key) || isOwnerEmail(email)) {
        return { ok: false, status: 403, error: 'Cannot issue a copying strike to an Owner account.' };
      }
      const [existingUser, existingStrike] = await Promise.all([
        fsGetDoc(`users/${key}`, lease.idToken),
        fsGetDoc(`copyStrikes/${key}`, lease.idToken),
      ]);
      const targetIsAdmin =
        isStandaloneAdminEmail(email) ||
        (existingUser.exists && existingUser.data?.role === 'admin');
      if (targetIsAdmin && !isOwner) {
        return {
          ok: false,
          status: 403,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can strike Admin accounts.',
        };
      }
      const reason = String(p.reason || '').trim().slice(0, 500);
      if (reason.length < 3) {
        return { ok: false, status: 400, error: 'Please include a clear violation reason.' };
      }
      const prevCount = existingStrike.exists
        ? Math.max(0, Math.floor(Number(existingStrike.data?.strikeCount || 0)))
        : 0;
      const strikeCount = Math.min(100, prevCount + 1);
      const displayName =
        String(
          p.displayName ||
            existingUser.data?.displayName ||
            existingStrike.data?.displayName ||
            ''
        )
          .trim()
          .slice(0, 120) || email.split('@')[0];
      const violationType = sanitizeViolationType(p.violationType);
      const leakLocation = String(p.leakLocation || '').trim().slice(0, 200);
      const adminNotes = String(p.adminNotes || '').trim().slice(0, 600);
      const enforcementMode = p.enforcementMode === 'warning' ? 'warning' : 'lockout';
      const requiredTasks = sanitizeCopyStrikeTasks(p.requiredTasks);

      const fields = {
        displayName,
        strikeCount,
        violationType,
        reason,
        leakLocation,
        adminNotes,
        enforcementMode,
        status: 'active',
        requiredTasks,
        completedTaskIds: [],
        deletionProof: '',
        sharedWithNote: '',
        pledgeText: '',
        agreedToTerms: false,
        submittedAt: 0,
        adminFeedback: '',
        issuedByEmail: actor.email,
        resolvedByEmail: '',
        resolvedAt: 0,
      };

      if (existingStrike.exists) {
        writes.push(buildPatchWrite(`copyStrikes/${key}`, fields, ['updatedAt']));
      } else {
        writes.push(
          buildCreateWrite(
            `copyStrikes/${key}`,
            { emailKey: key, email, ...fields },
            ['createdAt', 'updatedAt']
          )
        );
      }

      writes.push(
        buildAuditWrite({
          action: `Issued Terms of Copying strike #${strikeCount}`,
          category: 'strike',
          targetEmail: email,
          details: `${enforcementMode === 'lockout' ? 'Lockout' : 'Warning'} · ${reason}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'reviewCopyStrike') {
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email);
      const decision = String(p.decision || '');
      if (
        !isValidEmail(email) ||
        !isValidDocId(key) ||
        (decision !== 'approve' && decision !== 'request_revision' && decision !== 'escalate_ban')
      ) {
        return { ok: false, status: 400, error: 'Invalid strike review request.' };
      }
      const existingStrike = await fsGetDoc(`copyStrikes/${key}`, lease.idToken);
      if (!existingStrike.exists) {
        return { ok: false, status: 404, error: 'Copying strike record not found.' };
      }
      const adminFeedback = String(p.adminFeedback || '').trim().slice(0, 500);
      const nowMs = Date.now();
      if (decision === 'approve') {
        writes.push(
          buildPatchWrite(
            `copyStrikes/${key}`,
            {
              status: 'resolved',
              adminFeedback: adminFeedback || 'Takedown verified and strike lifted.',
              resolvedByEmail: actor.email,
              resolvedAt: nowMs,
            },
            ['updatedAt']
          )
        );
        writes.push(
          buildAuditWrite({
            action: 'Approved & lifted copying strike',
            category: 'strike',
            targetEmail: email,
            details: adminFeedback || 'Verified script deletion and restored access',
            lease,
            delegatedEmail: actor.email,
          })
        );
      } else if (decision === 'request_revision') {
        const feedback =
          adminFeedback ||
          'Please finish every required takedown step and explain clearly where you deleted the script.';
        writes.push(
          buildPatchWrite(
            `copyStrikes/${key}`,
            {
              status: 'revision_requested',
              adminFeedback: feedback,
              resolvedByEmail: '',
              resolvedAt: 0,
            },
            ['updatedAt']
          )
        );
        writes.push(
          buildAuditWrite({
            action: 'Requested more proof for copying strike',
            category: 'strike',
            targetEmail: email,
            details: feedback,
            lease,
            delegatedEmail: actor.email,
          })
        );
      } else {
        const existingUser = await fsGetDoc(`users/${key}`, lease.idToken);
        const banReason = (
          adminFeedback ||
          `Escalated from Terms of Copying strike: ${String(existingStrike.data?.reason || 'Unauthorized script sharing')}`
        ).slice(0, 400);
        const bans = {
          search: false,
          games: false,
          apps: false,
          history: false,
          settings: false,
          full: true,
        };
        if (existingUser.exists) {
          writes.push(
            buildPatchWrite(`users/${key}`, { bans, banReason, banExpiresAt: 0 }, ['updatedAt'])
          );
        } else {
          writes.push(
            buildCreateWrite(
              `users/${key}`,
              {
                uid: key,
                email,
                displayName: String(existingStrike.data?.displayName || email.split('@')[0]).slice(0, 120),
                role: 'viewer',
                whitelisted: false,
                bans,
                banReason,
                banExpiresAt: 0,
                online: false,
                currentSection: 'browser',
                lastActivity: 'Full ban escalated from copying strike',
              },
              ['lastActiveAt', 'joinedAt', 'updatedAt']
            )
          );
        }
        writes.push(
          buildPatchWrite(
            `copyStrikes/${key}`,
            {
              status: 'active',
              enforcementMode: 'lockout',
              adminFeedback: `Escalated to full ban. ${adminFeedback}`.trim().slice(0, 500),
            },
            ['updatedAt']
          )
        );
        writes.push(
          buildAuditWrite({
            action: 'Escalated copying strike to full ban',
            category: 'strike',
            targetEmail: email,
            details: banReason,
            lease,
            delegatedEmail: actor.email,
          })
        );
      }
    } else if (action === 'deleteCopyStrike') {
      if (!isAdmin) return { ok: false, status: 403, error: 'This action requires full Admin role.' };
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email) || String(p.emailKey || '');
      if (!isValidDocId(key)) {
        return { ok: false, status: 400, error: 'Invalid strike target.' };
      }
      writes.push({ delete: `${docNamePrefix}/copyStrikes/${key}` });
      writes.push(
        buildAuditWrite({
          action: 'Deleted copying strike record',
          category: 'strike',
          targetEmail: email || key,
          details: `Deleted strike record for ${email || key}`,
          lease,
          delegatedEmail: actor.email,
        })
      );
    } else if (action === 'syncCopyStrikeProof') {
      const email = normalizeEmail(String(p.email || ''));
      const key = emailToKey(email);
      if (!isValidDocId(key)) {
        return { ok: true };
      }
      const existingStrike = await fsGetDoc(`copyStrikes/${key}`, lease.idToken);
      if (existingStrike.exists && (existingStrike.data?.status === 'active' || existingStrike.data?.status === 'revision_requested')) {
        writes.push(
          buildPatchWrite(
            `copyStrikes/${key}`,
            {
              status: 'pending_review',
              completedTaskIds: Array.isArray(p.completedTaskIds) ? p.completedTaskIds.slice(0, 8) : [],
              deletionProof: String(p.deletionProof || '').slice(0, 1000),
              sharedWithNote: String(p.sharedWithNote || '').slice(0, 500),
              pledgeText: String(p.pledgeText || '').slice(0, 100),
              agreedToTerms: true,
              submittedAt: Math.max(1, Math.floor(Number(p.submittedAt || Date.now()))),
            },
            ['updatedAt']
          )
        );
      } else {
        return { ok: true };
      }
    } else {
      return { ok: false, status: 400, error: `Unknown admin action: ${action}` };
    }

    const commitRes = await fsCommit(writes, lease.idToken);
    if (!commitRes.ok) {
      if (commitRes.status === 401) {
        ownerLease = null;
        return {
          ok: false,
          status: 401,
          error: 'Owner verification lease expired.',
          leaseExpired: true,
        };
      }
      return {
        ok: false,
        status: commitRes.status === 403 ? 403 : 502,
        error: commitRes.errorText || 'Failed to save admin action.',
      };
    }

    if (bestEffortWrites.length > 0) {
      void fsCommit(bestEffortWrites, lease.idToken).catch(() => {});
    }

    return { ok: true };
  }

  async function ensureStandaloneAdminsInFirestore(lease: OwnerRelayLease): Promise<void> {
    for (const { email, role, label } of getAllStandaloneStaffEntries()) {
      const key = emailToKey(email);
      try {
        const [uDoc, aDoc, wlDoc, gDoc] = await Promise.all([
          fsGetDoc(`users/${key}`, lease.idToken),
          fsGetDoc(`admins/${key}`, lease.idToken),
          fsGetDoc(`whitelist/${key}`, lease.idToken),
          fsGetDoc(`staffGrants/${key}`, lease.idToken),
        ]);
        const writes: unknown[] = [];
        if (uDoc.exists) {
          if (uDoc.data?.role !== role || uDoc.data?.whitelisted !== true) {
            writes.push(
              buildPatchWrite(
                `users/${key}`,
                {
                  role,
                  whitelisted: true,
                  bans: {
                    search: false,
                    games: false,
                    apps: false,
                    history: false,
                    settings: false,
                    full: false,
                  },
                  banReason: '',
                  banExpiresAt: 0,
                },
                ['updatedAt']
              )
            );
          }
        } else {
          writes.push(
            buildCreateWrite(
              `users/${key}`,
              {
                uid: key,
                email,
                displayName: email.split('@')[0],
                role,
                whitelisted: true,
                bans: {
                  search: false,
                  games: false,
                  apps: false,
                  history: false,
                  settings: false,
                  full: false,
                },
                banReason: '',
                banExpiresAt: 0,
                online: false,
                currentSection: 'browser',
                lastActivity: label,
              },
              ['lastActiveAt', 'joinedAt', 'updatedAt']
            )
          );
        }

        if (!aDoc.exists || aDoc.data?.role !== role) {
          writes.push(
            aDoc.exists
              ? buildPatchWrite(
                  `admins/${key}`,
                  { role, email, grantedBy: lease.email },
                  ['updatedAt']
                )
              : buildCreateWrite(
                  `admins/${key}`,
                  { uid: key, email, role, grantedBy: lease.email },
                  ['createdAt', 'updatedAt']
                )
          );
        }

        if (!wlDoc.exists || wlDoc.data?.active !== true) {
          writes.push(
            wlDoc.exists
              ? buildPatchWrite(
                  `whitelist/${key}`,
                  { active: true, addedBy: lease.uid, addedByEmail: lease.email },
                  ['updatedAt']
                )
              : buildCreateWrite(
                  `whitelist/${key}`,
                  {
                    email,
                    displayName: String(uDoc.data?.displayName || email.split('@')[0]).slice(0, 120),
                    note: label,
                    active: true,
                    addedBy: lease.uid,
                    addedByEmail: lease.email,
                  },
                  ['createdAt', 'updatedAt']
                )
          );
        }

        if (!gDoc.exists || gDoc.data?.active !== true || gDoc.data?.role !== role) {
          writes.push(
            gDoc.exists
              ? buildPatchWrite(
                  `staffGrants/${key}`,
                  { role, active: true, verifiedBy: lease.email },
                  ['updatedAt']
                )
              : buildCreateWrite(
                  `staffGrants/${key}`,
                  { email, role, active: true, verifiedBy: lease.email },
                  ['verifiedAt', 'updatedAt']
                )
          );
        }

        if (writes.length > 0) {
          await fsCommit(writes, lease.idToken);
        }
      } catch {
        // Retry on next Owner lease refresh
      }
    }
  }

  async function flushPendingOpsToFirestore(lease: OwnerRelayLease): Promise<void> {
    if (isFlushingPendingOps) return;
    isFlushingPendingOps = true;
    try {
      if (!standaloneSyncDoneForLease) {
        await ensureStandaloneAdminsInFirestore(lease);
        standaloneSyncDoneForLease = true;
      }

      if (pendingFirestoreOps.length === 0) return;

      const remaining: PendingFirestoreOp[] = [];
      let flushedAny = false;
      for (let i = 0; i < pendingFirestoreOps.length; i++) {
        const op = pendingFirestoreOps[i];
        const res = await executeAdminActionInFirestore(
          op.action,
          op.params,
          { email: op.actorEmail, role: op.actorRole },
          lease
        );
        if (res.ok) {
          flushedAny = true;
        } else if (res.leaseExpired) {
          remaining.push(...pendingFirestoreOps.slice(i));
          break;
        } else if (res.status >= 500 || res.status === 0) {
          remaining.push(op);
        }
      }
      pendingFirestoreOps = remaining;
      if (pendingFirestoreOps.length === 0) {
        overrides.users.clear();
        overrides.deletedUserKeys.clear();
        overrides.whitelist.clear();
        overrides.deletedWhitelistKeys.clear();
        overrides.appeals.clear();
        overrides.deletedAppealIds.clear();
        overrides.updates.clear();
        overrides.deletedUpdateIds.clear();
        overrides.announcement = null;
        overrides.siteSettings = null;
        overrides.domainFilters = null;
        overrides.spotlight = null;
      }
      schedulePersistState();
      if (flushedAny) {
        await refreshMirrorFromFirestore(lease.idToken);
        scheduleSseBroadcast();
      }
    } finally {
      isFlushingPendingOps = false;
    }
  }

  // ============================================================================
  // Owner Endpoints (Strictly Require Google-Verified Owner: adamfavipad@gmail.com)
  // ============================================================================

  // 1. Refresh owner relay lease, hydrate permanent Firestore grants & fetch live requests
  app.post('/api/staff/owner-lease', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const owner = await verifyGoogleOwnerToken(idToken);
    if (!owner) {
      res.status(403).json({
        ok: false,
        error: `Only the Google-verified Owner (${BOOTSTRAPPED_ADMIN_EMAIL}) can manage staff verification.`,
      });
      return;
    }
    updateOwnerLeaseFromOwner(idToken, owner);
    const activeLease = getActiveOwnerLease();
    if (activeLease) {
      void flushPendingOpsToFirestore(activeLease);
    }
    await hydrateGrantsFromFirestore(idToken);
    // Avoid scanning 6+ entire Firestore collections on every Owner login;
    // Owner's Admin Panel pushes live state via /api/staff/owner-sync when opened,
    // and delegated staff hydrate on demand if liveMirror is empty.
    res.json({
      ok: true,
      leaseActive: true,
      leaseExpiresAt: ownerLease?.expiresAt || owner.expMs,
      pendingRequests: listPendingRequestsForOwner(),
      grants: listGrantsForOwner(),
    });
  });

  app.get('/api/staff/owner-state', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const owner = await verifyGoogleOwnerToken(idToken);
    if (!owner) {
      res.status(403).json({
        ok: false,
        error: `Only the Google-verified Owner (${BOOTSTRAPPED_ADMIN_EMAIL}) can view verification requests.`,
      });
      return;
    }
    updateOwnerLeaseFromOwner(idToken, owner);
    const activeLease = getActiveOwnerLease();
    if (activeLease && (pendingFirestoreOps.length > 0 || !standaloneSyncDoneForLease)) {
      void flushPendingOpsToFirestore(activeLease);
    }
    await hydrateGrantsFromFirestore(idToken);
    res.json({
      ok: true,
      leaseActive: true,
      leaseExpiresAt: ownerLease?.expiresAt || owner.expMs,
      pendingRequests: listPendingRequestsForOwner(),
      grants: listGrantsForOwner(),
    });
  });

  // 1b. Owner pushes live Firestore onSnapshot state into server mirror for instant delegated Admin Panel sync
  app.post('/api/staff/owner-sync', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const owner = await verifyGoogleOwnerToken(idToken);
    if (!owner) {
      res.status(403).json({
        ok: false,
        error: `Only the Google-verified Owner (${BOOTSTRAPPED_ADMIN_EMAIL}) can sync live admin state.`,
      });
      return;
    }
    updateOwnerLeaseFromOwner(idToken, owner);
    const activeLease = getActiveOwnerLease();
    if (activeLease && (pendingFirestoreOps.length > 0 || !standaloneSyncDoneForLease)) {
      void flushPendingOpsToFirestore(activeLease);
    }

    const body = parseJsonBody<{
      users?: Array<Record<string, unknown> & { id?: string; uid?: string; email?: string }>;
      whitelist?: Array<Record<string, unknown> & { id?: string; email?: string }>;
      appeals?: Array<Record<string, unknown> & { id?: string }>;
      copyStrikes?: Array<Record<string, unknown> & { id?: string; emailKey?: string; email?: string }>;
      auditLogs?: Array<Record<string, unknown> & { id?: string }>;
      updates?: Array<Record<string, unknown> & { id?: string }>;
      announcement?: Record<string, unknown> | null;
      siteSettings?: Record<string, unknown> | null;
      domainFilters?: Record<string, unknown> | null;
      spotlight?: Record<string, unknown> | null;
    }>(req);

    if (body && typeof body === 'object') {
      if (Array.isArray(body.users)) {
        const seen = new Set<string>();
        for (const raw of body.users.slice(0, 300)) {
          if (!raw || typeof raw !== 'object') continue;
          const email = normalizeEmail(String(raw.email || ''));
          const id = String(raw.id || raw.uid || (email ? emailToKey(email) : ''));
          if (!id) continue;
          seen.add(id);
          mergeUserRecord({ ...raw, id });
        }
        if (seen.size > 0) {
          for (const existingKey of Array.from(liveMirror.users.keys())) {
            if (!seen.has(existingKey) && !overrides.users.has(existingKey) && !STANDALONE_ADMIN_KEY_SET.has(existingKey)) {
              liveMirror.users.delete(existingKey);
            }
          }
        }
      }
      if (Array.isArray(body.whitelist)) {
        liveMirror.whitelist.clear();
        for (const raw of body.whitelist.slice(0, 300)) {
          if (!raw || typeof raw !== 'object') continue;
          const email = normalizeEmail(String(raw.email || ''));
          const id = String(raw.id || (email ? emailToKey(email) : ''));
          if (!id) continue;
          liveMirror.whitelist.set(id, { ...raw, id });
        }
      }
      if (Array.isArray(body.appeals)) {
        liveMirror.appeals.clear();
        for (const raw of body.appeals.slice(0, 200)) {
          if (!raw || typeof raw !== 'object') continue;
          const id = String(raw.id || '');
          if (!id) continue;
          liveMirror.appeals.set(id, { ...raw, id });
        }
      }
      if (Array.isArray(body.copyStrikes)) {
        liveMirror.copyStrikes.clear();
        for (const raw of body.copyStrikes.slice(0, 200)) {
          if (!raw || typeof raw !== 'object') continue;
          const email = normalizeEmail(String(raw.email || ''));
          const id = String(raw.id || raw.emailKey || (email ? emailToKey(email) : ''));
          if (!id) continue;
          liveMirror.copyStrikes.set(id, { ...raw, id });
        }
      }
      if (Array.isArray(body.auditLogs)) {
        liveMirror.auditLogs = body.auditLogs
          .slice(0, 200)
          .filter((item): item is Record<string, unknown> & { id: string } => Boolean(item && typeof item === 'object' && item.id));
      }
      if (Array.isArray(body.updates)) {
        liveMirror.updates = body.updates
          .slice(0, 120)
          .filter((item): item is Record<string, unknown> & { id: string } => Boolean(item && typeof item === 'object' && item.id));
      }
      if ('announcement' in body) liveMirror.announcement = body.announcement ?? null;
      if ('siteSettings' in body) liveMirror.siteSettings = body.siteSettings ?? null;
      if ('domainFilters' in body) liveMirror.domainFilters = body.domainFilters ?? null;
      if ('spotlight' in body) liveMirror.spotlight = body.spotlight ?? null;

      applyOverridesToMirror();
      liveMirror.lastOwnerSyncAt = Date.now();
      schedulePersistState();
      scheduleSseBroadcast();
    }

    res.json({ ok: true, syncedUsers: liveMirror.users.size });
  });

  // 2. Owner clicks "Verify for them" -> grants delegated verification & generates 1-time Staff Code
  app.post('/api/staff/owner-grant', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const owner = await verifyGoogleOwnerToken(idToken);
    if (!owner) {
      res.status(403).json({
        ok: false,
        error: `Only the Google-verified Owner (${BOOTSTRAPPED_ADMIN_EMAIL}) can verify for other staff.`,
      });
      return;
    }
    updateOwnerLeaseFromOwner(idToken, owner);

    const body = parseJsonBody<{
      email?: string;
      role?: StaffRole;
      generateCode?: boolean;
    }>(req);
    const email = normalizeEmail(String(body?.email || ''));
    const key = email ? emailToKey(email) : '';
    if (!email || !isValidEmail(email) || !isValidDocId(key)) {
      res.status(400).json({ ok: false, error: 'Invalid staff email address.' });
      return;
    }
    if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
      res.status(400).json({ ok: false, error: 'The primary owner verifies with Google directly.' });
      return;
    }

    // Confirm target email actually holds an admin or moderator role in Firestore
    const adminDoc = await fsGetDoc(`admins/${key}`, idToken);
    let firestoreRole: StaffRole | null =
      adminDoc.exists && adminDoc.data?.role === 'admin'
        ? 'admin'
        : adminDoc.exists && adminDoc.data?.role === 'moderator'
        ? 'moderator'
        : null;
    if (!firestoreRole) {
      const userDoc = await fsGetDoc(`users/${key}`);
      if (userDoc.exists && userDoc.data?.role === 'admin') {
        firestoreRole = 'admin';
      } else if (userDoc.exists && userDoc.data?.role === 'moderator') {
        firestoreRole = 'moderator';
      }
    }
    if (!firestoreRole) {
      res.status(400).json({
        ok: false,
        error: `${email} does not currently have an Admin or Moderator role.`,
      });
      return;
    }

    const shouldGenCode = body?.generateCode !== false;
    const existing = grants.get(key);
    let plainCode: string | null = null;
    let codeHash = existing?.codeHash || null;
    let codeSalt = existing?.codeSalt || null;

    if (shouldGenCode || !codeHash) {
      plainCode = generateStaffCode();
      codeSalt = crypto.randomBytes(16).toString('hex');
      codeHash = hashSecret(normalizeStaffCode(plainCode), codeSalt);
    }

    const record: OwnerGrantRecord = {
      email,
      emailKey: key,
      role: firestoreRole,
      verifiedBy: owner.email,
      verifiedAt: existing?.verifiedAt || Date.now(),
      codeHash,
      codeSalt,
      activeSessions: existing?.activeSessions || 0,
    };
    revokedBefore.delete(key);
    grants.set(key, record);

    // Persist permanent grant to Firestore so it survives reloads & restarts until Owner unverifies
    await persistStaffGrantToFirestore({
      email,
      emailKey: key,
      role: firestoreRole,
      verifiedBy: owner.email,
      idToken,
    });

    // Also auto-approve any currently waiting verification requests for this email!
    const now = Date.now();
    for (const reqItem of pendingRequests.values()) {
      if (reqItem.emailKey === key && reqItem.status === 'pending' && now <= reqItem.expiresAt) {
        const exp = now + STAFF_SESSION_TTL_MS;
        reqItem.approvedToken = signDelegatedToken({
          email,
          emailKey: key,
          role: firestoreRole,
          verifiedBy: owner.email,
          iat: now,
          exp,
        });
        reqItem.approvedBy = owner.email;
        reqItem.approvedRole = firestoreRole;
        reqItem.approvedExpiresAt = exp;
        reqItem.status = 'approved';
        record.activeSessions += 1;
      }
    }

    res.json({
      ok: true,
      verificationCode: plainCode,
      grant: {
        email: record.email,
        emailKey: record.emailKey,
        role: record.role,
        verifiedBy: record.verifiedBy,
        verifiedAt: record.verifiedAt,
        hasCode: Boolean(record.codeHash),
        activeSessions: record.activeSessions,
      },
      pendingRequests: listPendingRequestsForOwner(),
      grants: listGrantsForOwner(),
    });
  });

  // 3. Owner approves or denies a live "Request Owner Verification"
  app.post('/api/staff/owner-approve-request', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const admin = await verifyGoogleOwnerToken(idToken);
    if (!admin) {
      res.status(403).json({
        ok: false,
        error: `Only the Google-verified Owner (${BOOTSTRAPPED_ADMIN_EMAIL}) can approve staff verification.`,
      });
      return;
    }
    updateOwnerLeaseFromOwner(idToken, admin);

    const body = parseJsonBody<{ requestId?: string; approve?: boolean }>(req);
    const requestId = String(body?.requestId || '').trim();
    const approve = Boolean(body?.approve);
    const reqItem = pendingRequests.get(requestId);
    if (!reqItem || reqItem.status !== 'pending' || Date.now() > reqItem.expiresAt) {
      res.status(404).json({ ok: false, error: 'Verification request expired or not found.' });
      return;
    }

    if (!approve) {
      reqItem.status = 'denied';
      res.json({
        ok: true,
        pendingRequests: listPendingRequestsForOwner(),
        grants: listGrantsForOwner(),
      });
      return;
    }

    // Confirm target email still holds Admin or Moderator role in Firestore
    const adminDoc = await fsGetDoc(`admins/${reqItem.emailKey}`, idToken);
    let firestoreRole: StaffRole | null =
      adminDoc.exists && adminDoc.data?.role === 'admin'
        ? 'admin'
        : adminDoc.exists && adminDoc.data?.role === 'moderator'
        ? 'moderator'
        : null;
    if (!firestoreRole) {
      const userDoc = await fsGetDoc(`users/${reqItem.emailKey}`);
      if (userDoc.exists && userDoc.data?.role === 'admin') {
        firestoreRole = 'admin';
      } else if (userDoc.exists && userDoc.data?.role === 'moderator') {
        firestoreRole = 'moderator';
      }
    }
    if (!firestoreRole) {
      reqItem.status = 'denied';
      res.status(400).json({
        ok: false,
        error: `${reqItem.email} no longer holds an Admin or Moderator role.`,
      });
      return;
    }

    const now = Date.now();
    const exp = now + STAFF_SESSION_TTL_MS;
    const existing = grants.get(reqItem.emailKey);
    const record: OwnerGrantRecord = {
      email: reqItem.email,
      emailKey: reqItem.emailKey,
      role: firestoreRole,
      verifiedBy: admin.email,
      verifiedAt: existing?.verifiedAt || now,
      codeHash: existing?.codeHash || null,
      codeSalt: existing?.codeSalt || null,
      activeSessions: (existing?.activeSessions || 0) + 1,
    };
    revokedBefore.delete(reqItem.emailKey);
    grants.set(reqItem.emailKey, record);

    await persistStaffGrantToFirestore({
      email: reqItem.email,
      emailKey: reqItem.emailKey,
      role: firestoreRole,
      verifiedBy: admin.email,
      idToken,
    });

    reqItem.approvedToken = signDelegatedToken({
      email: reqItem.email,
      emailKey: reqItem.emailKey,
      role: firestoreRole,
      verifiedBy: admin.email,
      iat: now,
      exp,
    });
    reqItem.approvedBy = admin.email;
    reqItem.approvedRole = firestoreRole;
    reqItem.approvedExpiresAt = exp;
    reqItem.status = 'approved';

    res.json({
      ok: true,
      pendingRequests: listPendingRequestsForOwner(),
      grants: listGrantsForOwner(),
    });
  });

  // 4. Owner revokes (unverifies) a staff member's permanent delegated verification immediately
  app.post('/api/staff/owner-revoke', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const idToken = extractBearerToken(req);
    const admin = await verifyGoogleOwnerToken(idToken);
    if (!admin) {
      res.status(403).json({
        ok: false,
        error: `Only the Google-verified Owner (${BOOTSTRAPPED_ADMIN_EMAIL}) can revoke verification.`,
      });
      return;
    }
    updateOwnerLeaseFromOwner(idToken, admin);

    const body = parseJsonBody<{ email?: string }>(req);
    const email = normalizeEmail(String(body?.email || ''));
    const key = email ? emailToKey(email) : '';
    if (!email || !key) {
      res.status(400).json({ ok: false, error: 'Missing email.' });
      return;
    }
    revokeUser(email);
    await deleteStaffGrantFromFirestore(key, idToken);
    res.json({
      ok: true,
      pendingRequests: listPendingRequestsForOwner(),
      grants: listGrantsForOwner(),
    });
  });

  // ============================================================================
  // Promoted Staff Verification Endpoints (Zero Google OAuth Needed)
  // ============================================================================

  // 5. Promoted staff requests live Owner verification (shows 6-digit pairing code)
  app.post('/api/staff/verify-request', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    pruneExpiredRequests();
    const body = parseJsonBody<{ email?: string; displayName?: string }>(req);
    const email = normalizeEmail(String(body?.email || ''));
    const key = email ? emailToKey(email) : '';
    if (!email || !isValidEmail(email) || !isValidDocId(key)) {
      res.status(400).json({ ok: false, error: 'Valid staff email required.' });
      return;
    }
    if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
      res.status(403).json({
        ok: false,
        error: `Owner account (${BOOTSTRAPPED_ADMIN_EMAIL}) must verify directly with Google Sign-In.`,
      });
      return;
    }

    // Verify user actually has admin or moderator role in Firestore before creating a request
    const userDoc = await fsGetDoc(`users/${key}`);
    const role =
      userDoc.exists && userDoc.data?.role === 'admin'
        ? 'admin'
        : userDoc.exists && userDoc.data?.role === 'moderator'
        ? 'moderator'
        : null;
    if (!role) {
      res.status(403).json({
        ok: false,
        error: 'Only accounts promoted to Admin or Moderator can request staff verification.',
      });
      return;
    }

    // Replace any older pending request for this same email
    for (const [id, existingReq] of pendingRequests.entries()) {
      if (existingReq.emailKey === key && existingReq.status === 'pending') {
        pendingRequests.delete(id);
      }
    }

    const id = makeDocId('vreq');
    const pairingCode = generatePairingCode();
    const claimSecret = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const expiresAt = now + PENDING_REQUEST_TTL_MS;

    const record: PendingVerifyRequest = {
      id,
      email,
      emailKey: key,
      displayName: (String(body?.displayName || '').trim() || email.split('@')[0]).slice(0, 120),
      role,
      pairingCode,
      claimSecretHash: sha256Hex(claimSecret),
      status: 'pending',
      createdAt: now,
      expiresAt,
    };
    pendingRequests.set(id, record);

    res.json({
      ok: true,
      requestId: id,
      pairingCode,
      claimSecret,
      expiresAt,
    });
  });

  // 6. Poll live verification request status (requires exact claimSecret from requesting browser)
  app.post('/api/staff/verify-request/status', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody<{ requestId?: string; claimSecret?: string }>(req);
    const requestId = String(body?.requestId || '').trim();
    const claimSecret = String(body?.claimSecret || '').trim();
    const reqItem = pendingRequests.get(requestId);
    if (!reqItem || !claimSecret) {
      res.status(404).json({ ok: false, status: 'expired', error: 'Request not found.' });
      return;
    }
    if (!timingSafeHexEqual(reqItem.claimSecretHash, sha256Hex(claimSecret))) {
      res.status(403).json({ ok: false, error: 'Invalid verification claim.' });
      return;
    }
    if (reqItem.status === 'pending' && Date.now() > reqItem.expiresAt) {
      pendingRequests.delete(requestId);
      res.json({ ok: true, status: 'expired' });
      return;
    }
    if (reqItem.status === 'denied') {
      pendingRequests.delete(requestId);
      res.json({ ok: true, status: 'denied' });
      return;
    }
    if (reqItem.status === 'approved' && reqItem.approvedToken) {
      const token = reqItem.approvedToken;
      const approvedBy = reqItem.approvedBy || BOOTSTRAPPED_ADMIN_EMAIL;
      const approvedRole = reqItem.approvedRole || reqItem.role;
      const approvedExpiresAt = reqItem.approvedExpiresAt || Date.now() + STAFF_SESSION_TTL_MS;
      // Consume one-time token delivery
      pendingRequests.delete(requestId);
      res.json({
        ok: true,
        status: 'approved',
        staffToken: token,
        email: reqItem.email,
        role: approvedRole,
        verifiedBy: approvedBy,
        expiresAt: approvedExpiresAt,
      });
      return;
    }
    res.json({ ok: true, status: 'pending', expiresAt: reqItem.expiresAt });
  });

  // 7. Redeem a Staff Verification Code generated by the Owner
  app.post('/api/staff/redeem-code', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody<{ email?: string; code?: string }>(req);
    const email = normalizeEmail(String(body?.email || ''));
    const key = email ? emailToKey(email) : '';
    const code = normalizeStaffCode(String(body?.code || ''));
    if (!email || !isValidEmail(email) || !isValidDocId(key) || code.length < 8) {
      res.status(400).json({ ok: false, error: 'Enter a valid email and Staff Verification Code.' });
      return;
    }
    if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
      res.status(403).json({
        ok: false,
        error: `Owner account (${BOOTSTRAPPED_ADMIN_EMAIL}) must verify directly with Google Sign-In.`,
      });
      return;
    }

    // Brute-force rate limiter (max 8 failures / 10 min per email+IP)
    const rateKey = `${key}:${req.ip || 'unknown'}`;
    const now = Date.now();
    const bucket = failedCodeAttempts.get(rateKey);
    if (bucket && now < bucket.resetAt && bucket.count >= 8) {
      res.status(429).json({
        ok: false,
        error: 'Too many invalid code attempts. Wait a few minutes or ask the owner for a fresh code.',
      });
      return;
    }

    const grant = grants.get(key);
    if (!grant || !grant.codeHash || !grant.codeSalt) {
      const nextCount = bucket && now < bucket.resetAt ? bucket.count + 1 : 1;
      failedCodeAttempts.set(rateKey, { count: nextCount, resetAt: now + 10 * 60_000 });
      res.status(403).json({
        ok: false,
        error: 'No active verification code for this email. Ask the owner to click "Verify for them" in Roles.',
      });
      return;
    }

    const candidateHash = hashSecret(code, grant.codeSalt);
    if (!timingSafeHexEqual(grant.codeHash, candidateHash)) {
      const nextCount = bucket && now < bucket.resetAt ? bucket.count + 1 : 1;
      failedCodeAttempts.set(rateKey, { count: nextCount, resetAt: now + 10 * 60_000 });
      res.status(403).json({
        ok: false,
        error: 'Invalid verification code. Double-check the code or ask the owner to generate a new one.',
      });
      return;
    }

    // Confirm user still has Admin or Moderator role in Firestore
    const userDoc = await fsGetDoc(`users/${key}`);
    const liveRole =
      userDoc.exists && userDoc.data?.role === 'admin'
        ? 'admin'
        : userDoc.exists && userDoc.data?.role === 'moderator'
        ? 'moderator'
        : null;
    if (!liveRole) {
      revokeUser(email);
      res.status(403).json({
        ok: false,
        error: 'This account no longer holds an Admin or Moderator role.',
      });
      return;
    }

    failedCodeAttempts.delete(rateKey);
    grant.role = liveRole;
    grant.activeSessions += 1;

    const exp = now + STAFF_SESSION_TTL_MS;
    const staffToken = signDelegatedToken({
      email,
      emailKey: key,
      role: liveRole,
      verifiedBy: grant.verifiedBy,
      iat: now,
      exp,
    });

    res.json({
      ok: true,
      staffToken,
      email,
      role: liveRole,
      verifiedBy: grant.verifiedBy,
      expiresAt: exp,
    });
  });

  // 7b. Permanent Auto-Claim: if the Owner already verified this staff account (persisted in Firestore staffGrants),
  // automatically issue a fresh signed delegated session token without re-entering codes or re-requesting!
  app.post('/api/staff/auto-claim', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody<{ email?: string }>(req);
    const email = normalizeEmail(String(body?.email || ''));
    const key = email ? emailToKey(email) : '';
    if (!email || !isValidEmail(email) || !isValidDocId(key)) {
      res.status(400).json({ ok: false, verified: false, error: 'Valid staff email required.' });
      return;
    }
    if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
      res.status(403).json({
        ok: false,
        verified: false,
        error: `Owner account (${BOOTSTRAPPED_ADMIN_EMAIL}) must verify directly with Google Sign-In.`,
      });
      return;
    }

    // Standalone Admins & Moderators (unless banned/demoted/removed by an Owner):
    const standaloneRole = getStandaloneStaffRole(email, key);
    if (standaloneRole) {
      const status = getNonOwnerStaffStatus(email, key);
      if (status.blocked) {
        res.status(403).json({
          ok: false,
          verified: false,
          error: status.reason || 'Staff access suspended by Owner.',
        });
        return;
      }
      const effectiveRole: StaffRole = status.overrideRole || standaloneRole;
      ensureStandaloneAdminGrants();
      ensureStandaloneAdminState();
      const now = Date.now();
      const exp = now + STAFF_SESSION_TTL_MS;
      const grant = grants.get(key)!;
      grant.role = effectiveRole;
      grant.activeSessions = Math.max(1, grant.activeSessions);
      revokedBefore.delete(key);

      const staffToken = signDelegatedToken({
        email,
        emailKey: key,
        role: effectiveRole,
        verifiedBy: BOOTSTRAPPED_ADMIN_EMAIL,
        iat: now,
        exp,
      });

      res.json({
        ok: true,
        verified: true,
        permanent: true,
        standalone: true,
        staffToken,
        email,
        role: effectiveRole,
        verifiedBy: BOOTSTRAPPED_ADMIN_EMAIL,
        expiresAt: exp,
      });
      return;
    }

    // Check permanent Firestore staffGrants/{key} first (authoritative across reloads & restarts),
    // falling back to in-memory grant cache if Firestore lookup is transiently unreachable.
    let grant: OwnerGrantRecord | null = null;
    const fsGrantDoc = await fsGetDoc(`staffGrants/${key}`);
    if (fsGrantDoc.ok) {
      if (
        fsGrantDoc.exists &&
        fsGrantDoc.data?.active === true &&
        normalizeEmail(String(fsGrantDoc.data?.verifiedBy || '')) === BOOTSTRAPPED_ADMIN_EMAIL
      ) {
        grant = await loadSingleGrantFromFirestore(key);
      } else {
        // Not active in Firestore — check if freshly granted in memory within last 10s before Firestore replication
        const memGrant = grants.get(key);
        if (memGrant && Date.now() - memGrant.verifiedAt < 10_000) {
          grant = memGrant;
        } else {
          grants.delete(key);
          grant = null;
        }
      }
    } else {
      grant = grants.get(key) || null;
    }

    if (!grant) {
      res.status(403).json({
        ok: false,
        verified: false,
        error: 'Not currently verified by Owner.',
      });
      return;
    }

    // Confirm user STILL holds Admin or Moderator role in Firestore
    const userDoc = await fsGetDoc(`users/${key}`);
    const liveRole: StaffRole | null =
      userDoc.exists && userDoc.data?.role === 'admin'
        ? 'admin'
        : userDoc.exists && userDoc.data?.role === 'moderator'
        ? 'moderator'
        : !userDoc.ok
        ? grant.role
        : null;

    if (!liveRole) {
      revokeUser(email);
      res.status(403).json({
        ok: false,
        verified: false,
        error: 'This account no longer holds an Admin or Moderator role.',
      });
      return;
    }

    const now = Date.now();
    const exp = now + STAFF_SESSION_TTL_MS;
    grant.role = liveRole;
    grant.activeSessions = Math.max(1, grant.activeSessions);
    revokedBefore.delete(key);

    const staffToken = signDelegatedToken({
      email,
      emailKey: key,
      role: liveRole,
      verifiedBy: grant.verifiedBy,
      iat: now,
      exp,
    });

    res.json({
      ok: true,
      verified: true,
      permanent: true,
      staffToken,
      email,
      role: liveRole,
      verifiedBy: grant.verifiedBy,
      expiresAt: exp,
    });
  });

  // 8. Validate active delegated session
  app.get('/api/staff/session', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearerToken(req);
    const staff = verifyDelegatedToken(token);
    if (!staff) {
      res.status(401).json({ ok: false, error: 'Delegated verification expired or revoked.' });
      return;
    }
    res.json({
      ok: true,
      email: staff.email,
      role: staff.rawRole,
      verifiedBy: staff.verifiedBy,
      ownerLeaseActive: Boolean(staff.relayToken),
    });
  });

  // Track last Firestore presence persistence per userKey to avoid excessive writes while keeping Firestore live
  const lastPresenceFsWriteAt = new Map<string, number>();

  // 8b. Lightweight real-time user presence mirror + Firestore persistence fallback (works even on blocked school Wi-Fi!)
  app.post('/api/presence', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody<{
      email?: string;
      displayName?: string;
      online?: boolean;
      currentSection?: string;
      lastActivity?: string;
    }>(req);
    const email = normalizeEmail(String(body?.email || ''));
    const key = email ? emailToKey(email) : '';
    if (!email || !isValidEmail(email) || !isValidDocId(key)) {
      res.status(400).json({ ok: false, serverNow: Date.now() });
      return;
    }

    // Only track real registered users (confirm against liveMirror or Firestore users/{key})
    let existing = liveMirror.users.get(key);
    if (!existing) {
      const userDoc = await fsGetDoc(`users/${key}`);
      if (!userDoc.ok || !userDoc.exists || !userDoc.data) {
        res.json({ ok: true, tracked: false, serverNow: Date.now() });
        return;
      }
      existing = { id: key, ...userDoc.data };
    }

    const now = Date.now();
    const online = body?.online !== false;
    const currentSection = String(body?.currentSection || existing.currentSection || 'browser').slice(0, 64);
    const lastActivity = String(body?.lastActivity || existing.lastActivity || 'Active in adamx').slice(0, 180);
    const displayName =
      String(body?.displayName || '').trim().slice(0, 120) ||
      String(existing.displayName || email.split('@')[0]);

    const stateChanged =
      Boolean(existing.online) !== online ||
      String(existing.currentSection || '') !== currentSection ||
      String(existing.lastActivity || '') !== lastActivity;

    liveMirror.users.set(key, {
      ...existing,
      id: key,
      displayName,
      online,
      currentSection,
      lastActivity,
      lastActiveAt: now,
      updatedAt: now,
    });
    scheduleSseBroadcast();

    // Persist presence to Firestore so Owner & multi-instance panels NEVER see stale 3h-ago timestamps
    // Matches firestore.rules: non-owner users can update displayName/online/currentSection/lastActivity/lastActiveAt/updatedAt with REQUEST_TIME
    const prevFsWrite = lastPresenceFsWriteAt.get(key) || 0;
    const shouldWriteFs = stateChanged || !online || now - prevFsWrite >= 15_000;
    if (shouldWriteFs && docNamePrefix) {
      const isOwnerKey = key === emailToKey(BOOTSTRAPPED_ADMIN_EMAIL);
      const lease = isOwnerKey ? getActiveOwnerLease() : null;
      if (!isOwnerKey || lease) {
        lastPresenceFsWriteAt.set(key, now);
        const write = {
          update: {
            name: `${docNamePrefix}/users/${key}`,
            fields: {
              displayName: { stringValue: displayName },
              online: { booleanValue: online },
              currentSection: { stringValue: currentSection },
              lastActivity: { stringValue: lastActivity },
            },
          },
          updateMask: {
            fieldPaths: ['displayName', 'online', 'currentSection', 'lastActivity'],
          },
          updateTransforms: [
            { fieldPath: 'lastActiveAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: true },
        };
        void fsCommit([write], isOwnerKey ? lease?.idToken : undefined).catch(() => {});
      }
    }

    res.json({ ok: true, tracked: true, serverNow: now });
  });

  // ============================================================================
  // Delegated Admin Panel Live Data, Real-Time SSE Stream & Mutations
  // ============================================================================

  // 9a. Real-time Server-Sent Events stream for delegated Admin Panels (sub-second live sync!)
  app.get('/api/staff/admin-stream', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const staff = verifyDelegatedToken(token);
    if (!staff) {
      res.status(401).json({ ok: false, error: 'Delegated verification expired or revoked.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client: SseStaffClient = {
      emailKey: emailToKey(staff.email),
      email: staff.email,
      role: staff.rawRole,
      verifiedBy: staff.verifiedBy,
      res,
    };
    sseClients.add(client);

    // Refresh from Firestore only on cold start or after 15-minute cooldown (Owner mirror pushes stay live)
    if (
      liveMirror.lastFirestoreSyncAt === 0 ||
      Date.now() - liveMirror.lastFirestoreSyncAt > MIRROR_SYNC_COOLDOWN_MS
    ) {
      await refreshMirrorFromFirestore();
    }

    try {
      const initial = buildMirrorPayload(staff);
      res.write(`event: snapshot\ndata: ${JSON.stringify(initial)}\n\n`);
    } catch {
      sseClients.delete(client);
      return;
    }

    const keepAlive = setInterval(() => {
      if (!grants.has(client.emailKey)) {
        try {
          res.write(`event: revoked\ndata: ${JSON.stringify({ revoked: true })}\n\n`);
          res.end();
        } catch {
          // Ignore
        }
        clearInterval(keepAlive);
        sseClients.delete(client);
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(client);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(client);
    });
  });

  // 9b. Live Admin Panel snapshot (blocked for all admins when Firebase daily limit is reached)
  app.get('/api/staff/admin-snapshot', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (deps.isQuotaDegraded?.()) {
      res.status(503).json({
        ok: false,
        quotaDegraded: true,
        error: 'Admin Panel is not available when Firebase limit is reached. Please wait for a good time.',
      });
      return;
    }
    const token = extractBearerToken(req);
    const staff = verifyDelegatedToken(token);
    if (!staff) {
      res.status(401).json({ ok: false, error: 'Delegated verification expired or revoked.' });
      return;
    }

    const lease = getActiveOwnerLease();
    if (
      lease &&
      (liveMirror.lastFirestoreSyncAt === 0 ||
        Date.now() - liveMirror.lastFirestoreSyncAt > MIRROR_SYNC_COOLDOWN_MS)
    ) {
      await refreshMirrorFromFirestore(lease.idToken);
    } else if (!lease && !liveMirror.siteSettings) {
      await refreshMirrorFromFirestore();
    }

    res.json(buildMirrorPayload(staff));
  });

  app.post('/api/staff/admin-action', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (deps.isQuotaDegraded?.()) {
      res.status(503).json({
        ok: false,
        quotaDegraded: true,
        error: 'Admin Panel is not available when Firebase limit is reached. Please wait for a good time.',
      });
      return;
    }
    const token = extractBearerToken(req);
    const staff = verifyDelegatedToken(token);
    if (!staff) {
      res.status(401).json({ ok: false, error: 'Delegated verification expired or revoked.' });
      return;
    }

    const body = parseJsonBody<{ action?: string; params?: Record<string, unknown> }>(req);
    const action = String(body?.action || '');
    const p = (body?.params || {}) as Record<string, unknown>;
    const actor = { email: staff.email, role: staff.rawRole };

    try {
      const lease = getActiveOwnerLease();
      if (lease) {
        const fsRes = await executeAdminActionInFirestore(action, p, actor, lease);
        if (fsRes.ok) {
          void refreshMirrorFromFirestore(lease.idToken).then(() => {
            scheduleSseBroadcast();
          });
          res.json({ ok: true });
          return;
        }
        if (!fsRes.leaseExpired) {
          res.status(fsRes.status).json({ ok: false, error: fsRes.error });
          return;
        }
        // If Owner lease expired mid-flight, seamlessly fall through to standalone offline-authoritative execution below
      }

      // Owner is offline: execute authoritatively on the server, persist to disk,
      // push live to all Admin Panels & /api/access-check immediately, and queue for automatic Firestore sync when Owner returns!
      const paramsCopy: Record<string, unknown> = { ...p };
      const localRes = applyAdminActionLocally(action, paramsCopy, actor);
      if (!localRes.ok) {
        res.status(localRes.status).json({ ok: false, error: localRes.error });
        return;
      }
      if (action === 'createUpdate' && localRes.createdId) {
        paramsCopy._docId = localRes.createdId;
      }

      pendingFirestoreOps.push({
        id: makeDocId('op'),
        action,
        params: paramsCopy,
        actorEmail: actor.email,
        actorRole: actor.role,
        createdAt: Date.now(),
      });
      if (pendingFirestoreOps.length > 200) {
        pendingFirestoreOps = pendingFirestoreOps.slice(-200);
      }
      schedulePersistState();

      res.json({ ok: true, queuedForFirestoreSync: true });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Admin action failed.',
      });
    }
  });

  // ============================================================================
  // Struck User Compliance Proof Submission (School Firewall & Owner-Offline Safe)
  // ============================================================================
  app.post('/api/strikes/submit-proof', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody<{
      email?: string;
      completedTaskIds?: string[];
      deletionProof?: string;
      sharedWithNote?: string;
      pledgeText?: string;
      agreedToTerms?: boolean;
    }>(req);

    const email = normalizeEmail(String(body?.email || ''));
    const key = emailToKey(email);
    if (!isValidEmail(email) || !isValidDocId(key) || isOwnerEmail(email)) {
      res.status(400).json({ ok: false, error: 'Invalid account email.' });
      return;
    }

    // Look up latest strike (preferring fresher server override, falling back to Firestore)
    const fsStrike = await fsGetDoc(`copyStrikes/${key}`);
    const ov = overrides.copyStrikes.get(key);
    const delAt = overrides.deletedCopyStrikeKeys.get(key) || 0;
    let currentStrike: (Record<string, unknown> & { id: string }) | null = null;
    if (ov && (!fsStrike.exists || ov.updatedAt >= toNum(fsStrike.data?.updatedAt))) {
      currentStrike = { ...ov.data, id: key };
    } else if (fsStrike.exists && fsStrike.data && delAt < toNum(fsStrike.data.updatedAt)) {
      currentStrike = { ...fsStrike.data, id: key };
    } else if (liveMirror.copyStrikes.has(key) && delAt === 0) {
      currentStrike = { ...liveMirror.copyStrikes.get(key)!, id: key };
    }

    if (!currentStrike) {
      res.status(404).json({ ok: false, error: 'No active copying strike found for this account.' });
      return;
    }

    const currentStatus = String(currentStrike.status || '');
    if (currentStatus !== 'active' && currentStatus !== 'revision_requested') {
      res.status(409).json({
        ok: false,
        error:
          currentStatus === 'pending_review'
            ? 'Your takedown proof is already submitted and waiting for admin review.'
            : 'This strike has already been resolved.',
      });
      return;
    }

    const requiredTasks = sanitizeCopyStrikeTasks(currentStrike.requiredTasks);
    const allowedIds = new Set(requiredTasks.map((t) => t.id));
    const rawCompleted = Array.isArray(body?.completedTaskIds) ? body!.completedTaskIds : [];
    const completedTaskIds = Array.from(
      new Set(
        rawCompleted
          .map((id) => String(id || '').trim())
          .filter((id) => allowedIds.has(id))
      )
    ).slice(0, 8);

    const missingRequired = requiredTasks.filter(
      (t) => t.required && !completedTaskIds.includes(t.id)
    );
    if (missingRequired.length > 0) {
      res.status(400).json({
        ok: false,
        error: `Please complete all required takedown steps first (${missingRequired.length} remaining).`,
      });
      return;
    }

    const deletionProof = String(body?.deletionProof || '').trim().slice(0, 1000);
    if (deletionProof.length < 10) {
      res.status(400).json({
        ok: false,
        error: 'Please explain where and how you deleted the script (at least 10 characters).',
      });
      return;
    }

    const sharedWithNote = String(body?.sharedWithNote || '').trim().slice(0, 500);
    const agreedToTerms = body?.agreedToTerms === true;
    if (!agreedToTerms) {
      res.status(400).json({
        ok: false,
        error: 'You must agree to the adamx Terms of Copying before submitting.',
      });
      return;
    }

    const pledgeText = String(body?.pledgeText || '').trim().slice(0, 100);
    if (pledgeText.toUpperCase() !== COPY_STRIKE_PLEDGE_PHRASE) {
      res.status(400).json({
        ok: false,
        error: `Please type "${COPY_STRIKE_PLEDGE_PHRASE}" exactly to confirm deletion.`,
      });
      return;
    }

    const now = Date.now();
    const updatedStrike: Record<string, unknown> & { id: string } = {
      ...currentStrike,
      id: key,
      status: 'pending_review',
      completedTaskIds,
      deletionProof,
      sharedWithNote,
      pledgeText: COPY_STRIKE_PLEDGE_PHRASE,
      agreedToTerms: true,
      submittedAt: now,
      updatedAt: now,
    };

    liveMirror.copyStrikes.set(key, updatedStrike);
    overrides.copyStrikes.set(key, { data: updatedStrike, updatedAt: now });
    schedulePersistState();
    scheduleSseBroadcast();

    // Sync directly to Firestore (passes Tier 2 security rule for struck user proof submission)
    if (fsStrike.exists) {
      const write = buildPatchWrite(
        `copyStrikes/${key}`,
        {
          status: 'pending_review',
          completedTaskIds,
          deletionProof,
          sharedWithNote,
          pledgeText: COPY_STRIKE_PLEDGE_PHRASE,
          agreedToTerms: true,
          submittedAt: now,
        },
        ['updatedAt']
      );
      void fsCommit([write]).catch(() => {});
    } else {
      // Strike was issued offline while Owner was away — queue proof sync after issueCopyStrike flushes
      pendingFirestoreOps.push({
        id: makeDocId('op'),
        action: 'syncCopyStrikeProof',
        params: {
          email,
          completedTaskIds,
          deletionProof,
          sharedWithNote,
          pledgeText: COPY_STRIKE_PLEDGE_PHRASE,
          submittedAt: now,
        },
        actorEmail: BOOTSTRAPPED_ADMIN_EMAIL,
        actorRole: 'admin',
        createdAt: now,
      });
      if (pendingFirestoreOps.length > 200) {
        pendingFirestoreOps = pendingFirestoreOps.slice(-200);
      }
      schedulePersistState();
    }

    res.json({ ok: true, copyStrike: updatedStrike });
  });

  // Startup initialization: restore disk-persisted operational admin state and seed standalone admins.
  // Only hydrate from Firestore on cold boot when disk state is empty to protect daily Firestore quota.
  loadPersistedState();
  ensureStandaloneAdminGrants();
  ensureStandaloneAdminState();
  if (liveMirror.users.size === 0 && !liveMirror.siteSettings) {
    void refreshMirrorFromFirestore().catch(() => {});
  }

  return {
    verifyDelegatedToken,
    revokeUser,
    recordUserSnapshot,
    applyOverlayToAccessCheck,
    isStandaloneAdminEmail,
    isStandaloneModEmail,
    isStandaloneStaffEmail,
  };
}
