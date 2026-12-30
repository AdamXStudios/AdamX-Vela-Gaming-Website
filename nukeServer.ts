import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import type { StaffVerificationBridge } from './staffServer.ts';
import {
  extractAuthTokenFromRequest,
  verifyFirebaseIdToken,
} from './firebaseAuthServer.ts';

// Owner Tier (strictly higher than Admin): immune to Nuke Panel and can Nuke regular Admins!
export const NUKE_OWNER_EMAILS = [
  'adamfavipad@gmail.com',
  '516749@bsd48.org',
] as const;

const NUKE_OWNER_SET = new Set<string>(NUKE_OWNER_EMAILS);
const NUKE_OWNER_KEY_SET = new Set<string>(
  NUKE_OWNER_EMAILS.map((e) => e.replace(/[^a-z0-9]/g, '_'))
);

const STANDALONE_ADMIN_EMAILS = [
  '516749@bsd48.org',
  '504758@bsd48.org',
  '520624@bsd48.org',
  '501031@bsd48.org',
  '523161@bsd48.org',
  '500152@bsd48.org',
  '500705@bsd48.org',
];

const NUKE_STATE_FILE = path.resolve(process.cwd(), '.adamx-nuke-state.json');
const MAX_SSE_CLIENTS = 400;
const MAX_CONNECTIONS_PER_EMAIL = 5;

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

const ICON_PACK_SET = new Set<NukeIconPack>([
  'none',
  'skull',
  'alert',
  'ghost',
  'ban',
  'glitch',
  'hidden',
]);

const SCRIPT_MODE_SET = new Set<NukeScriptMode>([
  'none',
  'gravity_fall',
  'mirror_flip',
  'runaway_ui',
  'scramble_text',
  'dvd_drift',
  'disco_pulse',
]);

const TRAP_SCREEN_SET = new Set<NukeTrapScreen>([
  'none',
  'bsod',
  'error_404',
  'fake_update',
  'terminated',
]);

const INPUT_JAMMER_SET = new Set<NukeInputJammer>([
  'none',
  'block_typing',
  'reverse_typing',
  'caps_chaos',
  'swap_clicks',
]);

const VISUAL_CHAOS_SET = new Set<NukeVisualChaos>([
  'none',
  'upside_down',
  'invert_colors',
  'extreme_blur',
  'earthquake',
  'tiny_shrink',
]);

