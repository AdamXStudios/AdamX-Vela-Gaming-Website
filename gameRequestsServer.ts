import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import {
  isStandaloneStaffEmail,
  type StaffVerificationBridge,
} from './staffServer.ts';
import {
  extractAuthTokenFromRequest,
  verifyFirebaseIdToken,
} from './firebaseAuthServer.ts';

export type GameRequestStatus = 'pending' | 'planned' | 'added' | 'declined';

export interface GameRequestPublicItem {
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

interface StoredGameRequestRecord {
  id: string;
  title: string;
  normalizedTitle: string;
  category: string;
  sourceUrl: string;
  note: string;
  requestedByName: string;
  status: GameRequestStatus;
  staffNote: string;
  voterKeys: string[];
  createdAt: number;
  updatedAt: number;
}

interface PersistedGameRequestsState {
  version: 1;
  requests: StoredGameRequestRecord[];
  updatedAt: number;
}

export interface GameRequestsServerDeps {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  staffBridge?: StaffVerificationBridge;
}

const OWNER_EMAIL = 'adamfavipad@gmail.com';
const STATE_FILE_PATH = path.resolve(process.cwd(), '.adamx-game-requests.json');
const MAX_STORED_REQUESTS = 300;
const ALLOWED_STATUSES = new Set<GameRequestStatus>([
  'pending',
  'planned',
  'added',
  'declined',
]);

const ALLOWED_CATEGORIES = new Set<string>([
  'Action',
  'Arcade',
  'Sandbox',
  'Sports',
  'Racing',
  'Puzzle',
  'Horror',
  'Shooter',
  'Multiplayer',
  'Strategy',
  'Other',
]);

const SUBMIT_WINDOW_MS = 60_000;
const MAX_SUBMITS_PER_WINDOW = 6;

function normalizeEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

function cleanString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function sanitizeSourceUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = cleanString(raw, 300, '');
  if (!trimmed) return { ok: true, url: '' };

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Game link must use http:// or https://.' };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { ok: false, error: 'Enter a valid game link URL (e.g. https://poki.com/...).' };
    }
    return { ok: true, url: parsed.toString().slice(0, 300) };
  } catch {
    return { ok: false, error: 'Enter a valid game link URL or leave it blank.' };
  }
}

