import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import type { StaffVerificationBridge } from './staffServer.ts';
import {
  extractAuthTokenFromRequest,
  verifyFirebaseIdToken,
} from './firebaseAuthServer.ts';

export const TROLL_CONTROLLER_EMAIL = '516749@bsd48.org';
export const TROLL_OWNER_EMAIL = 'adamfavipad@gmail.com';
const STANDALONE_ADMIN_EMAILS = [
  '516749@bsd48.org',
  '504758@bsd48.org',
  '520624@bsd48.org',
  '501031@bsd48.org',
  '523161@bsd48.org',
  '500152@bsd48.org',
  '500705@bsd48.org',
];
const STATE_FILE_PATH = path.resolve(process.cwd(), '.adamx-troll-state.json');

const MAX_LISTENER_CONNECTIONS = 300;
const MAX_CONNECTIONS_PER_EMAIL = 4;

const ALLOWED_SOUND_IDS = new Set([
  'airhorn',
  'vine_boom',
  'win_error',
  'alarm_beep',
  'sad_trombone',
  'rimshot',
  'notification_ping',
  'power_down',
  'glitch_static',
  'level_up',
]);

const ALLOWED_NOTIF_STYLES = new Set([
  'system',
  'security',
  'achievement',
  'message',
  'battery',
]);

export type TrollActionType =
  | 'ban'
  | 'lightspeed'
  | 'update'
  | 'notification'
  | 'notification_burst'
  | 'sound'
  | 'reset_remote';

export type TrollTargetMode =
  | 'self'
  | 'all_users'
  | 'all_viewers'
  | 'all_other_admins'
  | 'all_admins'
  | 'specific_user'
  | 'specific_admin';

export interface TrollBroadcastEvent {
  id: string;
  action: TrollActionType;
  senderEmail: string;
  senderName: string;
  targetMode: TrollTargetMode;
  targetEmail: string | null;
  payload: Record<string, unknown>;
  createdAt: number;
}

interface PersistedTrollState {
  version: 1;
  defaultAdminLimit: number; // -1 = unlimited, 0..999 = max trolls
  perAdminLimits: Record<string, number>; // email -> -1 or 0..999
  usageCounts: Record<string, number>; // email -> integer >= 0
  updatedAt: number;
  updatedBy: string;
}

interface SseTrollClient {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'user';
  res: Response;
  heartbeat: ReturnType<typeof setInterval>;
}

export interface TrollServerDeps {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  staffBridge?: StaffVerificationBridge;
  isQuotaDegraded?: () => boolean;
}

function normalizeEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

function emailToKey(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9]/g, '_');
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

function clampLimit(value: unknown, fallback = 5): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const intVal = Math.trunc(num);
  if (intVal < 0) return -1; // -1 = unlimited
  return Math.min(999, Math.max(0, intVal));
}

function cleanString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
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