export interface NukeDirective {
  // '__all__' = all non-admin users, '__all_admins__' = all non-owner admins, '__everyone__' = all non-owners, or normalized emailKey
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

interface PersistedNukeStore {
  version: 1;
  directives: Record<string, NukeDirective>;
  updatedAt: number;
}

interface NukeSseClient {
  id: string;
  email: string;
  emailKey: string;
  displayName: string;
  isOwner: boolean;
  isAdmin: boolean;
  res: Response;
  heartbeat: ReturnType<typeof setInterval>;
}

export interface NukeServerDeps {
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

function isOwnerEmail(email: string): boolean {
  return NUKE_OWNER_SET.has(normalizeEmail(email));
}

function isOwnerKey(key: string): boolean {
  return NUKE_OWNER_KEY_SET.has(String(key || '').trim().toLowerCase());
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

function isGroupTargetKey(key: string): boolean {
  return key === '__all__' || key === '__all_admins__' || key === '__everyone__';
}

function isValidTargetKey(key: string): boolean {
  return (
    isGroupTargetKey(key) ||
    (/^[a-zA-Z0-9_-]+$/.test(key) && key.length >= 1 && key.length <= 128)
  );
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

export function createEmptyDirective(
  targetKey = '__none__',
  targetEmail = '',
  targetName = ''
): NukeDirective {
  return {
    targetKey,
    targetEmail,
    targetName,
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
}

export function hasAnyActiveEffect(d: NukeDirective | null | undefined): boolean {
  if (!d) return false;
  return (
    d.stopAllFunctions ||
    d.removeAllHtml ||
    d.iconPack !== 'none' ||
    d.scriptMode !== 'none' ||
    d.forceTrapScreen !== 'none' ||
    d.inputJammer !== 'none' ||
    d.visualChaos !== 'none'
  );
}

function defaultGroupLabel(key: string): string {
  if (key === '__all__') return 'All Non-Admin Users';
  if (key === '__all_admins__') return 'All Admins (Non-Owner)';
  if (key === '__everyone__') return 'Everyone (Users + Admins)';
  return key;
}

function sanitizeDirective(raw: Partial<NukeDirective> | null | undefined): NukeDirective | null {
  if (!raw || typeof raw !== 'object') return null;
  const targetKey = cleanString(raw.targetKey, 128);
  if (!isValidTargetKey(targetKey)) return null;
  const targetEmail = isGroupTargetKey(targetKey) ? '' : normalizeEmail(raw.targetEmail || '');
  const targetName = isGroupTargetKey(targetKey)
    ? defaultGroupLabel(targetKey)
    : cleanString(raw.targetName, 120, targetEmail || targetKey);
  const iconPack = ICON_PACK_SET.has(raw.iconPack as NukeIconPack)
    ? (raw.iconPack as NukeIconPack)
    : 'none';
  const scriptMode = SCRIPT_MODE_SET.has(raw.scriptMode as NukeScriptMode)
    ? (raw.scriptMode as NukeScriptMode)
    : 'none';
  const forceTrapScreen = TRAP_SCREEN_SET.has(raw.forceTrapScreen as NukeTrapScreen)
    ? (raw.forceTrapScreen as NukeTrapScreen)
    : 'none';
  const inputJammer = INPUT_JAMMER_SET.has(raw.inputJammer as NukeInputJammer)
    ? (raw.inputJammer as NukeInputJammer)
    : 'none';
  const visualChaos = VISUAL_CHAOS_SET.has(raw.visualChaos as NukeVisualChaos)
    ? (raw.visualChaos as NukeVisualChaos)
    : 'none';
  const wipeRaw = Number(raw.wipeLocalNonce);
  const wipeLocalNonce =
    Number.isFinite(wipeRaw) && wipeRaw >= 0 ? Math.min(1_000_000, Math.trunc(wipeRaw)) : 0;

  return {
    targetKey,
    targetEmail,
    targetName,
    stopAllFunctions: Boolean(raw.stopAllFunctions),
    removeAllHtml: Boolean(raw.removeAllHtml),
    iconPack,
    scriptMode,
    forceTrapScreen,
    trapMessage: cleanString(raw.trapMessage, 200, ''),
    inputJammer,
    visualChaos,
    wipeLocalNonce,
    updatedBy: cleanString(raw.updatedBy, 120, ''),
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : Date.now(),
  };
}

export function attachNukeServer(app: Express, deps: NukeServerDeps) {
  const store: PersistedNukeStore = {
    version: 1,
    directives: {},
    updatedAt: Date.now(),
  };

  // Load persisted directives from disk on boot
  try {
    if (fs.existsSync(NUKE_STATE_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(NUKE_STATE_FILE, 'utf-8')
      ) as Partial<PersistedNukeStore>;
      if (parsed && parsed.directives && typeof parsed.directives === 'object') {
        for (const [key, val] of Object.entries(parsed.directives)) {
          const clean = sanitizeDirective({ ...val, targetKey: key });
          if (clean && !isOwnerKey(clean.targetKey)) {
            if (hasAnyActiveEffect(clean) || clean.wipeLocalNonce > 0) {
              store.directives[clean.targetKey] = clean;
            }
          }
        }
      }
      if (typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)) {
        store.updatedAt = parsed.updatedAt;
      }
    }
  } catch {
    // Clean defaults
  }

  function persistToDisk(): void {
    try {
      const tmp = `${NUKE_STATE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store), 'utf-8');
      fs.renameSync(tmp, NUKE_STATE_FILE);
    } catch {
      // Non-fatal
    }
  }

  async function syncDirectiveToFirestore(
    directive: NukeDirective,
    firebaseIdToken: string | null
  ): Promise<void> {
    if (!firebaseIdToken || firebaseIdToken.startsWith('dlg.')) return;
    if (deps.isQuotaDegraded?.()) return;
    if (!deps.projectId || !deps.databaseId) return;
    try {
      const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        deps.projectId
      )}/databases/${encodeURIComponent(deps.databaseId)}/documents:commit`;
      const docPath = `projects/${deps.projectId}/databases/${deps.databaseId}/documents/nukeDirectives/${directive.targetKey}`;

      const body = {
        writes: [
          {
            update: {
              name: docPath,
              fields: {
                targetKey: { stringValue: directive.targetKey },
                targetEmail: { stringValue: directive.targetEmail },
                targetName: { stringValue: directive.targetName },
                stopAllFunctions: { booleanValue: directive.stopAllFunctions },
                removeAllHtml: { booleanValue: directive.removeAllHtml },
                iconPack: { stringValue: directive.iconPack },
                scriptMode: { stringValue: directive.scriptMode },
                forceTrapScreen: { stringValue: directive.forceTrapScreen },
                trapMessage: { stringValue: directive.trapMessage },
                inputJammer: { stringValue: directive.inputJammer },
                visualChaos: { stringValue: directive.visualChaos },
                wipeLocalNonce: { integerValue: String(directive.wipeLocalNonce) },
                updatedBy: { stringValue: directive.updatedBy },
              },
            },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      };

      await fetch(commitUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${firebaseIdToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000),
      });
    } catch {
      // Non-fatal
    }
  }

  async function deleteDirectiveFromFirestore(
    targetKey: string,
    firebaseIdToken: string | null
  ): Promise<void> {
    if (!firebaseIdToken || firebaseIdToken.startsWith('dlg.')) return;
    if (deps.isQuotaDegraded?.()) return;
    if (!deps.projectId || !deps.databaseId) return;
    try {
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        deps.projectId
      )}/databases/${encodeURIComponent(
        deps.databaseId
      )}/documents/nukeDirectives/${encodeURIComponent(targetKey)}`;
      await fetch(docUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${firebaseIdToken}` },
        signal: AbortSignal.timeout(6000),
      });
    } catch {
      // Non-fatal
    }
  }

