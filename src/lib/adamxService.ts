import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OWNER_EMAILS,
  PRE_WHITELISTED_EMAILS,
  STANDALONE_ADMIN_EMAILS,
  STANDALONE_MOD_EMAILS,
  db,
  handleFirestoreError,
  logFirestoreError,
  OperationType,
} from './firebase';
import type {
  AnnouncementData,
  AnnouncementStyle,
  AppealKind,
  AppealRecord,
  AppealStatus,
  AuditCategory,
  AuditLogEntry,
  CopyStrikeEnforcementMode,
  CopyStrikeRecord,
  CopyStrikeStatus,
  CopyStrikeTask,
  CopyStrikeViolationType,
  DomainFilterConfig,
  SiteSettingsConfig,
  SpotlightConfig,
  SpotlightItem,
  UpdateCategory,
  UpdateEntry,
  UserBans,
  UserRecord,
  UserRole,
  WhitelistEntry,
} from '../types';

export const DEFAULT_BANS: UserBans = {
  search: false,
  games: false,
  apps: false,
  history: false,
  settings: false,
  full: false,
};

export const DEFAULT_ANNOUNCEMENT: AnnouncementData = {
  enabled: false,
  message: '',
  style: 'info',
  linkText: '',
  linkUrl: '',
  updatedBy: '',
  updatedAt: 0,
};

export const DEFAULT_SITE_SETTINGS: SiteSettingsConfig = {
  requireWhitelist: true,
  maintenanceMode: false,
  maintenanceMessage:
    'adamx is undergoing scheduled maintenance. Please check back shortly.',
  allowBrowser: true,
  allowGames: true,
  allowApps: true,
  allowHistory: true,
  allowSettings: true,
  allowAppeals: true,
  updatedBy: '',
  updatedAt: 0,
};

export const DEFAULT_DOMAIN_FILTERS: DomainFilterConfig = {
  blockedDomains: [],
  blockedKeywords: [],
  blockMessage: 'This destination is restricted by your adamx administrator.',
  updatedBy: '',
  updatedAt: 0,
};

export const DEFAULT_SPOTLIGHT: SpotlightConfig = {
  items: [],
  updatedBy: '',
  updatedAt: 0,
};

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailToKey(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9]/g, '_');
}

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return normalizeEmail(email) === BOOTSTRAPPED_ADMIN_EMAIL;
}

export function isOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = normalizeEmail(email);
  return (OWNER_EMAILS as readonly string[]).includes(normalized);
}

export function isStandaloneAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = normalizeEmail(email);
  return (STANDALONE_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export function isStandaloneModEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = normalizeEmail(email);
  return (STANDALONE_MOD_EMAILS as readonly string[]).includes(normalized);
}

export function isStandaloneStaffEmail(email?: string | null): boolean {
  return isStandaloneAdminEmail(email) || isStandaloneModEmail(email);
}

export function isPreWhitelistedEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = normalizeEmail(email);
  return (PRE_WHITELISTED_EMAILS as readonly string[]).includes(normalized);
}

export function toMillis(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val instanceof Timestamp) return val.toMillis();
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: unknown }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function isAnyBanFlagOn(bans?: Partial<UserBans> | null): boolean {
  if (!bans) return false;
  return Boolean(
    bans.full ||
      bans.search ||
      bans.games ||
      bans.apps ||
      bans.history ||
      bans.settings
  );
}

/**
 * Returns the effective active bans for a user, honoring temporary ban expiry (`banExpiresAt`).
 * If `banExpiresAt > 0 && Date.now() >= banExpiresAt`, temporary bans automatically lift.
 */
export function getEffectiveBans(user?: UserRecord | null): UserBans {
  if (!user) return { ...DEFAULT_BANS };
  if (isOwnerEmail(user.email)) {
    return { ...DEFAULT_BANS };
  }
  if (user.banExpiresAt > 0 && Date.now() >= user.banExpiresAt) {
    return { ...DEFAULT_BANS };
  }
  return {
    search: Boolean(user.bans?.search),
    games: Boolean(user.bans?.games),
    apps: Boolean(user.bans?.apps),
    history: Boolean(user.bans?.history),
    settings: Boolean(user.bans?.settings),
    full: Boolean(user.bans?.full),
  };
}

// Auto-correct device clock skew against server/Firestore UTC time
let serverClockOffsetMs = 0;

export function syncServerClock(serverNowMs?: number | null): void {
  if (typeof serverNowMs !== 'number' || !Number.isFinite(serverNowMs) || serverNowMs <= 0) {
    return;
  }
  const offset = serverNowMs - Date.now();
  // Only apply offset when device clock actually differs by more than 15s (ignore minor network latency)
  serverClockOffsetMs = Math.abs(offset) > 15_000 ? offset : 0;
}

export function getSyncedNow(): number {
  return Date.now() + serverClockOffsetMs;
}

export function isUserOnline(user: UserRecord): boolean {
  if (!user.online) return false;
  if (!user.lastActiveAt) return false;
  // Consider online if heartbeat was within the last 2.5 minutes (heartbeats pulse every 20s)
  return getSyncedNow() - user.lastActiveAt < 2.5 * 60 * 1000;
}

