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

export type ProxyScriptCategory =
  | 'html-embed'
  | 'javascript'
  | 'fullscreen-loader'
  | 'about-blank'
  | 'other';

export type ProxyScriptStatus = 'working' | 'testing' | 'patched';

export interface ProxyScriptRecord {
  id: string;
  title: string;
  description: string;
  code: string;
  category: ProxyScriptCategory;
  status: ProxyScriptStatus;
  pinned: boolean;
  authorName: string;
  authorEmail: string;
  copyCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ProxyScriptPublicItem {
  id: string;
  title: string;
  description: string;
  code: string;
  category: ProxyScriptCategory;
  status: ProxyScriptStatus;
  pinned: boolean;
  authorName: string;
  copyCount: number;
  createdAt: number;
  updatedAt: number;
}

interface PersistedProxyScriptsState {
  version: 1;
  scripts: ProxyScriptRecord[];
  updatedAt: number;
}

export interface ProxyScriptsServerDeps {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  staffBridge?: StaffVerificationBridge;
}

const OWNER_EMAIL = 'adamfavipad@gmail.com';
const STATE_FILE_PATH = path.resolve(process.cwd(), '.adamx-proxy-scripts.json');
const MAX_STORED_SCRIPTS = 120;
const MAX_BODY_BYTES = 200_000;
const MAX_CODE_CHARS = 65_536;

const ALLOWED_CATEGORIES = new Set<ProxyScriptCategory>([
  'html-embed',
  'javascript',
  'fullscreen-loader',
  'about-blank',
  'other',
]);

const ALLOWED_STATUSES = new Set<ProxyScriptStatus>([
  'working',
  'testing',
  'patched',
]);

const COPY_WINDOW_MS = 30_000;
const MAX_COPY_TRACKS_PER_WINDOW = 25;

function cleanSingleLine(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function cleanMultilineText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function cleanScriptCode(value: unknown): string {
  if (typeof value !== 'string') return '';
  // Preserve exact newlines, indentation, tabs, and HTML/JS syntax; only strip null bytes
  return value
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .slice(0, MAX_CODE_CHARS);
}

function isValidScriptId(raw: string): boolean {
  return /^[a-zA-Z0-9_-]{4,64}$/.test(raw);
}

function parseJsonBody(req: Request): Record<string, unknown> {
  try {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length === 0 || req.body.length > MAX_BODY_BYTES) return {};
      const parsed = JSON.parse(req.body.toString('utf-8'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    }
    if (typeof req.body === 'string') {
      if (req.body.length === 0 || req.body.length > MAX_BODY_BYTES) return {};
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

function toPublicItem(record: ProxyScriptRecord): ProxyScriptPublicItem {
  return {
    id: record.id,
    title: record.title,
    description: record.description,
    code: record.code,
    category: ALLOWED_CATEGORIES.has(record.category) ? record.category : 'html-embed',
    status: ALLOWED_STATUSES.has(record.status) ? record.status : 'working',
    pinned: Boolean(record.pinned),
    authorName: record.authorName || 'Adam',
    copyCount: Math.max(0, Math.floor(Number(record.copyCount) || 0)),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function sortScripts(list: ProxyScriptRecord[]): ProxyScriptRecord[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt || b.createdAt - a.createdAt;
  });
}

export function attachProxyScriptsServer(
  app: Express,
  deps: ProxyScriptsServerDeps
) {
  let scripts: ProxyScriptRecord[] = [];
  const copyRateMap = new Map<string, number[]>();

  // Load persisted scripts from disk on startup
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      const raw = JSON.parse(
        fs.readFileSync(STATE_FILE_PATH, 'utf-8')
      ) as Partial<PersistedProxyScriptsState>;
      if (raw && Array.isArray(raw.scripts)) {
        scripts = raw.scripts
          .filter(
            (s): s is ProxyScriptRecord =>
              Boolean(s) &&
              typeof s === 'object' &&
              typeof s.id === 'string' &&
              typeof s.title === 'string' &&
              typeof s.code === 'string' &&
              s.title.trim().length >= 2 &&
              s.code.trim().length >= 1
          )
          .slice(0, MAX_STORED_SCRIPTS)
          .map((s) => ({
            id: isValidScriptId(s.id)
              ? s.id
              : `ps_${crypto.randomBytes(6).toString('hex')}`,
            title: cleanSingleLine(s.title, 120, 'Untitled Script'),
            description: cleanMultilineText(s.description, 1000),
            code: cleanScriptCode(s.code),
            category: ALLOWED_CATEGORIES.has(s.category) ? s.category : 'html-embed',
            status: ALLOWED_STATUSES.has(s.status) ? s.status : 'working',
            pinned: Boolean(s.pinned),
            authorName: cleanSingleLine(s.authorName, 48, 'Adam') || 'Adam',
            authorEmail: cleanSingleLine(s.authorEmail, 160, ''),
            copyCount: Math.max(0, Math.floor(Number(s.copyCount) || 0)),
            createdAt: Number.isFinite(Number(s.createdAt))
              ? Number(s.createdAt)
              : Date.now(),
            updatedAt: Number.isFinite(Number(s.updatedAt))
              ? Number(s.updatedAt)
              : Date.now(),
          }));
      }
    }
  } catch (err) {
    console.warn('[proxyScriptsServer] Failed to load persisted proxy scripts:', err);
  }

  const persistState = () => {
    try {
      const payload: PersistedProxyScriptsState = {
        version: 1,
        scripts: sortScripts(scripts).slice(0, MAX_STORED_SCRIPTS),
        updatedAt: Date.now(),
      };
      const tmpPath = `${STATE_FILE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tmpPath, STATE_FILE_PATH);
    } catch (err) {
      console.warn('[proxyScriptsServer] Failed to persist proxy scripts:', err);
    }
  };

  const checkCopyRateLimit = (ipKey: string): boolean => {
    const now = Date.now();
    const prev = copyRateMap.get(ipKey) || [];
    const recent = prev.filter((ts) => now - ts < COPY_WINDOW_MS);
    if (recent.length >= MAX_COPY_TRACKS_PER_WINDOW) {
      copyRateMap.set(ipKey, recent);
      return false;
    }
    recent.push(now);
    copyRateMap.set(ipKey, recent);
    if (copyRateMap.size > 1500) {
      for (const [k, list] of copyRateMap.entries()) {
        if (list.every((ts) => now - ts >= COPY_WINDOW_MS)) {
          copyRateMap.delete(k);
        }
      }
    }
    return true;
  };

  const verifyFirestoreAdminRole = async (
    email: string,
    idToken: string
  ): Promise<boolean> => {
    if (!deps.projectId || !deps.databaseId || !idToken) return false;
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
      if (!resp.ok) return false;
      const doc = (await resp.json()) as {
        fields?: { role?: { stringValue?: string } };
      };
      const role = String(doc?.fields?.role?.stringValue || '').toLowerCase();
      return role === 'admin';
    } catch {
      return false;
    }
  };

  const verifyAdminPublisher = async (
    req: Request
  ): Promise<{ email: string; displayName: string } | null> => {
    const token = extractAuthTokenFromRequest(req);
    if (!token) return null;

    // 1. Delegated / standalone admin token
    if (deps.staffBridge) {
      const delegated = deps.staffBridge.verifyDelegatedToken(token);
      if (delegated && delegated.rawRole === 'admin') {
        const email = delegated.email.toLowerCase();
        return {
          email,
          displayName: email === OWNER_EMAIL ? 'Adam' : email.split('@')[0] || 'Admin',
        };
      }
    }

    // 2. Cryptographically verified Firebase ID token
    const verified = await verifyFirebaseIdToken(token, {
      projectId: deps.projectId,
      apiKey: deps.apiKey,
    });
    if (!verified || !verified.email) return null;

    const email = verified.email.toLowerCase();
    const displayName =
      email === OWNER_EMAIL
        ? 'Adam'
        : verified.name || email.split('@')[0] || 'Admin';

    if (email === OWNER_EMAIL) {
      return { email, displayName };
    }
    if (isStandaloneStaffEmail(email)) {
      return { email, displayName };
    }
    const isAdmin = await verifyFirestoreAdminRole(email, token);
    if (isAdmin) {
      return { email, displayName };
    }
    return null;
  };

  // GET /api/proxy-scripts — public list for adamx members (zero Firebase reads)
  app.get('/api/proxy-scripts', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const items = sortScripts(scripts).map(toPublicItem);
    res.json({ ok: true, scripts: items });
  });

  // POST /api/proxy-scripts — Owner/Admin announce a new W3Schools script
  app.post('/api/proxy-scripts', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const publisher = await verifyAdminPublisher(req);
    if (!publisher) {
      res.status(403).json({
        ok: false,
        error: 'Only the owner or verified admins can announce proxy scripts.',
      });
      return;
    }

    const body = parseJsonBody(req);
    const title = cleanSingleLine(body.title, 120, '');
    if (title.length < 2) {
      res.status(400).json({ ok: false, error: 'Title must be at least 2 characters.' });
      return;
    }

    const code = cleanScriptCode(body.code);
    if (code.trim().length < 1) {
      res.status(400).json({ ok: false, error: 'Paste a script before announcing.' });
      return;
    }

    const description = cleanMultilineText(body.description, 1000);
    const categoryRaw = String(body.category || 'html-embed') as ProxyScriptCategory;
    const category: ProxyScriptCategory = ALLOWED_CATEGORIES.has(categoryRaw)
      ? categoryRaw
      : 'html-embed';
    const statusRaw = String(body.status || 'working') as ProxyScriptStatus;
    const status: ProxyScriptStatus = ALLOWED_STATUSES.has(statusRaw)
      ? statusRaw
      : 'working';
    const pinned = Boolean(body.pinned);
    const authorName =
      cleanSingleLine(body.authorName, 48, publisher.displayName) ||
      publisher.displayName;

    const now = Date.now();
    const record: ProxyScriptRecord = {
      id: `ps_${now}_${crypto.randomBytes(4).toString('hex')}`,
      title,
      description,
      code,
      category,
      status,
      pinned,
      authorName,
      authorEmail: publisher.email,
      copyCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    scripts = [record, ...scripts].slice(0, MAX_STORED_SCRIPTS);
    persistState();

    res.status(201).json({ ok: true, script: toPublicItem(record) });
  });

  // PATCH /api/proxy-scripts/:id — Owner/Admin edit, pin, or update status
  app.patch('/api/proxy-scripts/:id', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const publisher = await verifyAdminPublisher(req);
    if (!publisher) {
      res.status(403).json({
        ok: false,
        error: 'Only the owner or verified admins can update proxy scripts.',
      });
      return;
    }

    const id = String(req.params.id || '');
    if (!isValidScriptId(id)) {
      res.status(400).json({ ok: false, error: 'Invalid script ID.' });
      return;
    }

    const idx = scripts.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'Script announcement not found.' });
      return;
    }

    const body = parseJsonBody(req);
    const existing = scripts[idx];

    const nextTitle =
      body.title !== undefined
        ? cleanSingleLine(body.title, 120, '')
        : existing.title;
    if (nextTitle.length < 2) {
      res.status(400).json({ ok: false, error: 'Title must be at least 2 characters.' });
      return;
    }

    const nextCode =
      body.code !== undefined ? cleanScriptCode(body.code) : existing.code;
    if (nextCode.trim().length < 1) {
      res.status(400).json({ ok: false, error: 'Script code cannot be empty.' });
      return;
    }

    const nextDescription =
      body.description !== undefined
        ? cleanMultilineText(body.description, 1000)
        : existing.description;

    const categoryRaw = String(
      body.category ?? existing.category
    ) as ProxyScriptCategory;
    const nextCategory: ProxyScriptCategory = ALLOWED_CATEGORIES.has(categoryRaw)
      ? categoryRaw
      : existing.category;

    const statusRaw = String(body.status ?? existing.status) as ProxyScriptStatus;
    const nextStatus: ProxyScriptStatus = ALLOWED_STATUSES.has(statusRaw)
      ? statusRaw
      : existing.status;

    const nextPinned =
      body.pinned !== undefined ? Boolean(body.pinned) : existing.pinned;

    const updated: ProxyScriptRecord = {
      ...existing,
      title: nextTitle,
      description: nextDescription,
      code: nextCode,
      category: nextCategory,
      status: nextStatus,
      pinned: nextPinned,
      updatedAt: Date.now(),
    };

    scripts[idx] = updated;
    persistState();

    res.json({ ok: true, script: toPublicItem(updated) });
  });

  // DELETE /api/proxy-scripts/:id — Owner/Admin delete a script announcement
  app.delete('/api/proxy-scripts/:id', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const publisher = await verifyAdminPublisher(req);
    if (!publisher) {
      res.status(403).json({
        ok: false,
        error: 'Only the owner or verified admins can delete proxy scripts.',
      });
      return;
    }

    const id = String(req.params.id || '');
    if (!isValidScriptId(id)) {
      res.status(400).json({ ok: false, error: 'Invalid script ID.' });
      return;
    }

    const before = scripts.length;
    scripts = scripts.filter((s) => s.id !== id);
    if (scripts.length === before) {
      res.status(404).json({ ok: false, error: 'Script announcement not found.' });
      return;
    }

    persistState();
    res.json({ ok: true });
  });

  // POST /api/proxy-scripts/:id/copy — increment copy counter (rate-limited, zero auth friction)
  app.post('/api/proxy-scripts/:id/copy', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = String(req.params.id || '');
    if (!isValidScriptId(id)) {
      res.status(400).json({ ok: false, error: 'Invalid script ID.' });
      return;
    }

    const idx = scripts.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'Script not found.' });
      return;
    }

    const ipKey = getClientIp(req);
    if (checkCopyRateLimit(ipKey)) {
      scripts[idx] = {
        ...scripts[idx],
        copyCount: (scripts[idx].copyCount || 0) + 1,
      };
      persistState();
    }

    res.json({ ok: true, copyCount: scripts[idx].copyCount });
  });
}