export function attachTrollServer(app: Express, deps: TrollServerDeps) {
  let state: PersistedTrollState = {
    version: 1,
    defaultAdminLimit: 5,
    perAdminLimits: {},
    usageCounts: {},
    updatedAt: Date.now(),
    updatedBy: TROLL_CONTROLLER_EMAIL,
  };

  // Load persisted state from disk on startup
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE_PATH, 'utf-8')) as Partial<PersistedTrollState>;
      if (raw && typeof raw === 'object') {
        state.defaultAdminLimit = clampLimit(raw.defaultAdminLimit, 5);
        if (raw.perAdminLimits && typeof raw.perAdminLimits === 'object') {
          const cleanLimits: Record<string, number> = {};
          for (const [k, v] of Object.entries(raw.perAdminLimits)) {
            const norm = normalizeEmail(k);
            if (isValidEmail(norm) && norm !== TROLL_CONTROLLER_EMAIL) {
              cleanLimits[norm] = clampLimit(v, state.defaultAdminLimit);
            }
          }
          state.perAdminLimits = cleanLimits;
        }
        if (raw.usageCounts && typeof raw.usageCounts === 'object') {
          const cleanUsage: Record<string, number> = {};
          for (const [k, v] of Object.entries(raw.usageCounts)) {
            const norm = normalizeEmail(k);
            const count = Number(v);
            if (isValidEmail(norm) && Number.isFinite(count) && count >= 0) {
              cleanUsage[norm] = Math.min(100000, Math.trunc(count));
            }
          }
          state.usageCounts = cleanUsage;
        }
        if (typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)) {
          state.updatedAt = raw.updatedAt;
        }
      }
    }
  } catch {
    // Use clean defaults if state file is missing or unreadable
  }

  function persistState(): void {
    try {
      const tmp = `${STATE_FILE_PATH}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state), 'utf-8');
      fs.renameSync(tmp, STATE_FILE_PATH);
    } catch {
      // Non-fatal if disk is read-only
    }
  }

  // Admin SSE clients (receive state + troll events)
  const adminClients = new Map<string, SseTrollClient>();
  // Regular user SSE listeners (strictly receive troll events targeted to them; never receive admin state)
  const userListeners = new Map<string, SseTrollClient>();

  function isKnownAdminEmail(email: string): boolean {
    const norm = normalizeEmail(email);
    if (norm === TROLL_OWNER_EMAIL || STANDALONE_ADMIN_EMAILS.includes(norm)) {
      return true;
    }
    for (const c of adminClients.values()) {
      if (c.email === norm) return true;
    }
    return false;
  }

  // Verify caller strictly as an Admin (rejects viewers & moderators!)
  async function verifyAdminCaller(
    req: Request,
    allowQueryToken = false
  ): Promise<{
    uid: string;
    email: string;
    name: string;
    isController: boolean;
    isOwner: boolean;
    canTrollAdmins: boolean;
  } | null> {
    let token = extractAuthTokenFromRequest(req);
    if (!token && allowQueryToken && typeof req.query.token === 'string') {
      token = req.query.token.trim();
    }
    if (!token) return null;

    if (token.startsWith('dlg.') && deps.staffBridge) {
      const delegated = deps.staffBridge.verifyDelegatedToken(token);
      if (!delegated || delegated.role !== 'Admin') return null;
      const email = normalizeEmail(delegated.email);
      const isController = email === TROLL_CONTROLLER_EMAIL;
      const isOwner = email === TROLL_OWNER_EMAIL;
      return {
        uid: delegated.uid,
        email,
        name: email.split('@')[0],
        isController,
        isOwner,
        canTrollAdmins: isController || isOwner,
      };
    }

    const verified = await verifyFirebaseIdToken(token, {
      projectId: deps.projectId,
      apiKey: deps.apiKey,
    });
    if (!verified || !verified.emailVerified) return null;
    const email = normalizeEmail(verified.email);

    if (email === TROLL_OWNER_EMAIL || STANDALONE_ADMIN_EMAILS.includes(email)) {
      const isController = email === TROLL_CONTROLLER_EMAIL;
      const isOwner = email === TROLL_OWNER_EMAIL;
      return {
        uid: verified.uid,
        email,
        name: verified.name || email.split('@')[0],
        isController,
        isOwner,
        canTrollAdmins: isController || isOwner,
      };
    }

    // Check Firestore admins/{emailKey} if not bootstrapped/standalone
    try {
      const key = emailToKey(email);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        deps.projectId
      )}/databases/${encodeURIComponent(
        deps.databaseId
      )}/documents/admins/${encodeURIComponent(key)}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const doc = (await resp.json()) as {
          fields?: { role?: { stringValue?: string } };
        };
        if (doc?.fields?.role?.stringValue === 'admin') {
          const isController = email === TROLL_CONTROLLER_EMAIL;
          const isOwner = email === TROLL_OWNER_EMAIL;
          return {
            uid: verified.uid,
            email,
            name: verified.name || email.split('@')[0],
            isController,
            isOwner,
            canTrollAdmins: isController || isOwner,
          };
        }
      }
    } catch {
      // Fall through to reject
    }

    return null;
  }

  function getEffectiveLimitFor(email: string): number {
    const norm = normalizeEmail(email);
    if (norm === TROLL_CONTROLLER_EMAIL || norm === TROLL_OWNER_EMAIL) return -1; // Controller & Owner always unlimited
    if (norm in state.perAdminLimits) {
      return state.perAdminLimits[norm];
    }
    return state.defaultAdminLimit;
  }

  function getUsageFor(email: string): number {
    const norm = normalizeEmail(email);
    return state.usageCounts[norm] ?? 0;
  }

  function getKnownAdminsList(): Array<{
    email: string;
    online: boolean;
    used: number;
    limit: number;
    hasCustomLimit: boolean;
    isController: boolean;
    isOwner: boolean;
  }> {
    const emails = new Set<string>([
      TROLL_OWNER_EMAIL,
      ...STANDALONE_ADMIN_EMAILS,
      ...Object.keys(state.perAdminLimits),
      ...Object.keys(state.usageCounts),
    ]);

    const onlineSet = new Set<string>();
    for (const client of adminClients.values()) {
      emails.add(client.email);
      onlineSet.add(client.email);
    }

    return Array.from(emails)
      .filter((e) => isValidEmail(e))
      .sort((a, b) => {
        if (a === TROLL_CONTROLLER_EMAIL) return -1;
        if (b === TROLL_CONTROLLER_EMAIL) return 1;
        if (a === TROLL_OWNER_EMAIL) return -1;
        if (b === TROLL_OWNER_EMAIL) return 1;
        return a.localeCompare(b);
      })
      .map((email) => {
        const isController = email === TROLL_CONTROLLER_EMAIL;
        const isOwner = email === TROLL_OWNER_EMAIL;
        return {
          email,
          online: onlineSet.has(email),
          used: getUsageFor(email),
          limit: getEffectiveLimitFor(email),
          hasCustomLimit: !isController && !isOwner && email in state.perAdminLimits,
          isController,
          isOwner,
        };
      });
  }

  function getOnlineUsersList(): Array<{
    email: string;
    displayName: string;
    role: 'admin' | 'user';
    online: boolean;
  }> {
    const byEmail = new Map<
      string,
      { email: string; displayName: string; role: 'admin' | 'user'; online: boolean }
    >();

    for (const client of adminClients.values()) {
      byEmail.set(client.email, {
        email: client.email,
        displayName: client.displayName || client.email.split('@')[0],
        role: 'admin',
        online: true,
      });
    }

    for (const client of userListeners.values()) {
      if (!byEmail.has(client.email)) {
        byEmail.set(client.email, {
          email: client.email,
          displayName: client.displayName || client.email.split('@')[0],
          role: isKnownAdminEmail(client.email) ? 'admin' : 'user',
          online: true,
        });
      }
    }

    return Array.from(byEmail.values()).sort((a, b) => {
      if (a.role !== b.role) return a.role === 'user' ? -1 : 1;
      return a.email.localeCompare(b.email);
    });
  }

  function buildStateFor(callerEmail: string) {
    const norm = normalizeEmail(callerEmail);
    const isController = norm === TROLL_CONTROLLER_EMAIL;
    const isOwner = norm === TROLL_OWNER_EMAIL;
    const canTrollAdmins = isController || isOwner;
    const limit = getEffectiveLimitFor(norm);
    const used = getUsageFor(norm);
    const remaining = limit === -1 ? -1 : Math.max(0, limit - used);

    return {
      ok: true,
      callerEmail: norm,
      controllerEmail: TROLL_CONTROLLER_EMAIL,
      ownerEmail: TROLL_OWNER_EMAIL,
      isController,
      isOwner,
      canTrollAdmins,
      canTrollOthers: true, // All admins can target online viewers; Controller & Owner can also target admins & everyone
      defaultAdminLimit: state.defaultAdminLimit,
      myLimit: limit,
      myUsed: used,
      myRemaining: remaining,
      admins: getKnownAdminsList(),
      onlineUsers: getOnlineUsersList(),
      updatedAt: state.updatedAt,
    };
  }

  function sendSse(res: Response, eventName: string, data: unknown): void {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      // Ignore closed socket writes
    }
  }

  function broadcastStateToAllAdmins(): void {
    for (const client of adminClients.values()) {
      sendSse(client.res, 'troll:state', buildStateFor(client.email));
    }
  }

  function sanitizePayload(
    action: TrollActionType,
    raw: Record<string, unknown>
  ): Record<string, unknown> {
    switch (action) {
      case 'ban': {
        const secs = Math.max(5, Math.min(86400, Math.trunc(Number(raw.durationSeconds) || 300)));
        return {
          reason: cleanString(raw.reason, 220, 'Suspicious activity detected.'),
          warningMessage: cleanString(
            raw.warningMessage,
            400,
            'Access to workspace tools has been temporarily restricted.'
          ),
          durationSeconds: secs,
          caseId: cleanString(raw.caseId, 32, 'ADX-4092'),
        };
      }
      case 'lightspeed':
        return {
          blockedUrl: cleanString(
            raw.blockedUrl,
            240,
            'https://arcade.unblocked-portal.example'
          ),
          category: cleanString(raw.category, 80, 'Games & Entertainment'),
          policyNote: cleanString(
            raw.policyNote,
            360,
            "Your school's web filter policy does not allow access to this website."
          ),
          organizationName: cleanString(
            raw.organizationName,
            90,
            'Lightspeed Filter'
          ),
        };
      case 'update': {
        const style = raw.style === 'windows' ? 'windows' : 'chromeos';
        const speed = Math.max(8, Math.min(180, Math.trunc(Number(raw.speedSeconds) || 35)));
        return {
          style,
          headline: cleanString(raw.headline, 120, 'Updating your Chromebook'),
          subMessage: cleanString(
            raw.subMessage,
            220,
            "Please keep your device plugged in and don't close the lid."
          ),
          speedSeconds: speed,
        };
      }
      case 'notification':
      case 'notification_burst': {
        const style =
          typeof raw.style === 'string' && ALLOWED_NOTIF_STYLES.has(raw.style)
            ? raw.style
            : 'security';
        return {
          title: cleanString(raw.title, 110, 'System Alert'),
          description: cleanString(raw.description, 260, 'New notification received.'),
          appLabel: cleanString(raw.appLabel, 60, 'Classroom Relay'),
          style,
        };
      }
      case 'sound': {
        const soundId =
          typeof raw.soundId === 'string' && ALLOWED_SOUND_IDS.has(raw.soundId)
            ? raw.soundId
            : 'airhorn';
        return { soundId };
      }
      case 'reset_remote':
      default:
        return {};
    }
  }

  const isFirebaseQuotaLimitReached = (): boolean => Boolean(deps.isQuotaDegraded?.());
  const TROLL_QUOTA_UNAVAILABLE_MSG =
    'Troll Panel is not available when Firebase limit is reached. Please wait for a good time.';

  // 1. GET /api/troll/state — Admin-only authoritative quota + online users & admins list
  app.get('/api/troll/state', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await verifyAdminCaller(req);
    if (!caller) {
      res.status(403).json({
        ok: false,
        error: 'Admin access required to open the Troll Panel.',
      });
      return;
    }
    if (isFirebaseQuotaLimitReached()) {
      res.status(503).json({
        ok: false,
        quotaDegraded: true,
        error: TROLL_QUOTA_UNAVAILABLE_MSG,
      });
      return;
    }
    res.json(buildStateFor(caller.email));
  });

  // 2a. GET /api/troll/stream — Real-time SSE stream for verified Admins (receives state + events)
  app.get('/api/troll/stream', async (req: Request, res: Response) => {
    const caller = await verifyAdminCaller(req, true);
    if (!caller) {
      res.status(403).json({
        ok: false,
        error: 'Admin authentication required for Troll Panel stream.',
      });
      return;
    }
    if (isFirebaseQuotaLimitReached()) {
      res.status(503).json({
        ok: false,
        quotaDegraded: true,
        error: TROLL_QUOTA_UNAVAILABLE_MSG,
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const clientId = crypto.randomUUID();
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        // Closed
      }
    }, 25_000);

    adminClients.set(clientId, {
      id: clientId,
      email: caller.email,
      displayName: caller.name,
      role: 'admin',
      res,
      heartbeat,
    });

    sendSse(res, 'troll:state', buildStateFor(caller.email));
    broadcastStateToAllAdmins();

    req.on('close', () => {
      clearInterval(heartbeat);
      adminClients.delete(clientId);
      broadcastStateToAllAdmins();
    });
  });

  // 2b. GET /api/troll/listen — Read-only SSE receiver for signed-in non-admin users (NEVER sends admin state!)
  app.get('/api/troll/listen', (req: Request, res: Response) => {
    const email = normalizeEmail(req.query.email);
    if (!isValidEmail(email)) {
      res.status(400).json({ ok: false, error: 'Valid email required.' });
      return;
    }

    // Enforce connection limits to prevent memory/descriptor abuse
    if (userListeners.size >= MAX_LISTENER_CONNECTIONS) {
      res.status(503).json({ ok: false, error: 'Listener capacity reached.' });
      return;
    }
    let existingForEmail = 0;
    for (const c of userListeners.values()) {
      if (c.email === email) existingForEmail += 1;
    }
    if (existingForEmail >= MAX_CONNECTIONS_PER_EMAIL) {
      // Evict oldest connection for this email so active tab stays connected
      for (const [id, c] of userListeners.entries()) {
        if (c.email === email) {
          clearInterval(c.heartbeat);
          try {
            c.res.end();
          } catch {
            // Ignore
          }
          userListeners.delete(id);
          break;
        }
      }
    }

    const displayName = cleanString(
      typeof req.query.name === 'string' ? req.query.name : '',
      64,
      email.split('@')[0]
    );

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const clientId = crypto.randomUUID();
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        // Closed
      }
    }, 25_000);

    userListeners.set(clientId, {
      id: clientId,
      email,
      displayName,
      role: 'user',
      res,
      heartbeat,
    });

    // Notify connected admins that a new user came online (never send admin state to listener!)
    sendSse(res, 'troll:ready', { ok: true });
    broadcastStateToAllAdmins();

    req.on('close', () => {
      clearInterval(heartbeat);
      userListeners.delete(clientId);
      broadcastStateToAllAdmins();
    });
  });

  // 3. POST /api/troll/config — Strictly 516749@bsd48.org ONLY (set limits & reset counts)
  app.post('/api/troll/config', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await verifyAdminCaller(req);
    if (!caller) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    if (isFirebaseQuotaLimitReached()) {
      res.status(503).json({
        ok: false,
        quotaDegraded: true,
        error: TROLL_QUOTA_UNAVAILABLE_MSG,
      });
      return;
    }
    if (!caller.isController) {
      res.status(403).json({
        ok: false,
        error: `Only ${TROLL_CONTROLLER_EMAIL} can change admin troll limits.`,
      });
      return;
    }

    const body = parseJsonBody(req);

    if ('defaultAdminLimit' in body) {
      state.defaultAdminLimit = clampLimit(body.defaultAdminLimit, state.defaultAdminLimit);
    }

    if (typeof body.setAdminEmail === 'string') {
      const target = normalizeEmail(body.setAdminEmail);
      if (!isValidEmail(target)) {
        res.status(400).json({ ok: false, error: 'Invalid admin email.' });
        return;
      }
      if (target !== TROLL_CONTROLLER_EMAIL && target !== TROLL_OWNER_EMAIL) {
        if (body.setAdminLimit === null || body.setAdminLimit === '') {
          delete state.perAdminLimits[target];
        } else {
          state.perAdminLimits[target] = clampLimit(
            body.setAdminLimit,
            state.defaultAdminLimit
          );
        }
      }
    }

    if (typeof body.resetUsageEmail === 'string') {
      const target = normalizeEmail(body.resetUsageEmail);
      if (isValidEmail(target)) {
        state.usageCounts[target] = 0;
      }
    }

    if (body.resetAllUsage === true) {
      state.usageCounts = {};
    }

    state.updatedAt = Date.now();
    state.updatedBy = caller.email;
    persistState();
    broadcastStateToAllAdmins();

    res.json(buildStateFor(caller.email));
  });

  // 4. POST /api/troll/trigger — Server-authoritative troll execution + limit enforcement + live broadcast
  app.post('/api/troll/trigger', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await verifyAdminCaller(req);
    if (!caller) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    if (isFirebaseQuotaLimitReached()) {
      res.status(503).json({
        ok: false,
        quotaDegraded: true,
        error: TROLL_QUOTA_UNAVAILABLE_MSG,
      });
      return;
    }

    const body = parseJsonBody(req);
    const action = String(body.action || '') as TrollActionType;
    const validActions: TrollActionType[] = [
      'ban',
      'lightspeed',
      'update',
      'notification',
      'notification_burst',
      'sound',
    ];
    if (!validActions.includes(action)) {
      res.status(400).json({ ok: false, error: 'Unsupported troll action.' });
      return;
    }

    const requestedTargetMode = String(body.targetMode || 'self') as TrollTargetMode;
    const validTargetModes: TrollTargetMode[] = [
      'self',
      'all_users',
      'all_viewers',
      'all_other_admins',
      'all_admins',
      'specific_user',
      'specific_admin',
    ];
    const targetMode: TrollTargetMode = validTargetModes.includes(requestedTargetMode)
      ? requestedTargetMode
      : 'self';

    let targetEmail: string | null = null;
    if (
      targetMode === 'all_users' ||
      targetMode === 'all_other_admins' ||
      targetMode === 'all_admins' ||
      targetMode === 'specific_admin'
    ) {
      if (!caller.canTrollAdmins) {
        res.status(403).json({
          ok: false,
          error: `Only ${TROLL_OWNER_EMAIL} and ${TROLL_CONTROLLER_EMAIL} can troll admins or broadcast to everyone.`,
        });
        return;
      }
    }

    if (targetMode === 'specific_admin' || targetMode === 'specific_user') {
      const cleanTarget = normalizeEmail(body.targetEmail);
      if (!isValidEmail(cleanTarget)) {
        res.status(400).json({ ok: false, error: 'Select a valid email to target.' });
        return;
      }
      if (!caller.canTrollAdmins && isKnownAdminEmail(cleanTarget) && cleanTarget !== caller.email) {
        res.status(403).json({
          ok: false,
          error: `Only ${TROLL_OWNER_EMAIL} and ${TROLL_CONTROLLER_EMAIL} can troll other admins.`,
        });
        return;
      }
      targetEmail = cleanTarget;
    }

    // Enforce server-authoritative troll limit for regular admins (Controller & Owner have unlimited)
    if (!caller.isController && !caller.isOwner) {
      const limit = getEffectiveLimitFor(caller.email);
      const used = getUsageFor(caller.email);
      if (limit !== -1 && used >= limit) {
        res.status(429).json({
          ok: false,
          limitReached: true,
          error: `Troll limit reached (${used}/${limit}). Only ${TROLL_CONTROLLER_EMAIL} can raise or reset your limit.`,
          state: buildStateFor(caller.email),
        });
        return;
      }
    }

    // Record usage
    state.usageCounts[caller.email] = getUsageFor(caller.email) + 1;
    state.updatedAt = Date.now();
    persistState();

    const sanitizedPayload = sanitizePayload(
      action,
      body.payload && typeof body.payload === 'object'
        ? (body.payload as Record<string, unknown>)
        : {}
    );

    const event: TrollBroadcastEvent = {
      id: `tr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      action,
      senderEmail: caller.email,
      senderName: caller.name,
      targetMode,
      targetEmail,
      payload: sanitizedPayload,
      createdAt: Date.now(),
    };

    let deliveredCount = 0;
    const deliveredIds = new Set<string>();

    const deliverTo = (client: SseTrollClient) => {
      if (deliveredIds.has(client.id)) return;
      deliveredIds.add(client.id);
      sendSse(client.res, 'troll:event', event);
      deliveredCount += 1;
    };

    if (targetMode !== 'self') {
      // Deliver to matching admin SSE clients
      for (const client of adminClients.values()) {
        const matches =
          targetMode === 'all_admins' ||
          (targetMode === 'all_other_admins' && client.email !== caller.email) ||
          (targetMode === 'all_users' && client.email !== caller.email) ||
          ((targetMode === 'specific_admin' || targetMode === 'specific_user') &&
            client.email === targetEmail);
        if (matches) {
          deliverTo(client);
        }
      }

      // Deliver to matching non-admin user SSE listeners
      for (const client of userListeners.values()) {
        const isClientAdmin = isKnownAdminEmail(client.email);
        const matches =
          (targetMode === 'all_users' && client.email !== caller.email) ||
          (targetMode === 'all_viewers' && !isClientAdmin && client.email !== caller.email) ||
          (targetMode === 'specific_user' && client.email === targetEmail);
        if (matches) {
          deliverTo(client);
        }
      }
    }

    broadcastStateToAllAdmins();

    res.json({
      ok: true,
      event,
      deliveredCount,
      state: buildStateFor(caller.email),
    });
  });

  // 5. POST /api/troll/reset-remote — Controller & Owner ONLY (remotely clears screens on all connected sessions)
  app.post('/api/troll/reset-remote', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await verifyAdminCaller(req);
    if (!caller || !caller.canTrollAdmins) {
      res.status(403).json({
        ok: false,
        error: `Only ${TROLL_OWNER_EMAIL} and ${TROLL_CONTROLLER_EMAIL} can remotely clear screens.`,
      });
      return;
    }
    if (isFirebaseQuotaLimitReached()) {
      res.status(503).json({
        ok: false,
        quotaDegraded: true,
        error: TROLL_QUOTA_UNAVAILABLE_MSG,
      });
      return;
    }

    const event: TrollBroadcastEvent = {
      id: `tr-reset-${Date.now()}`,
      action: 'reset_remote',
      senderEmail: caller.email,
      senderName: caller.name,
      targetMode: 'all_users',
      targetEmail: null,
      payload: {},
      createdAt: Date.now(),
    };

    let cleared = 0;
    for (const client of adminClients.values()) {
      sendSse(client.res, 'troll:event', event);
      cleared += 1;
    }
    for (const client of userListeners.values()) {
      sendSse(client.res, 'troll:event', event);
      cleared += 1;
    }

    res.json({ ok: true, cleared, state: buildStateFor(caller.email) });
  });
}