export function formatRelativeTime(ms: number): string {
  if (!ms) return 'Never';
  const diffSec = Math.max(0, Math.floor((getSyncedNow() - ms) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString();
}

export function formatRemainingDuration(expiresAt: number): string {
  if (!expiresAt) return 'Permanent';
  const diff = expiresAt - Date.now();
  if (diff <= 0) return 'Expired';
  const mins = Math.ceil(diff / 60000);
  if (mins < 60) return `${mins}m remaining`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m remaining`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h remaining`;
}

export function parseUserDoc(id: string, raw: Record<string, unknown>): UserRecord {
  const rawBans = (raw.bans ?? {}) as Partial<UserBans>;
  return {
    uid: String(raw.uid || id),
    email: String(raw.email || ''),
    displayName: String(raw.displayName || ''),
    role:
      raw.role === 'admin' || raw.role === 'moderator' ? raw.role : 'viewer',
    whitelisted: Boolean(raw.whitelisted),
    bans: {
      search: Boolean(rawBans.search),
      games: Boolean(rawBans.games),
      apps: Boolean(rawBans.apps),
      history: Boolean(rawBans.history),
      settings: Boolean(rawBans.settings),
      full: Boolean(rawBans.full),
    },
    banReason: String(raw.banReason || ''),
    banExpiresAt: typeof raw.banExpiresAt === 'number' ? raw.banExpiresAt : 0,
    online: Boolean(raw.online),
    currentSection: String(raw.currentSection || 'browser'),
    lastActivity: String(raw.lastActivity || ''),
    lastActiveAt: toMillis(raw.lastActiveAt),
    joinedAt: toMillis(raw.joinedAt),
    updatedAt: toMillis(raw.updatedAt),
  };
}

export function parseWhitelistDoc(
  id: string,
  raw: Record<string, unknown>
): WhitelistEntry {
  return {
    id,
    email: String(raw.email || ''),
    displayName: String(raw.displayName || ''),
    note: String(raw.note || ''),
    active: Boolean(raw.active),
    addedBy: String(raw.addedBy || ''),
    addedByEmail: String(raw.addedByEmail || ''),
    createdAt: toMillis(raw.createdAt),
    updatedAt: toMillis(raw.updatedAt),
  };
}

export function parseAnnouncementDoc(
  raw: Record<string, unknown>
): AnnouncementData {
  const style =
    raw.style === 'warning' || raw.style === 'urgent' ? raw.style : 'info';
  return {
    enabled: Boolean(raw.enabled),
    message: String(raw.message || ''),
    style,
    linkText: String(raw.linkText || ''),
    linkUrl: String(raw.linkUrl || ''),
    updatedBy: String(raw.updatedBy || ''),
    updatedAt: toMillis(raw.updatedAt),
  };
}

export function parseUpdateDoc(
  id: string,
  raw: Record<string, unknown>
): UpdateEntry {
  const cat = raw.category;
  const category: UpdateCategory =
    cat === 'fix' ||
    cat === 'security' ||
    cat === 'announcement' ||
    cat === 'games'
      ? cat
      : 'feature';
  return {
    id,
    title: String(raw.title || ''),
    version: String(raw.version || ''),
    dateLabel: String(raw.dateLabel || ''),
    description: String(raw.description || ''),
    category,
    pinned: Boolean(raw.pinned),
    published: raw.published !== false,
    authorUid: String(raw.authorUid || ''),
    authorName: String(raw.authorName || ''),
    createdAt: toMillis(raw.createdAt),
    updatedAt: toMillis(raw.updatedAt),
  };
}

export function parseAuditDoc(
  id: string,
  raw: Record<string, unknown>
): AuditLogEntry {
  const cat = raw.category;
  const category: AuditCategory =
    cat === 'whitelist' ||
    cat === 'ban' ||
    cat === 'role' ||
    cat === 'announcement' ||
    cat === 'update' ||
    cat === 'appeal'
      ? cat
      : 'config';
  return {
    id,
    action: String(raw.action || ''),
    category,
    actorUid: String(raw.actorUid || ''),
    actorEmail: String(raw.actorEmail || ''),
    targetEmail: String(raw.targetEmail || ''),
    details: String(raw.details || ''),
    createdAt: toMillis(raw.createdAt),
  };
}

export function parseSiteSettingsDoc(
  raw: Record<string, unknown>
): SiteSettingsConfig {
  return {
    requireWhitelist:
      typeof raw.requireWhitelist === 'boolean' ? raw.requireWhitelist : true,
    maintenanceMode: Boolean(raw.maintenanceMode),
    maintenanceMessage: String(
      raw.maintenanceMessage || DEFAULT_SITE_SETTINGS.maintenanceMessage
    ),
    allowBrowser: raw.allowBrowser !== false,
    allowGames: raw.allowGames !== false,
    allowApps: raw.allowApps !== false,
    allowHistory: raw.allowHistory !== false,
    allowSettings: raw.allowSettings !== false,
    allowAppeals: raw.allowAppeals !== false,
    updatedBy: String(raw.updatedBy || ''),
    updatedAt: toMillis(raw.updatedAt),
  };
}

export function parseDomainFiltersDoc(
  raw: Record<string, unknown>
): DomainFilterConfig {
  return {
    blockedDomains: Array.isArray(raw.blockedDomains)
      ? raw.blockedDomains.map(String).filter(Boolean)
      : [],
    blockedKeywords: Array.isArray(raw.blockedKeywords)
      ? raw.blockedKeywords.map(String).filter(Boolean)
      : [],
    blockMessage: String(
      raw.blockMessage || DEFAULT_DOMAIN_FILTERS.blockMessage
    ),
    updatedBy: String(raw.updatedBy || ''),
    updatedAt: toMillis(raw.updatedAt),
  };
}

export function parseSpotlightDoc(
  raw: Record<string, unknown>
): SpotlightConfig {
  const items: SpotlightItem[] = Array.isArray(raw.items)
    ? raw.items
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it, idx) => ({
          id: String(it.id || `spot-${idx}`),
          title: String(it.title || ''),
          url: String(it.url || ''),
          category: String(it.category || 'Featured'),
          description: String(it.description || ''),
        }))
        .filter((it) => it.title && it.url)
    : [];
  return {
    items,
    updatedBy: String(raw.updatedBy || ''),
    updatedAt: toMillis(raw.updatedAt),
  };
}

export function parseAppealDoc(
  id: string,
  raw: Record<string, unknown>
): AppealRecord {
  const kind: AppealKind =
    raw.kind === 'ban_appeal' ? 'ban_appeal' : 'whitelist_request';
  const status: AppealStatus =
    raw.status === 'approved' || raw.status === 'dismissed'
      ? raw.status
      : 'open';
  return {
    id,
    uid: String(raw.uid || ''),
    email: String(raw.email || ''),
    displayName: String(raw.displayName || ''),
    kind,
    message: String(raw.message || ''),
    status,
    resolutionNote: String(raw.resolutionNote || ''),
    resolvedBy: String(raw.resolvedBy || ''),
    createdAt: toMillis(raw.createdAt),
    updatedAt: toMillis(raw.updatedAt),
  };
}

const EMAIL_SESSION_KEY = 'adamx:email_session:v1';

export interface SavedEmailSession {
  email: string;
  displayName: string;
}