  const knownAdminEmails = new Set<string>([
    ...NUKE_OWNER_EMAILS,
    ...STANDALONE_ADMIN_EMAILS,
  ]);

  function isKnownAdminEmail(email: string): boolean {
    const norm = normalizeEmail(email);
    if (!norm) return false;
    return knownAdminEmails.has(norm) || Boolean(deps.staffBridge?.isStandaloneAdminEmail(norm));
  }

  async function verifyAdminCaller(
    req: Request
  ): Promise<{
    uid: string;
    email: string;
    name: string;
    isOwner: boolean;
    firebaseToken: string | null;
  } | null> {
    const token = extractAuthTokenFromRequest(req);
    if (!token) return null;

    if (token.startsWith('dlg.') && deps.staffBridge) {
      const delegated = deps.staffBridge.verifyDelegatedToken(token);
      if (!delegated || delegated.role !== 'Admin') return null;
      const email = normalizeEmail(delegated.email);
      knownAdminEmails.add(email);
      return {
        uid: delegated.uid,
        email,
        name: email.split('@')[0],
        isOwner: isOwnerEmail(email),
        firebaseToken: null,
      };
    }

    const verified = await verifyFirebaseIdToken(token, {
      projectId: deps.projectId,
      apiKey: deps.apiKey,
    });
    if (!verified || !verified.emailVerified) return null;
    const email = normalizeEmail(verified.email);

    if (isOwnerEmail(email) || STANDALONE_ADMIN_EMAILS.includes(email)) {
      knownAdminEmails.add(email);
      return {
        uid: verified.uid,
        email,
        name: verified.name || email.split('@')[0],
        isOwner: isOwnerEmail(email),
        firebaseToken: token,
      };
    }

    try {
      const key = emailToKey(email);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        deps.projectId
      )}/databases/${encodeURIComponent(
        deps.databaseId
      )}/documents/admins/${encodeURIComponent(key)}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(6000),
      });
      if (resp.ok) {
        const doc = (await resp.json()) as {
          fields?: { role?: { stringValue?: string } };
        };
        if (doc?.fields?.role?.stringValue === 'admin') {
          knownAdminEmails.add(email);
          return {
            uid: verified.uid,
            email,
            name: verified.name || email.split('@')[0],
            isOwner: false,
            firebaseToken: token,
          };
        }
      }
    } catch {
      // Reject
    }

    return null;
  }

  // Merge effective directive for a given email:
  // - Owners (adamfavipad@gmail.com, 516749@bsd48.org) are ALWAYS 100% immune.
  // - Non-owner Admins receive '__everyone__' + '__all_admins__' + their specific emailKey directive.
  // - Regular Users/Mods receive '__everyone__' + '__all__' + their specific emailKey directive.
  function computeEffectiveDirective(email: string): {
    immune: boolean;
    directive: NukeDirective;
  } {
    const norm = normalizeEmail(email);
    if (!norm || isOwnerEmail(norm)) {
      return {
        immune: isOwnerEmail(norm),
        directive: createEmptyDirective(norm ? emailToKey(norm) : '__none__', norm, ''),
      };
    }

    const key = emailToKey(norm);
    const isTargetAdmin = isKnownAdminEmail(norm);

    const layers: Array<NukeDirective | null> = [
      store.directives[key] || null,
      isTargetAdmin ? store.directives['__all_admins__'] || null : store.directives['__all__'] || null,
      store.directives['__everyone__'] || null,
    ].filter(Boolean);

    if (layers.length === 0) {
      return {
        immune: false,
        directive: createEmptyDirective(key, norm, ''),
      };
    }

    const pickMode = <T extends string>(getter: (d: NukeDirective) => T): T => {
      for (const layer of layers) {
        if (!layer) continue;
        const v = getter(layer);
        if (v && v !== 'none') return v;
      }
      return 'none' as T;
    };

    const trapLayer = layers.find((l) => l && l.forceTrapScreen !== 'none');

    return {
      immune: false,
      directive: {
        targetKey: key,
        targetEmail: norm,
        targetName: layers[0]?.targetName || norm,
        stopAllFunctions: layers.some((l) => Boolean(l?.stopAllFunctions)),
        removeAllHtml: layers.some((l) => Boolean(l?.removeAllHtml)),
        iconPack: pickMode((l) => l.iconPack),
        scriptMode: pickMode((l) => l.scriptMode),
        forceTrapScreen: trapLayer?.forceTrapScreen || 'none',
        trapMessage: trapLayer?.trapMessage || '',
        inputJammer: pickMode((l) => l.inputJammer),
        visualChaos: pickMode((l) => l.visualChaos),
        wipeLocalNonce: layers.reduce((sum, l) => sum + (l?.wipeLocalNonce || 0), 0),
        updatedBy: layers[0]?.updatedBy || '',
        updatedAt: layers.reduce((max, l) => Math.max(max, l?.updatedAt || 0), 0),
      },
    };
  }

  const sseClients = new Map<string, NukeSseClient>();

  function getOnlineTargets(includeAdmins: boolean): Array<{
    email: string;
    emailKey: string;
    displayName: string;
    role: 'admin' | 'user';
    online: boolean;
  }> {
    const byEmail = new Map<
      string,
      { email: string; emailKey: string; displayName: string; role: 'admin' | 'user'; online: boolean }
    >();
    for (const c of sseClients.values()) {
      if (c.isOwner || isOwnerEmail(c.email)) continue;
      const targetIsAdmin = c.isAdmin || isKnownAdminEmail(c.email);
      if (targetIsAdmin && !includeAdmins) continue;
      if (!byEmail.has(c.email)) {
        byEmail.set(c.email, {
          email: c.email,
          emailKey: c.emailKey,
          displayName: c.displayName || c.email.split('@')[0],
          role: targetIsAdmin ? 'admin' : 'user',
          online: true,
        });
      }
    }
    return Array.from(byEmail.values()).sort((a, b) => {
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return a.email.localeCompare(b.email);
    });
  }

  function buildAdminSnapshot(callerIsOwner: boolean) {
    const activeDirectives = Object.values(store.directives)
      .filter((d) => hasAnyActiveEffect(d) || d.wipeLocalNonce > 0)
      .filter((d) => {
        if (callerIsOwner) return true;
        if (d.targetKey === '__all_admins__' || d.targetKey === '__everyone__') return false;
        if (d.targetEmail && isKnownAdminEmail(d.targetEmail)) return false;
        return true;
      })
      .sort((a, b) => {
        const aGroup = isGroupTargetKey(a.targetKey) ? 0 : 1;
        const bGroup = isGroupTargetKey(b.targetKey) ? 0 : 1;
        if (aGroup !== bGroup) return aGroup - bGroup;
        return b.updatedAt - a.updatedAt;
      });
    return {
      ok: true as const,
      callerIsOwner,
      directives: activeDirectives,
      onlineTargets: getOnlineTargets(callerIsOwner),
      updatedAt: store.updatedAt,
    };
  }

  function sendSseEvent(res: Response, eventName: string, payload: unknown): void {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      // Closed stream
    }
  }

  function broadcastToAffectedClients(targetKey: string): number {
    let delivered = 0;
    for (const client of sseClients.values()) {
      if (client.isOwner || isOwnerEmail(client.email)) continue;
      const clientIsAdmin = client.isAdmin || isKnownAdminEmail(client.email);
      const matches =
        targetKey === '__everything__' ||
        targetKey === '__everyone__' ||
        (targetKey === '__all__' && !clientIsAdmin) ||
        (targetKey === '__all_admins__' && clientIsAdmin) ||
        client.emailKey === targetKey;

      if (matches) {
        const eff = computeEffectiveDirective(client.email);
        sendSseEvent(client.res, 'directive', {
          immune: eff.immune,
          directive: eff.directive,
        });
        delivered += 1;
      }
    }
    return delivered;
  }

  // 1. Live SSE stream for connected users (including non-owner Admins!)
  app.get('/api/nuke/stream', (req: Request, res: Response) => {
    const email = normalizeEmail(req.query.email);
    const displayName = cleanString(req.query.name, 80, email.split('@')[0] || 'User');

    if (!isValidEmail(email)) {
      res.status(400).json({ ok: false, error: 'Valid email is required.' });
      return;
    }

    if (sseClients.size >= MAX_SSE_CLIENTS) {
      res.status(503).json({ ok: false, error: 'Stream capacity reached.' });
      return;
    }

    let existingForEmail = 0;
    for (const c of sseClients.values()) {
      if (c.email === email) existingForEmail += 1;
    }
    if (existingForEmail >= MAX_CONNECTIONS_PER_EMAIL) {
      res.status(429).json({ ok: false, error: 'Too many active streams for this account.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const id = crypto.randomUUID();
    const emailKey = emailToKey(email);
    const owner = isOwnerEmail(email);
    const admin = isKnownAdminEmail(email);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(id);
      }
    }, 25_000);

    const client: NukeSseClient = {
      id,
      email,
      emailKey,
      displayName,
      isOwner: owner,
      isAdmin: admin,
      res,
      heartbeat,
    };
    sseClients.set(id, client);

    const initial = computeEffectiveDirective(email);
    sendSseEvent(res, 'init', {
      immune: initial.immune,
      directive: initial.directive,
    });

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(id);
    });
  });

  // 2. Snapshot effective state for any user or non-owner Admin
  app.get('/api/nuke/state', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const email = normalizeEmail(req.query.email);
    if (!email) {
      res.json({
        ok: true,
        immune: false,
        directive: createEmptyDirective(),
      });
      return;
    }
    const eff = computeEffectiveDirective(email);
    res.json({
      ok: true,
      immune: eff.immune,
      directive: eff.directive,
    });
  });

  // 3. Admin/Owner snapshot endpoint
  app.get('/api/nuke/admin/state', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await verifyAdminCaller(req);
    if (!caller) {
      res.status(403).json({ ok: false, error: 'Verified Administrator access required.' });
      return;
    }
    res.json(buildAdminSnapshot(caller.isOwner));
  });

  // 4. Apply/update Nuke directive (Owners can target Admins & all_admins/everyone; regular Admins can only target non-admins!)
  app.post('/api/nuke/apply', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await verifyAdminCaller(req);
    if (!caller) {
      res.status(403).json({ ok: false, error: 'Verified Administrator access required.' });
      return;
    }

    const body = parseJsonBody(req);
    const rawScope = String(body.scope || 'user');
    const scope: 'user' | 'all' | 'all_admins' | 'everyone' =
      rawScope === 'all' || rawScope === 'all_admins' || rawScope === 'everyone'
        ? rawScope
        : 'user';

    let targetKey = '__all__';
    let targetEmail = '';
    let targetName = defaultGroupLabel('__all__');

    if (scope === 'all_admins' || scope === 'everyone') {
      if (!caller.isOwner) {
        res.status(403).json({
          ok: false,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can Nuke Admin accounts.',
        });
        return;
      }
      targetKey = scope === 'all_admins' ? '__all_admins__' : '__everyone__';
      targetName = defaultGroupLabel(targetKey);
    } else if (scope === 'user') {
      const rawEmail = normalizeEmail(body.targetEmail);
      if (!isValidEmail(rawEmail)) {
        res.status(400).json({ ok: false, error: 'Select a valid target user email.' });
        return;
      }
      if (isOwnerEmail(rawEmail)) {
        res.status(403).json({
          ok: false,
          error: 'Owner accounts (adamfavipad@gmail.com & 516749@bsd48.org) are permanently immune.',
        });
        return;
      }
      if (rawEmail === caller.email) {
        res.status(400).json({ ok: false, error: 'You cannot target your own session.' });
        return;
      }
      if (isKnownAdminEmail(rawEmail) && !caller.isOwner) {
        res.status(403).json({
          ok: false,
          error: 'Only Owners (adamfavipad@gmail.com & 516749@bsd48.org) can Nuke Admin accounts.',
        });
        return;
      }
      targetEmail = rawEmail;
      targetKey = emailToKey(rawEmail);
      targetName = cleanString(body.targetName, 120, rawEmail);
    }

    const existing =
      store.directives[targetKey] || createEmptyDirective(targetKey, targetEmail, targetName);
    const patch =
      body.patch && typeof body.patch === 'object' && !Array.isArray(body.patch)
        ? (body.patch as Record<string, unknown>)
        : body;

    const triggerWipe = Boolean(body.triggerWipeLocal);

    const nextStop =
      typeof patch.stopAllFunctions === 'boolean'
        ? patch.stopAllFunctions
        : existing.stopAllFunctions;
    const nextRemoveHtml =
      typeof patch.removeAllHtml === 'boolean'
        ? patch.removeAllHtml
        : existing.removeAllHtml;
    const nextIconPack =
      typeof patch.iconPack === 'string' && ICON_PACK_SET.has(patch.iconPack as NukeIconPack)
        ? (patch.iconPack as NukeIconPack)
        : existing.iconPack;
    const nextScriptMode =
      typeof patch.scriptMode === 'string' && SCRIPT_MODE_SET.has(patch.scriptMode as NukeScriptMode)
        ? (patch.scriptMode as NukeScriptMode)
        : existing.scriptMode;
    const nextTrapScreen =
      typeof patch.forceTrapScreen === 'string' &&
      TRAP_SCREEN_SET.has(patch.forceTrapScreen as NukeTrapScreen)
        ? (patch.forceTrapScreen as NukeTrapScreen)
        : existing.forceTrapScreen;
    const nextTrapMessage =
      typeof patch.trapMessage === 'string'
        ? cleanString(patch.trapMessage, 200, '')
        : existing.trapMessage;
    const nextInputJammer =
      typeof patch.inputJammer === 'string' &&
      INPUT_JAMMER_SET.has(patch.inputJammer as NukeInputJammer)
        ? (patch.inputJammer as NukeInputJammer)
        : existing.inputJammer;
    const nextVisualChaos =
      typeof patch.visualChaos === 'string' &&
      VISUAL_CHAOS_SET.has(patch.visualChaos as NukeVisualChaos)
        ? (patch.visualChaos as NukeVisualChaos)
        : existing.visualChaos;

    const nextNonce = triggerWipe ? existing.wipeLocalNonce + 1 : existing.wipeLocalNonce;

    const now = Date.now();
    const updated: NukeDirective = {
      targetKey,
      targetEmail,
      targetName,
      stopAllFunctions: nextStop,
      removeAllHtml: nextRemoveHtml,
      iconPack: nextIconPack,
      scriptMode: nextScriptMode,
      forceTrapScreen: nextTrapScreen,
      trapMessage: nextTrapMessage,
      inputJammer: nextInputJammer,
      visualChaos: nextVisualChaos,
      wipeLocalNonce: nextNonce,
      updatedBy: caller.email,
      updatedAt: now,
    };

    if (hasAnyActiveEffect(updated) || updated.wipeLocalNonce > 0) {
      store.directives[targetKey] = updated;
      void syncDirectiveToFirestore(updated, caller.firebaseToken);
    } else {
      delete store.directives[targetKey];
      void deleteDirectiveFromFirestore(targetKey, caller.firebaseToken);
    }

    store.updatedAt = now;
    persistToDisk();

    const affectedOnlineCount = broadcastToAffectedClients(targetKey);

    res.json({
      ...buildAdminSnapshot(caller.isOwner),
      appliedDirective: updated,
      affectedOnlineCount,
    });
  });

  // 5. Instant Disarm / Restore (non-owner Admins cannot disarm Owner-issued Admin nukes!)
  app.post('/api/nuke/disarm', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await verifyAdminCaller(req);
    if (!caller) {
      res.status(403).json({ ok: false, error: 'Verified Administrator access required.' });
      return;
    }

    const body = parseJsonBody(req);
    const targetKey = cleanString(body.targetKey, 128, '__everything__');
    const now = Date.now();

    if (targetKey === '__everything__') {
      const keys = Object.keys(store.directives);
      for (const k of keys) {
        const d = store.directives[k];
        if (!caller.isOwner) {
          // Regular Admins can only disarm non-admin targets
          if (k === '__all_admins__' || k === '__everyone__') continue;
          if (d?.targetEmail && isKnownAdminEmail(d.targetEmail)) continue;
        }
        delete store.directives[k];
        void deleteDirectiveFromFirestore(k, caller.firebaseToken);
      }
      store.updatedAt = now;
      persistToDisk();
      const restoredCount = broadcastToAffectedClients('__everything__');
      res.json({
        ...buildAdminSnapshot(caller.isOwner),
        restoredCount,
      });
      return;
    }

    if (!isValidTargetKey(targetKey)) {
      res.status(400).json({ ok: false, error: 'Invalid target key.' });
      return;
    }

    const existing = store.directives[targetKey];
    if (
      !caller.isOwner &&
      (targetKey === '__all_admins__' ||
        targetKey === '__everyone__' ||
        (existing?.targetEmail && isKnownAdminEmail(existing.targetEmail)))
    ) {
      res.status(403).json({
        ok: false,
        error: 'Only Owners can disarm Nuke overrides placed on Admin accounts.',
      });
      return;
    }

    delete store.directives[targetKey];
    void deleteDirectiveFromFirestore(targetKey, caller.firebaseToken);
    store.updatedAt = now;
    persistToDisk();

    const restoredCount = broadcastToAffectedClients(targetKey);
    res.json({
      ...buildAdminSnapshot(caller.isOwner),
      restoredCount,
    });
  });
}