function parseJsonBody(req: Request): Record<string, unknown> {
  try {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length === 0 || req.body.length > 32_768) return {};
      const parsed = JSON.parse(req.body.toString('utf-8'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    }
    if (typeof req.body === 'string') {
      if (req.body.length === 0 || req.body.length > 32_768) return {};
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    }
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
      return req.body as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function computeVoterKey(req: Request, rawEmail?: unknown): string {
  const email = normalizeEmail(rawEmail);
  const seed = email && email.includes('@') ? `email:${email}` : `ip:${getClientIp(req)}`;
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 24);
}

function isValidRequestId(raw: string): boolean {
  return /^[a-zA-Z0-9_-]{4,64}$/.test(raw);
}

function toPublicItem(
  record: StoredGameRequestRecord,
  voterKey: string
): GameRequestPublicItem {
  const safeUrl = /^https?:\/\//i.test(record.sourceUrl) ? record.sourceUrl : '';
  return {
    id: record.id,
    title: record.title,
    category: record.category,
    sourceUrl: safeUrl,
    note: record.note,
    requestedByName: record.requestedByName,
    status: ALLOWED_STATUSES.has(record.status) ? record.status : 'pending',
    staffNote: record.staffNote,
    voteCount: record.voterKeys.length,
    hasVoted: voterKey ? record.voterKeys.includes(voterKey) : false,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function formatRequesterName(displayNameRaw: unknown, emailRaw: unknown): string {
  const cleanedName = cleanString(displayNameRaw, 40, '');
  if (cleanedName) return cleanedName;
  const email = normalizeEmail(emailRaw);
  if (email && email.includes('@')) {
    const local = email.split('@')[0] || '';
    const safeLocal = cleanString(local, 24, '');
    if (safeLocal) return safeLocal;
  }
  return 'Community Member';
}

export function attachGameRequestsServer(
  app: Express,
  deps: GameRequestsServerDeps
) {
  let records: StoredGameRequestRecord[] = [];
  const submitRateMap = new Map<string, number[]>();

  // Load persisted requests from disk on startup
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      const raw = JSON.parse(
        fs.readFileSync(STATE_FILE_PATH, 'utf-8')
      ) as Partial<PersistedGameRequestsState>;
      if (raw && Array.isArray(raw.requests)) {
        records = raw.requests
          .filter(
            (r): r is StoredGameRequestRecord =>
              Boolean(r) &&
              typeof r === 'object' &&
              typeof r.id === 'string' &&
              typeof r.title === 'string' &&
              r.title.trim().length >= 2
          )
          .slice(0, MAX_STORED_REQUESTS)
          .map((r) => {
            const title = cleanString(r.title, 80, 'Untitled Game');
            const urlCheck = sanitizeSourceUrl(r.sourceUrl);
            const rawVoters = Array.isArray(r.voterKeys) ? r.voterKeys : [];
            const uniqueVoters = Array.from(
              new Set(
                rawVoters
                  .filter((v): v is string => typeof v === 'string' && v.length > 0)
                  .slice(0, 5000)
              )
            );
            return {
              id: isValidRequestId(r.id) ? r.id : `gr_${crypto.randomBytes(6).toString('hex')}`,
              title,
              normalizedTitle: normalizeTitleKey(title),
              category: ALLOWED_CATEGORIES.has(String(r.category))
                ? String(r.category)
                : 'Other',
              sourceUrl: urlCheck.ok ? urlCheck.url : '',
              note: cleanString(r.note, 280, ''),
              requestedByName: cleanString(r.requestedByName, 40, 'Community Member') || 'Community Member',
              status: ALLOWED_STATUSES.has(r.status) ? r.status : 'pending',
              staffNote: cleanString(r.staffNote, 240, ''),
              voterKeys: uniqueVoters,
              createdAt: Number.isFinite(Number(r.createdAt)) ? Number(r.createdAt) : Date.now(),
              updatedAt: Number.isFinite(Number(r.updatedAt)) ? Number(r.updatedAt) : Date.now(),
            };
          });
      }
    }
  } catch (err) {
    console.warn('[gameRequestsServer] Failed to load persisted requests:', err);
  }

  const persistState = () => {
    try {
      const payload: PersistedGameRequestsState = {
        version: 1,
        requests: records.slice(0, MAX_STORED_REQUESTS),
        updatedAt: Date.now(),
      };
      const tmpPath = `${STATE_FILE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tmpPath, STATE_FILE_PATH);
    } catch (err) {
      console.warn('[gameRequestsServer] Failed to persist requests:', err);
    }
  };

  const checkSubmitRateLimit = (key: string): boolean => {
    const now = Date.now();
    const prev = submitRateMap.get(key) || [];
    const recent = prev.filter((ts) => now - ts < SUBMIT_WINDOW_MS);
    if (recent.length >= MAX_SUBMITS_PER_WINDOW) {
      submitRateMap.set(key, recent);
      return false;
    }
    recent.push(now);
    submitRateMap.set(key, recent);
    if (submitRateMap.size > 2000) {
      for (const [k, list] of submitRateMap.entries()) {
        if (list.every((ts) => now - ts >= SUBMIT_WINDOW_MS)) {
          submitRateMap.delete(k);
        }
      }
    }
    return true;
  };

  const verifyFirestoreStaffRole = async (
    email: string,
    idToken: string
  ): Promise<'admin' | 'moderator' | null> => {
    if (!deps.projectId || !deps.databaseId || !idToken) return null;
    const emailKey = email.replace(/[^a-z0-9]/g, '_');
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      deps.projectId
    )}/databases/${encodeURIComponent(deps.databaseId)}/documents/users/${encodeURIComponent(
      emailKey
    )}`;
    try {
      const resp = await fetch(url, {
        headers: {
          Authorization: `Bearer ${idToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) return null;
      const doc = (await resp.json()) as {
        fields?: { role?: { stringValue?: string } };
      };
      const role = String(doc?.fields?.role?.stringValue || '').toLowerCase();
      if (role === 'admin' || role === 'moderator') return role;
      return null;
    } catch {
      return null;
    }
  };

  const verifyStaffAccess = async (
    req: Request
  ): Promise<{ email: string; role: 'admin' | 'moderator' } | null> => {
    const token = extractAuthTokenFromRequest(req);
    if (!token) return null;

    // 1. Delegated / standalone staff token
    if (deps.staffBridge) {
      const delegated = deps.staffBridge.verifyDelegatedToken(token);
      if (delegated && (delegated.rawRole === 'admin' || delegated.rawRole === 'moderator')) {
        return { email: delegated.email, role: delegated.rawRole };
      }
    }

    // 2. Cryptographically verified Firebase ID token
    const verified = await verifyFirebaseIdToken(token, {
      projectId: deps.projectId,
      apiKey: deps.apiKey,
    });
    if (!verified || !verified.email) return null;

    if (verified.email === OWNER_EMAIL) {
      return { email: verified.email, role: 'admin' };
    }
    if (isStandaloneStaffEmail(verified.email)) {
      return { email: verified.email, role: 'admin' };
    }
    const firestoreRole = await verifyFirestoreStaffRole(verified.email, token);
    if (firestoreRole) {
      return { email: verified.email, role: firestoreRole };
    }
    return null;
  };

  // GET /api/game-requests
  app.get('/api/game-requests', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const voterKey = computeVoterKey(req, req.query.email);
    const items = records
      .map((r) => toPublicItem(r, voterKey))
      .sort((a, b) => b.voteCount - a.voteCount || b.createdAt - a.createdAt);
    res.json({ ok: true, requests: items });
  });

  // POST /api/game-requests
  app.post('/api/game-requests', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody(req);
    const title = cleanString(body.title, 80, '');
    if (title.length < 2) {
      res.status(400).json({ ok: false, error: 'Game title must be at least 2 characters.' });
      return;
    }

    const normalizedTitle = normalizeTitleKey(title);
    if (normalizedTitle.length < 2) {
      res.status(400).json({ ok: false, error: 'Enter a valid game title.' });
      return;
    }

    const rawCategory = cleanString(body.category, 40, 'Action');
    const category = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : 'Other';
    const note = cleanString(body.note, 280, '');
    const urlCheck = sanitizeSourceUrl(body.sourceUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ ok: false, error: urlCheck.error });
      return;
    }

    const voterKey = computeVoterKey(req, body.email);
    const now = Date.now();

    // Check for existing duplicate request (by normalized title)
    const existing = records.find((r) => r.normalizedTitle === normalizedTitle);
    if (existing) {
      if (!existing.voterKeys.includes(voterKey)) {
        existing.voterKeys.push(voterKey);
        existing.updatedAt = now;
        persistState();
      }
      res.json({
        ok: true,
        duplicate: true,
        request: toPublicItem(existing, voterKey),
      });
      return;
    }

    if (!checkSubmitRateLimit(voterKey)) {
      res.status(429).json({
        ok: false,
        error: 'Too many requests right now. Please wait a minute and try again.',
      });
      return;
    }

    const newRecord: StoredGameRequestRecord = {
      id: `gr_${crypto.randomBytes(6).toString('hex')}`,
      title,
      normalizedTitle,
      category,
      sourceUrl: urlCheck.url,
      note,
      requestedByName: formatRequesterName(body.displayName, body.email),
      status: 'pending',
      staffNote: '',
      voterKeys: [voterKey],
      createdAt: now,
      updatedAt: now,
    };

    records.unshift(newRecord);
    if (records.length > MAX_STORED_REQUESTS) {
      records = records.slice(0, MAX_STORED_REQUESTS);
    }
    persistState();

    res.status(201).json({
      ok: true,
      duplicate: false,
      request: toPublicItem(newRecord, voterKey),
    });
  });

  // POST /api/game-requests/:id/vote
  app.post('/api/game-requests/:id/vote', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = String(req.params.id || '').trim();
    if (!isValidRequestId(id)) {
      res.status(400).json({ ok: false, error: 'Invalid request ID.' });
      return;
    }

    const target = records.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ ok: false, error: 'Game request not found.' });
      return;
    }

    const body = parseJsonBody(req);
    const voterKey = computeVoterKey(req, body.email);
    const existingIdx = target.voterKeys.indexOf(voterKey);
    if (existingIdx >= 0) {
      target.voterKeys.splice(existingIdx, 1);
    } else {
      target.voterKeys.push(voterKey);
    }
    target.updatedAt = Date.now();
    persistState();

    res.json({
      ok: true,
      request: toPublicItem(target, voterKey),
    });
  });

  // POST /api/game-requests/:id/status (Staff only)
  app.post('/api/game-requests/:id/status', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const staff = await verifyStaffAccess(req);
    if (!staff) {
      res.status(403).json({
        ok: false,
        error: 'Staff authentication required to update game request status.',
      });
      return;
    }

    const id = String(req.params.id || '').trim();
    if (!isValidRequestId(id)) {
      res.status(400).json({ ok: false, error: 'Invalid request ID.' });
      return;
    }

    const target = records.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ ok: false, error: 'Game request not found.' });
      return;
    }

    const body = parseJsonBody(req);
    const nextStatus = String(body.status || '').trim().toLowerCase() as GameRequestStatus;
    if (!ALLOWED_STATUSES.has(nextStatus)) {
      res.status(400).json({ ok: false, error: 'Invalid request status.' });
      return;
    }

    target.status = nextStatus;
    if (typeof body.staffNote === 'string') {
      target.staffNote = cleanString(body.staffNote, 240, '');
    }
    target.updatedAt = Date.now();
    persistState();

    const voterKey = computeVoterKey(req, staff.email);
    res.json({
      ok: true,
      request: toPublicItem(target, voterKey),
    });
  });

  // DELETE /api/game-requests/:id (Staff only)
  app.delete('/api/game-requests/:id', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const staff = await verifyStaffAccess(req);
    if (!staff) {
      res.status(403).json({
        ok: false,
        error: 'Staff authentication required to delete game requests.',
      });
      return;
    }

    const id = String(req.params.id || '').trim();
    if (!isValidRequestId(id)) {
      res.status(400).json({ ok: false, error: 'Invalid request ID.' });
      return;
    }

    const idx = records.findIndex((r) => r.id === id);
    if (idx < 0) {
      res.status(404).json({ ok: false, error: 'Game request not found.' });
      return;
    }

    records.splice(idx, 1);
    persistState();

    res.json({ ok: true });
  });
}