export function loadSavedEmailSession(): SavedEmailSession | null {
  try {
    const raw = localStorage.getItem(EMAIL_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedEmailSession>;
    const email = normalizeEmail(parsed.email || '');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
    return {
      email,
      displayName: String(parsed.displayName || '').trim().slice(0, 120),
    };
  } catch {
    return null;
  }
}

export function saveEmailSession(session: SavedEmailSession): void {
  try {
    localStorage.setItem(
      EMAIL_SESSION_KEY,
      JSON.stringify({
        email: normalizeEmail(session.email),
        displayName: session.displayName.trim().slice(0, 120),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearEmailSession(): void {
  try {
    localStorage.removeItem(EMAIL_SESSION_KEY);
  } catch {
    // Ignore
  }
}

const inFlightProfileEnsures = new Map<string, Promise<void>>();

/**
 * Ensures the visitor/member has a canonical `/users/{emailKey}` profile document
 * without requiring Google OAuth (so school accounts never hit institution OAuth blocks).
 */
export async function ensureEmailProfile(params: {
  email: string;
  displayName?: string;
  isVerifiedRootAdmin?: boolean;
  authUid?: string;
}): Promise<void> {
  const email = normalizeEmail(params.email);
  const userKey = emailToKey(email);
  if (!email || !userKey) return;

  const inflightKey = `${userKey}:${params.isVerifiedRootAdmin ? 'root' : 'std'}`;
  const existingPromise = inFlightProfileEnsures.get(inflightKey);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    const userRef = doc(db, 'users', userKey);
    const path = `users/${userKey}`;
    const isVerifiedRoot = Boolean(
      params.isVerifiedRootAdmin && isBootstrappedAdminEmail(email)
    );

    const fallbackServerRegister = async () => {
      if (isVerifiedRoot) return;
      try {
        await fetch('/api/access-register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            displayName: params.displayName?.trim() || '',
          }),
          cache: 'no-store',
        });
      } catch {
        // Ignore network fallback failure
      }
    };

    const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          reject(new Error('Firestore client request timed out'));
        }, ms);
        promise.then(
          (val) => {
            window.clearTimeout(timer);
            resolve(val);
          },
          (err) => {
            window.clearTimeout(timer);
            reject(err);
          }
        );
      });

    try {
      const snap = isVerifiedRoot
        ? await getDoc(userRef)
        : await withTimeout(getDoc(userRef), 3500);
      const chosenName = (
        params.displayName?.trim() || email.split('@')[0]
      ).slice(0, 120);

      if (!snap.exists()) {
        const writeOp = setDoc(userRef, {
          uid: userKey,
          email,
          displayName: chosenName,
          role: isVerifiedRoot ? 'admin' : 'viewer',
          whitelisted: isVerifiedRoot,
          bans: { ...DEFAULT_BANS },
          banReason: '',
          banExpiresAt: 0,
          online: true,
          currentSection: 'browser',
          lastActivity: 'Entered adamx',
          lastActiveAt: serverTimestamp(),
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await (isVerifiedRoot ? writeOp : withTimeout(writeOp, 3500));
      } else {
        const existingData = snap.data();
        const nextName =
          params.displayName?.trim().slice(0, 120) ||
          String(existingData.displayName || chosenName);

        if (
          isVerifiedRoot &&
          (existingData.role !== 'admin' || !existingData.whitelisted)
        ) {
          await updateDoc(userRef, {
            displayName: nextName,
            role: 'admin',
            whitelisted: true,
            online: true,
            currentSection: String(existingData.currentSection || 'browser'),
            lastActivity: 'Active in adamx',
            lastActiveAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const updateOp = updateDoc(userRef, {
            displayName: nextName,
            online: true,
            currentSection: String(existingData.currentSection || 'browser'),
            lastActivity: 'Active in adamx',
            lastActiveAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await (isVerifiedRoot ? updateOp : withTimeout(updateOp, 3500));
        }
      }

      // If verified bootstrapped admin, ensure their email is present in whitelist too
      if (isVerifiedRoot && params.authUid) {
        const wlRef = doc(db, 'whitelist', userKey);
        const wlSnap = await getDoc(wlRef);
        if (!wlSnap.exists()) {
          await setDoc(wlRef, {
            email,
            displayName: chosenName,
            note: 'Primary adamx administrator',
            active: true,
            addedBy: params.authUid,
            addedByEmail: email,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, path);
      // Fallback via same-origin Express proxy if school Wi-Fi blocks or slows firestore.googleapis.com
      await fallbackServerRegister();
    }
  })();

  inFlightProfileEnsures.set(inflightKey, run);
  try {
    await run;
  } finally {
    inFlightProfileEnsures.delete(inflightKey);
  }
}

export async function updateUserPresence(
  userKey: string,
  patch: {
    online: boolean;
    currentSection: string;
    lastActivity: string;
  }
): Promise<void> {
  if (!userKey) return;
  const path = `users/${userKey}`;
  try {
    await updateDoc(doc(db, 'users', userKey), {
      online: patch.online,
      currentSection: patch.currentSection.slice(0, 64),
      lastActivity: patch.lastActivity.slice(0, 180),
      lastActiveAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-fatal background heartbeat
    logFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function writeAuditLog(params: {
  action: string;
  category: AuditCategory;
  actorUid: string;
  actorEmail: string;
  targetEmail?: string;
  details: string;
}): Promise<void> {
  const path = 'auditLogs';
  try {
    await addDoc(collection(db, 'auditLogs'), {
      action: params.action.slice(0, 120),
      category: params.category,
      actorUid: params.actorUid,
      actorEmail: normalizeEmail(params.actorEmail),
      targetEmail: normalizeEmail(params.targetEmail || ''),
      details: params.details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    logFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Whitelist CRUD ---

export async function upsertWhitelistEntry(params: {
  email: string;
  displayName: string;
  note: string;
  active: boolean;
  actorUid: string;
  actorEmail: string;
  matchedUserUid?: string;
  preserveEmptyFields?: boolean;
}): Promise<void> {
  const normalized = normalizeEmail(params.email);
  const key = emailToKey(normalized);
  if (!key) throw new Error('Invalid email address');

  const path = `whitelist/${key}`;
  try {
    const ref = doc(db, 'whitelist', key);
    const snap = await getDoc(ref);
    const cleanNameInput = params.displayName.trim().slice(0, 120);
    const cleanNoteInput = params.note.trim().slice(0, 300);

    let finalName = cleanNameInput;
    let finalNote = cleanNoteInput;

    if (!snap.exists()) {
      await setDoc(ref, {
        email: normalized,
        displayName: finalName,
        note: finalNote,
        active: params.active,
        addedBy: params.actorUid,
        addedByEmail: normalizeEmail(params.actorEmail),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data();
      if (params.preserveEmptyFields) {
        if (!finalName && typeof existingData.displayName === 'string') {
          finalName = existingData.displayName.slice(0, 120);
        }
        if (!finalNote && typeof existingData.note === 'string') {
          finalNote = existingData.note.slice(0, 300);
        }
      }
      await updateDoc(ref, {
        displayName: finalName,
        note: finalNote,
        active: params.active,
        addedBy: params.actorUid,
        addedByEmail: normalizeEmail(params.actorEmail),
        updatedAt: serverTimestamp(),
      });
    }

    // Best-effort sync of canonical `/users/{key}` and any legacy `/users/{matchedUserUid}` doc
    // Never let a legacy user doc schema block the authoritative whitelist write!
    try {
      const canonicalRef = doc(db, 'users', key);
      const canonicalSnap = await getDoc(canonicalRef);
      if (canonicalSnap.exists()) {
        const patch: Record<string, unknown> = {
          whitelisted: params.active,
          updatedAt: serverTimestamp(),
        };
        if (finalName) {
          patch.displayName = finalName;
        }
        await updateDoc(canonicalRef, patch);
      } else {
        await setDoc(canonicalRef, {
          uid: key,
          email: normalized,
          displayName: finalName || normalized.split('@')[0],
          role: 'viewer',
          whitelisted: params.active,
          bans: { ...DEFAULT_BANS },
          banReason: '',
          banExpiresAt: 0,
          online: false,
          currentSection: 'browser',
          lastActivity: params.active
            ? 'Pre-whitelisted (not signed in yet)'
            : 'Whitelist paused',
          lastActiveAt: serverTimestamp(),
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (syncErr) {
      logFirestoreError(syncErr, OperationType.WRITE, `users/${key}`);
    }

    if (params.matchedUserUid && params.matchedUserUid !== key) {
      try {
        const legacyRef = doc(db, 'users', params.matchedUserUid);
        const legacySnap = await getDoc(legacyRef);
        if (legacySnap.exists()) {
          const patch: Record<string, unknown> = {
            whitelisted: params.active,
            updatedAt: serverTimestamp(),
          };
          if (finalName) patch.displayName = finalName;
          await updateDoc(legacyRef, patch);
        }
      } catch (legacyErr) {
        logFirestoreError(
          legacyErr,
          OperationType.UPDATE,
          `users/${params.matchedUserUid}`
        );
      }
    }

    await writeAuditLog({
      action: params.active ? 'Whitelisted email' : 'Paused whitelist email',
      category: 'whitelist',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: normalized,
      details: `${params.active ? 'Allowed' : 'Disabled'} ${normalized}${finalName ? ` (${finalName})` : ''}${finalNote ? ` — ${finalNote}` : ''}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteWhitelistEntry(params: {
  email: string;
  actorUid: string;
  actorEmail: string;
  matchedUserUid?: string;
}): Promise<void> {
  const normalized = normalizeEmail(params.email);
  const key = emailToKey(normalized);
  const path = `whitelist/${key}`;
  try {
    await deleteDoc(doc(db, 'whitelist', key));

    // Best-effort sync of canonical and legacy user docs
    const idsToSync = Array.from(
      new Set([key, ...(params.matchedUserUid ? [params.matchedUserUid] : [])])
    );
    for (const docId of idsToSync) {
      try {
        const userRef = doc(db, 'users', docId);
        const userSnap = await getDoc(userRef);
        if (userSnap.exists()) {
          await updateDoc(userRef, {
            whitelisted: false,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (syncErr) {
        logFirestoreError(syncErr, OperationType.UPDATE, `users/${docId}`);
      }
    }

    await writeAuditLog({
      action: 'Removed email from whitelist',
      category: 'whitelist',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: normalized,
      details: `Removed ${normalized} from the adamx email whitelist`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Ban Management ---

export async function updateUserBans(params: {
  targetUser: UserRecord;
  bans: UserBans;
  banReason: string;
  banExpiresAt: number;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const path = `users/${params.targetUser.uid}`;
  const cleanBans: UserBans = {
    search: Boolean(params.bans.search),
    games: Boolean(params.bans.games),
    apps: Boolean(params.bans.apps),
    history: Boolean(params.bans.history),
    settings: Boolean(params.bans.settings),
    full: Boolean(params.bans.full),
  };
  const anyActive = isAnyBanFlagOn(cleanBans);
  const cleanReason = anyActive ? params.banReason.trim().slice(0, 400) : '';
  const cleanExpires = anyActive && params.banExpiresAt > 0 ? params.banExpiresAt : 0;

  try {
    await updateDoc(doc(db, 'users', params.targetUser.uid), {
      bans: cleanBans,
      banReason: cleanReason,
      banExpiresAt: cleanExpires,
      updatedAt: serverTimestamp(),
    });

    const activeLabels = Object.entries(cleanBans)
      .filter(([, on]) => on)
      .map(([k]) => k);

    await writeAuditLog({
      action: anyActive ? 'Updated user restrictions' : 'Restored user access',
      category: 'ban',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: params.targetUser.email,
      details: anyActive
        ? `Active restrictions: ${activeLabels.join(', ')}${cleanReason ? ` · Reason: ${cleanReason}` : ''}${cleanExpires ? ` · Temporary` : ' · Permanent'}`
        : `Cleared all bans and restored full access for ${params.targetUser.email}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function banUserByEmail(params: {
  email: string;
  displayName?: string;
  bans: UserBans;
  banReason: string;
  banExpiresAt: number;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const normalized = normalizeEmail(params.email);
  const key = emailToKey(normalized);
  if (!key) throw new Error('Invalid email address');
  const path = `users/${key}`;
  const cleanBans: UserBans = {
    search: Boolean(params.bans.search),
    games: Boolean(params.bans.games),
    apps: Boolean(params.bans.apps),
    history: Boolean(params.bans.history),
    settings: Boolean(params.bans.settings),
    full: Boolean(params.bans.full),
  };
  const anyActive = isAnyBanFlagOn(cleanBans);
  const cleanReason = anyActive ? params.banReason.trim().slice(0, 400) : '';
  const cleanExpires = anyActive && params.banExpiresAt > 0 ? params.banExpiresAt : 0;

  try {
    const ref = doc(db, 'users', key);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        bans: cleanBans,
        banReason: cleanReason,
        banExpiresAt: cleanExpires,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: key,
        email: normalized,
        displayName:
          params.displayName?.trim().slice(0, 120) || normalized.split('@')[0],
        role: 'viewer',
        whitelisted: false,
        bans: cleanBans,
        banReason: cleanReason,
        banExpiresAt: cleanExpires,
        online: false,
        currentSection: 'browser',
        lastActivity: 'Restricted by admin',
        lastActiveAt: serverTimestamp(),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const activeLabels = Object.entries(cleanBans)
      .filter(([, on]) => on)
      .map(([k]) => k);

    await writeAuditLog({
      action: anyActive ? 'Updated user restrictions' : 'Restored user access',
      category: 'ban',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: normalized,
      details: anyActive
        ? `Active restrictions: ${activeLabels.join(', ')}${cleanReason ? ` · Reason: ${cleanReason}` : ''}${cleanExpires ? ' · Temporary' : ' · Permanent'}`
        : `Cleared all bans and restored full access for ${normalized}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteUserRecord(params: {
  targetUser: UserRecord;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const emailKey = emailToKey(params.targetUser.email);
  const path = `users/${params.targetUser.uid}`;
  try {
    await deleteDoc(doc(db, 'users', params.targetUser.uid));
    const adminRef = doc(db, 'admins', emailKey);
    const adminSnap = await getDoc(adminRef);
    if (adminSnap.exists()) {
      await deleteDoc(adminRef);
    }
    const wlRef = doc(db, 'whitelist', emailKey);
    const wlSnap = await getDoc(wlRef);
    if (wlSnap.exists()) {
      await deleteDoc(wlRef);
    }
    await writeAuditLog({
      action: 'Deleted user record',
      category: 'whitelist',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: params.targetUser.email,
      details: `Removed ${params.targetUser.email} from directory, roles, and whitelist`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Roles & Permissions ---

export async function updateUserRole(params: {
  targetUser: UserRecord;
  newRole: UserRole;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const normalized = normalizeEmail(params.targetUser.email);
  const emailKey = emailToKey(normalized);
  const userPath = `users/${params.targetUser.uid}`;
  const adminPath = `admins/${emailKey}`;
  try {
    const userPatch: Record<string, unknown> = {
      role: params.newRole,
      updatedAt: serverTimestamp(),
    };
    if (params.newRole !== 'viewer') {
      userPatch.whitelisted = true;
    }
    await updateDoc(doc(db, 'users', params.targetUser.uid), userPatch);

    const adminRef = doc(db, 'admins', emailKey);
    if (params.newRole === 'viewer') {
      const existing = await getDoc(adminRef);
      if (existing.exists()) {
        await deleteDoc(adminRef);
      }
    } else {
      const existing = await getDoc(adminRef);
      if (existing.exists()) {
        await updateDoc(adminRef, {
          role: params.newRole,
          email: normalized,
          grantedBy: normalizeEmail(params.actorEmail),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(adminRef, {
          uid: emailKey,
          email: normalized,
          role: params.newRole,
          grantedBy: normalizeEmail(params.actorEmail),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Ensure promoted admin/moderator is also actively whitelisted
      const wlRef = doc(db, 'whitelist', emailKey);
      const wlSnap = await getDoc(wlRef);
      if (!wlSnap.exists()) {
        await setDoc(wlRef, {
          email: normalized,
          displayName: (
            params.targetUser.displayName || normalized.split('@')[0]
          ).slice(0, 120),
          note: `Auto-whitelisted (${params.newRole})`,
          active: true,
          addedBy: params.actorUid,
          addedByEmail: normalizeEmail(params.actorEmail),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (!wlSnap.data().active) {
        await updateDoc(wlRef, {
          active: true,
          addedBy: params.actorUid,
          addedByEmail: normalizeEmail(params.actorEmail),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await writeAuditLog({
      action: `Changed role to ${params.newRole}`,
      category: 'role',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: normalized,
      details: `Updated ${normalized} from ${params.targetUser.role} to ${params.newRole}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${userPath} / ${adminPath}`);
  }
}

export async function assignRoleByEmail(params: {
  email: string;
  displayName?: string;
  newRole: UserRole;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const normalized = normalizeEmail(params.email);
  const key = emailToKey(normalized);
  if (!key) throw new Error('Invalid email address');

  const userRef = doc(db, 'users', key);
  const snap = await getDoc(userRef);
  let targetUser: UserRecord;
  if (snap.exists()) {
    targetUser = parseUserDoc(snap.id, snap.data() as Record<string, unknown>);
  } else {
    const chosenName =
      params.displayName?.trim().slice(0, 120) || normalized.split('@')[0];
    await setDoc(userRef, {
      uid: key,
      email: normalized,
      displayName: chosenName,
      role: 'viewer',
      whitelisted: true,
      bans: { ...DEFAULT_BANS },
      banReason: '',
      banExpiresAt: 0,
      online: false,
      currentSection: 'browser',
      lastActivity: `Assigned ${params.newRole} role`,
      lastActiveAt: serverTimestamp(),
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    targetUser = {
      uid: key,
      email: normalized,
      displayName: chosenName,
      role: 'viewer',
      whitelisted: true,
      bans: { ...DEFAULT_BANS },
      banReason: '',
      banExpiresAt: 0,
      online: false,
      currentSection: 'browser',
      lastActivity: '',
      lastActiveAt: Date.now(),
      joinedAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  await updateUserRole({
    targetUser,
    newRole: params.newRole,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
  });
}

// --- Top Announcement Bar ---

export async function saveAnnouncement(params: {
  enabled: boolean;
  message: string;
  style: AnnouncementStyle;
  linkText: string;
  linkUrl: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<void> {
  const path = 'announcements/current';
  try {
    await setDoc(doc(db, 'announcements', 'current'), {
      enabled: params.enabled,
      message: params.message.trim().slice(0, 400),
      style: params.style,
      linkText: params.linkText.trim().slice(0, 80),
      linkUrl: params.linkUrl.trim().slice(0, 400),
      updatedBy: params.actorName.slice(0, 120),
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      action: params.enabled
        ? `Pushed ${params.style} announcement`
        : 'Turned off announcement banner',
      category: 'announcement',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      details: params.enabled
        ? `[${params.style.toUpperCase()}] ${params.message.trim().slice(0, 200)}`
        : 'Announcement bar disabled',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- Center Update Log ---

export async function createUpdateEntry(params: {
  title: string;
  version: string;
  dateLabel: string;
  description: string;
  category: UpdateCategory;
  pinned: boolean;
  published: boolean;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<void> {
  const path = 'updates';
  try {
    await addDoc(collection(db, 'updates'), {
      title: params.title.trim().slice(0, 140),
      version: params.version.trim().slice(0, 40),
      dateLabel: params.dateLabel.trim().slice(0, 40),
      description: params.description.trim().slice(0, 2000),
      category: params.category,
      pinned: params.pinned,
      published: params.published,
      authorUid: params.actorUid,
      authorName: params.actorName.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      action: 'Published update log entry',
      category: 'update',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      details: `${params.version.trim()} · ${params.title.trim()}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function editUpdateEntry(params: {
  id: string;
  title: string;
  version: string;
  dateLabel: string;
  description: string;
  category: UpdateCategory;
  pinned: boolean;
  published: boolean;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<void> {
  const path = `updates/${params.id}`;
  try {
    await updateDoc(doc(db, 'updates', params.id), {
      title: params.title.trim().slice(0, 140),
      version: params.version.trim().slice(0, 40),
      dateLabel: params.dateLabel.trim().slice(0, 40),
      description: params.description.trim().slice(0, 2000),
      category: params.category,
      pinned: params.pinned,
      published: params.published,
      authorName: params.actorName.slice(0, 120),
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      action: 'Edited update log entry',
      category: 'update',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      details: `${params.version.trim()} · ${params.title.trim()}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeUpdateEntry(params: {
  id: string;
  title: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const path = `updates/${params.id}`;
  try {
    await deleteDoc(doc(db, 'updates', params.id));
    await writeAuditLog({
      action: 'Deleted update log entry',
      category: 'update',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      details: `Deleted update: ${params.title}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Site Config: Feature Switches, Domain Filters, Spotlight ---

export async function saveSiteSettings(params: {
  config: Omit<SiteSettingsConfig, 'updatedBy' | 'updatedAt'>;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<void> {
  const path = 'siteConfig/settings';
  try {
    await setDoc(doc(db, 'siteConfig', 'settings'), {
      requireWhitelist: Boolean(params.config.requireWhitelist),
      maintenanceMode: Boolean(params.config.maintenanceMode),
      maintenanceMessage: params.config.maintenanceMessage.trim().slice(0, 400),
      allowBrowser: Boolean(params.config.allowBrowser),
      allowGames: Boolean(params.config.allowGames),
      allowApps: Boolean(params.config.allowApps),
      allowHistory: Boolean(params.config.allowHistory),
      allowSettings: Boolean(params.config.allowSettings),
      allowAppeals: Boolean(params.config.allowAppeals),
      updatedBy: params.actorName.slice(0, 120),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      action: 'Updated global feature switches',
      category: 'config',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      details: `Whitelist=${params.config.requireWhitelist ? 'ON' : 'OFF'}, Maintenance=${params.config.maintenanceMode ? 'ON' : 'OFF'}, Browser=${params.config.allowBrowser ? 'ON' : 'OFF'}, Games=${params.config.allowGames ? 'ON' : 'OFF'}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveDomainFilters(params: {
  blockedDomains: string[];
  blockedKeywords: string[];
  blockMessage: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<void> {
  const path = 'siteConfig/filters';
  const cleanDomains = Array.from(
    new Set(
      params.blockedDomains
        .map((d) =>
          d
            .trim()
            .toLowerCase()
            .replace(/^https?:\/\//, '')
            .replace(/^www\./, '')
            .replace(/\/.*$/, '')
            .slice(0, 120)
        )
        .filter(Boolean)
    )
  ).slice(0, 100);
  const cleanKeywords = Array.from(
    new Set(
      params.blockedKeywords
        .map((k) => k.trim().toLowerCase().slice(0, 120))
        .filter(Boolean)
    )
  ).slice(0, 100);

  try {
    await setDoc(doc(db, 'siteConfig', 'filters'), {
      blockedDomains: cleanDomains,
      blockedKeywords: cleanKeywords,
      blockMessage: params.blockMessage.trim().slice(0, 300),
      updatedBy: params.actorName.slice(0, 120),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      action: 'Updated domain & search filter',
      category: 'config',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      details: `${cleanDomains.length} blocked domain(s), ${cleanKeywords.length} blocked keyword(s)`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveSpotlightConfig(params: {
  items: SpotlightItem[];
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<void> {
  const path = 'siteConfig/spotlight';
  const cleanItems = params.items
    .slice(0, 12)
    .map((item, idx) => ({
      id: item.id || `spot-${idx + 1}`,
      title: item.title.trim().slice(0, 80),
      url: item.url.trim().slice(0, 300),
      category: item.category.trim().slice(0, 40) || 'Featured',
      description: item.description.trim().slice(0, 160),
    }))
    .filter((i) => i.title && i.url);

  try {
    await setDoc(doc(db, 'siteConfig', 'spotlight'), {
      items: cleanItems,
      updatedBy: params.actorName.slice(0, 120),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      action: 'Updated Spotlight featured links',
      category: 'config',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      details: `Saved ${cleanItems.length} featured spotlight link(s)`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- Appeals & Access Requests ---

export async function submitAppeal(params: {
  uid: string;
  email: string;
  displayName: string;
  kind: AppealKind;
  message: string;
}): Promise<void> {
  const path = 'appeals';
  try {
    await addDoc(collection(db, 'appeals'), {
      uid: params.uid,
      email: normalizeEmail(params.email),
      displayName: params.displayName.trim().slice(0, 120),
      kind: params.kind,
      message: params.message.trim().slice(0, 800),
      status: 'open',
      resolutionNote: '',
      resolvedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function resolveAppeal(params: {
  appeal: AppealRecord;
  status: Exclude<AppealStatus, 'open'>;
  resolutionNote: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<void> {
  const path = `appeals/${params.appeal.id}`;
  try {
    await updateDoc(doc(db, 'appeals', params.appeal.id), {
      status: params.status,
      resolutionNote: params.resolutionNote.trim().slice(0, 400),
      resolvedBy: params.actorName.slice(0, 120),
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      action: `${params.status === 'approved' ? 'Approved' : 'Dismissed'} ${
        params.appeal.kind === 'whitelist_request'
          ? 'access request'
          : 'ban appeal'
      }`,
      category: 'appeal',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: params.appeal.email,
      details:
        params.resolutionNote.trim() ||
        `Marked request from ${params.appeal.email} as ${params.status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAppealRecord(params: {
  appeal: AppealRecord;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const path = `appeals/${params.appeal.id}`;
  try {
    await deleteDoc(doc(db, 'appeals', params.appeal.id));
    await writeAuditLog({
      action: 'Deleted appeal record',
      category: 'appeal',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: params.appeal.email,
      details: `Deleted ${params.appeal.kind} record from ${params.appeal.email}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Terms of Copying Strikes ---

export const COPY_STRIKE_PLEDGE_PHRASE = 'I DELETED THE SCRIPT';

export const DEFAULT_COPY_STRIKE_TASKS: CopyStrikeTask[] = [
  {
    id: 'delete_script',
    label:
      'Delete the copied about:blank script, HTML file, or bookmarklet everywhere you saved or posted it.',
    required: true,
  },
  {
    id: 'unsend_shared',
    label:
      'Unsend or remove any messages, Docs, or links where you shared the script without permission.',
    required: true,
  },
  {
    id: 'notify_recipients',
    label:
      'Tell everyone you shared the script with to delete their copy right away.',
    required: true,
  },
  {
    id: 'accept_terms',
    label:
      'Agree to the adamx Terms of Copying: never share about:blank scripts, cloak links, or private URLs without Owner permission.',
    required: true,
  },
];

export const COPY_STRIKE_PRESETS: Array<{
  id: CopyStrikeViolationType;
  label: string;
  defaultReason: string;
  defaultLeakLocation: string;
}> = [
  {
    id: 'about_blank_script',
    label: 'Shared about:blank script without permission',
    defaultReason:
      'Distributed the adamx about:blank cloak script or embed link to others without permission from the Owner.',
    defaultLeakLocation: 'Chat / Google Doc / Bookmarklet',
  },
  {
    id: 'cloak_bookmarklet',
    label: 'Copied or leaked bookmarklet / embed code',
    defaultReason:
      'Copied or redistributed the adamx launcher bookmarklet or HTML wrapper script without authorization.',
    defaultLeakLocation: 'Bookmarklet / HTML file',
  },
  {
    id: 'private_link_share',
    label: 'Shared private adamx link without permission',
    defaultReason:
      'Shared private adamx access links or deployment URLs with unauthorized people.',
    defaultLeakLocation: 'Messages / Group chat',
  },
  {
    id: 'custom_copy_violation',
    label: 'Custom Terms of Copying violation',
    defaultReason:
      'Violated the adamx Terms of Copying policy by copying or redistributing protected scripts or links without permission.',
    defaultLeakLocation: '',
  },
];

export function isCopyStrikeOpen(strike: CopyStrikeRecord | null | undefined): boolean {
  if (!strike) return false;
  return (
    strike.status === 'active' ||
    strike.status === 'pending_review' ||
    strike.status === 'revision_requested'
  );
}

export function parseCopyStrikeDoc(
  id: string,
  raw: Record<string, unknown>
): CopyStrikeRecord {
  const email = normalizeEmail(String(raw.email || ''));
  const emailKey = String(raw.emailKey || id || emailToKey(email));
  const rawTasks = Array.isArray(raw.requiredTasks) ? raw.requiredTasks : [];
  const requiredTasks: CopyStrikeTask[] = [];
  for (let i = 0; i < rawTasks.length && requiredTasks.length < 8; i++) {
    const item = rawTasks[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const taskId = String(obj.id || `task_${i + 1}`).trim().slice(0, 32);
    const label = String(obj.label || '').trim().slice(0, 200);
    if (!taskId || !label) continue;
    requiredTasks.push({ id: taskId, label, required: obj.required !== false });
  }

  const rawCompleted = Array.isArray(raw.completedTaskIds) ? raw.completedTaskIds : [];
  const completedTaskIds = rawCompleted
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .slice(0, 8);

  const vt = String(raw.violationType || '');
  const violationType: CopyStrikeViolationType =
    vt === 'cloak_bookmarklet' ||
    vt === 'private_link_share' ||
    vt === 'custom_copy_violation'
      ? vt
      : 'about_blank_script';

  const st = String(raw.status || '');
  const status: CopyStrikeStatus =
    st === 'pending_review' || st === 'revision_requested' || st === 'resolved'
      ? st
      : 'active';

  const enforcementMode: CopyStrikeEnforcementMode =
    raw.enforcementMode === 'warning' ? 'warning' : 'lockout';

  return {
    id: emailKey,
    emailKey,
    email,
    displayName: String(raw.displayName || '').trim() || email.split('@')[0] || emailKey,
    strikeCount: Math.max(1, Math.floor(Number(raw.strikeCount || 1) || 1)),
    violationType,
    reason: String(raw.reason || ''),
    leakLocation: String(raw.leakLocation || ''),
    adminNotes: String(raw.adminNotes || ''),
    enforcementMode,
    status,
    requiredTasks:
      requiredTasks.length > 0
        ? requiredTasks
        : DEFAULT_COPY_STRIKE_TASKS.map((t) => ({ ...t })),
    completedTaskIds,
    deletionProof: String(raw.deletionProof || ''),
    sharedWithNote: String(raw.sharedWithNote || ''),
    pledgeText: String(raw.pledgeText || ''),
    agreedToTerms: Boolean(raw.agreedToTerms),
    submittedAt: Number(raw.submittedAt || 0) || 0,
    adminFeedback: String(raw.adminFeedback || ''),
    issuedByEmail: normalizeEmail(String(raw.issuedByEmail || '')),
    resolvedByEmail: normalizeEmail(String(raw.resolvedByEmail || '')),
    resolvedAt: Number(raw.resolvedAt || 0) || 0,
    createdAt: toMillis(raw.createdAt),
    updatedAt: toMillis(raw.updatedAt),
  };
}

export async function issueCopyStrike(params: {
  email: string;
  displayName?: string;
  violationType: CopyStrikeViolationType;
  reason: string;
  leakLocation: string;
  adminNotes: string;
  enforcementMode: CopyStrikeEnforcementMode;
  requiredTasks: CopyStrikeTask[];
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const email = normalizeEmail(params.email);
  const key = emailToKey(email);
  if (!email || !email.includes('@') || !key) {
    throw new Error('Please enter a valid email address.');
  }
  if (isOwnerEmail(email)) {
    throw new Error('Cannot issue a copying strike to an Owner account.');
  }
  if (isStandaloneAdminEmail(email) && !isOwnerEmail(params.actorEmail)) {
    throw new Error('Only Owners can issue a copying strike to an Admin account.');
  }
  const reason = params.reason.trim().slice(0, 500);
  if (reason.length < 3) {
    throw new Error('Please enter a clear violation reason.');
  }
  const cleanTasks: CopyStrikeTask[] = params.requiredTasks
    .map((t, idx) => ({
      id:
        String(t.id || `task_${idx + 1}`)
          .trim()
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 32) || `task_${idx + 1}`,
      label: String(t.label || '').trim().slice(0, 200),
      required: t.required !== false,
    }))
    .filter((t) => t.label.length > 0)
    .slice(0, 8);

  const tasksToSave =
    cleanTasks.length > 0
      ? cleanTasks
      : DEFAULT_COPY_STRIKE_TASKS.map((t) => ({ ...t }));

  const path = `copyStrikes/${key}`;
  try {
    const ref = doc(db, 'copyStrikes', key);
    const existing = await getDoc(ref);
    const prevData = existing.exists()
      ? (existing.data() as Record<string, unknown>)
      : null;
    const prevCount = prevData
      ? Math.max(0, Math.floor(Number(prevData.strikeCount || 0)))
      : 0;
    const strikeCount = Math.min(100, prevCount + 1);
    const displayName =
      String(params.displayName || prevData?.displayName || '').trim().slice(0, 120) ||
      email.split('@')[0];

    const fields = {
      displayName,
      strikeCount,
      violationType: params.violationType,
      reason,
      leakLocation: params.leakLocation.trim().slice(0, 200),
      adminNotes: params.adminNotes.trim().slice(0, 600),
      enforcementMode: params.enforcementMode,
      status: 'active' as CopyStrikeStatus,
      requiredTasks: tasksToSave,
      completedTaskIds: [] as string[],
      deletionProof: '',
      sharedWithNote: '',
      pledgeText: '',
      agreedToTerms: false,
      submittedAt: 0,
      adminFeedback: '',
      issuedByEmail: normalizeEmail(params.actorEmail),
      resolvedByEmail: '',
      resolvedAt: 0,
      updatedAt: serverTimestamp(),
    };

    if (existing.exists()) {
      await updateDoc(ref, fields);
    } else {
      await setDoc(ref, {
        emailKey: key,
        email,
        ...fields,
        createdAt: serverTimestamp(),
      });
    }

    await writeAuditLog({
      action: `Issued Terms of Copying strike #${strikeCount}`,
      category: 'strike',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: email,
      details: `${params.enforcementMode === 'lockout' ? 'Lockout' : 'Warning'} · ${reason}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function reviewCopyStrike(params: {
  strike: CopyStrikeRecord;
  decision: 'approve' | 'request_revision' | 'escalate_ban';
  adminFeedback: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const email = normalizeEmail(params.strike.email);
  const key = params.strike.emailKey || emailToKey(email);
  const path = `copyStrikes/${key}`;
  const feedback = params.adminFeedback.trim().slice(0, 500);

  try {
    const ref = doc(db, 'copyStrikes', key);
    if (params.decision === 'approve') {
      await updateDoc(ref, {
        status: 'resolved',
        adminFeedback: feedback || 'Takedown verified and strike lifted.',
        resolvedByEmail: normalizeEmail(params.actorEmail),
        resolvedAt: Date.now(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        action: 'Approved & lifted copying strike',
        category: 'strike',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        targetEmail: email,
        details: feedback || 'Verified script deletion and restored access',
      });
    } else if (params.decision === 'request_revision') {
      const msg =
        feedback ||
        'Please finish every required takedown step and explain clearly where you deleted the script.';
      await updateDoc(ref, {
        status: 'revision_requested',
        adminFeedback: msg,
        resolvedByEmail: '',
        resolvedAt: 0,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        action: 'Requested more proof for copying strike',
        category: 'strike',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        targetEmail: email,
        details: msg,
      });
    } else {
      const banReason = (
        feedback ||
        `Escalated from Terms of Copying strike: ${params.strike.reason}`
      ).slice(0, 400);
      await banUserByEmail({
        email,
        displayName: params.strike.displayName,
        bans: { ...DEFAULT_BANS, full: true },
        banReason,
        banExpiresAt: 0,
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
      });
      await updateDoc(ref, {
        status: 'active',
        enforcementMode: 'lockout',
        adminFeedback: `Escalated to full ban. ${feedback}`.trim().slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        action: 'Escalated copying strike to full ban',
        category: 'strike',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        targetEmail: email,
        details: banReason,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCopyStrike(params: {
  strike: CopyStrikeRecord;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const email = normalizeEmail(params.strike.email);
  const key = params.strike.emailKey || emailToKey(email);
  const path = `copyStrikes/${key}`;
  try {
    await deleteDoc(doc(db, 'copyStrikes', key));
    await writeAuditLog({
      action: 'Deleted copying strike record',
      category: 'strike',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetEmail: email,
      details: `Removed strike record for ${email}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function submitCopyStrikeProof(params: {
  email: string;
  completedTaskIds: string[];
  deletionProof: string;
  sharedWithNote: string;
  pledgeText: string;
  agreedToTerms: boolean;
}): Promise<CopyStrikeRecord> {
  const resp = await fetch('/api/strikes/submit-proof', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(params),
    cache: 'no-store',
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    copyStrike?: Record<string, unknown>;
  };
  if (!resp.ok || data.ok === false || !data.copyStrike) {
    throw new Error(data.error || 'Could not submit takedown proof.');
  }
  return parseCopyStrikeDoc(
    String(data.copyStrike.id || data.copyStrike.emailKey || emailToKey(params.email)),
    data.copyStrike
  );
}

const BUILTIN_RESTRICTED_TERMS = ['porn'];
const BUILTIN_RESTRICTED_MESSAGE =
  'This link or search is restricted by adamx content safety rules.';

function safeDecodeForFilter(input: string): string {
  let current = input;
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

/**
 * Always-on built-in safety check (applies to every user, including URL-encoded links).
 */
export function checkBuiltInSafetyFilter(
  rawInput: string,
  resolvedUrl: string
): string | null {
  const candidates = [
    rawInput,
    safeDecodeForFilter(rawInput),
    resolvedUrl,
    safeDecodeForFilter(resolvedUrl),
  ];
  for (const text of candidates) {
    const lower = text.trim().toLowerCase();
    if (!lower) continue;
    for (const term of BUILTIN_RESTRICTED_TERMS) {
      if (lower.includes(term)) {
        return BUILTIN_RESTRICTED_MESSAGE;
      }
    }
  }
  return null;
}

/**
 * Checks whether a target URL or search query violates built-in or global admin Domain/Keyword filters.
 */
export function checkContentFilter(
  rawInput: string,
  resolvedUrl: string,
  filters: DomainFilterConfig
): string | null {
  const builtIn = checkBuiltInSafetyFilter(rawInput, resolvedUrl);
  if (builtIn) return builtIn;

  const lowerInput = safeDecodeForFilter(rawInput).trim().toLowerCase();
  const lowerUrl = safeDecodeForFilter(resolvedUrl).trim().toLowerCase();

  for (const kw of filters.blockedKeywords) {
    const clean = kw.trim().toLowerCase();
    if (!clean) continue;
    if (lowerInput.includes(clean) || lowerUrl.includes(clean)) {
      return filters.blockMessage || DEFAULT_DOMAIN_FILTERS.blockMessage;
    }
  }

  let hostname = '';
  try {
    if (resolvedUrl.startsWith('http://') || resolvedUrl.startsWith('https://')) {
      hostname = new URL(resolvedUrl).hostname.toLowerCase().replace(/^www\./, '');
    }
  } catch {
    hostname = '';
  }

  for (const domain of filters.blockedDomains) {
    const clean = domain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/.*$/, '');
    if (!clean) continue;
    if (
      (hostname && (hostname === clean || hostname.endsWith(`.${clean}`))) ||
      lowerInput.includes(clean)
    ) {
      return filters.blockMessage || DEFAULT_DOMAIN_FILTERS.blockMessage;
    }
  }

  return null;
}
