import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Filter,
  Globe,
  Inbox,
  KeyRound,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  OwnerStaffGrantSummary,
  PendingStaffVerifyRequest,
} from '../lib/staffVerifyService';
import { isRainbowOwnerEmail } from '../lib/ownerBadge';
import { RainbowOwnerBadge } from './RainbowOwnerBadge';
import type {
  AppealRecord,
  AuditCategory,
  AuditLogEntry,
  DomainFilterConfig,
  SiteSettingsConfig,
  SpotlightConfig,
  SpotlightItem,
  UserRecord,
  UserRole,
} from '../types';
import {
  formatRelativeTime,
  isOwnerEmail,
  isStandaloneAdminEmail,
  normalizeEmail,
} from '../lib/adamxService';

// ============================================================================
// 1. Roles & Permission Levels
// ============================================================================

interface RolesSectionProps {
  users: UserRecord[];
  isAdmin: boolean;
  isOwner?: boolean;
  currentUid: string;
  canDelegateVerify?: boolean;
  pendingVerifyRequests?: PendingStaffVerifyRequest[];
  delegatedGrants?: OwnerStaffGrantSummary[];
  onChangeRole: (user: UserRecord, newRole: UserRole) => Promise<void>;
  onAssignRoleByEmail: (
    email: string,
    displayName: string,
    newRole: UserRole
  ) => Promise<void>;
  onGrantStaffVerify?: (
    email: string,
    role?: 'admin' | 'moderator'
  ) => Promise<string | null>;
  onApproveVerifyRequest?: (requestId: string, approve: boolean) => Promise<void>;
  onRevokeStaffVerify?: (email: string) => Promise<void>;
  onError: (msg: string) => void;
}

const ROLE_DESCRIPTIONS: Record<
  UserRole,
  { label: string; summary: string; permissions: string; accent: string }
> = {
  viewer: {
    label: 'Viewer',
    summary: 'Standard whitelisted member of adamx.',
    permissions: 'Browser, Games, Apps, Public Chat, History, Settings, Update Log',
    accent: 'text-zinc-600 dark:text-zinc-400',
  },
  moderator: {
    label: 'Moderator',
    summary: 'Community moderator with live safety tools.',
    permissions:
      'All Viewer access · Ban non-admins · Live Chat Moderation · Live Announcement · Post/Edit Updates · Review Appeals · Audit Log',
    accent: 'text-amber-600 dark:text-amber-400',
  },
  admin: {
    label: 'Admin',
    summary: 'Full workspace control over adamx.',
    permissions:
      'All Moderator access · Email Whitelist · Assign Roles · Feature Switches · Domain Filter · Spotlight · Delete Records',
    accent: 'text-emerald-600 dark:text-emerald-400',
  },
};

export function RolesSection({
  users,
  isAdmin,
  isOwner = false,
  currentUid,
  canDelegateVerify = false,
  pendingVerifyRequests = [],
  delegatedGrants = [],
  onChangeRole,
  onAssignRoleByEmail,
  onGrantStaffVerify,
  onApproveVerifyRequest,
  onRevokeStaffVerify,
  onError,
}: RolesSectionProps) {
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [verifyBusyEmail, setVerifyBusyEmail] = useState<string | null>(null);
  const [reqBusyId, setReqBusyId] = useState<string | null>(null);
  const [issuedCodeBanner, setIssuedCodeBanner] = useState<{
    email: string;
    role: 'admin' | 'moderator';
    code: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Direct assign by email state
  const [directEmail, setDirectEmail] = useState('');
  const [directName, setDirectName] = useState('');
  const [directRole, setDirectRole] = useState<UserRole>('admin');
  const [alsoVerifyNow, setAlsoVerifyNow] = useState(true);
  const [assigning, setAssigning] = useState(false);

  const grantByEmail = useMemo(() => {
    const map = new Map<string, OwnerStaffGrantSummary>();
    for (const g of delegatedGrants) {
      map.set(normalizeEmail(g.email), g);
    }
    return map;
  }, [delegatedGrants]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users
      .filter((u) => (roleFilter === 'all' ? true : u.role === roleFilter))
      .filter((u) => {
        if (!q) return true;
        return (
          u.email.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const order: Record<UserRole, number> = { admin: 0, moderator: 1, viewer: 2 };
        if (order[a.role] !== order[b.role]) return order[a.role] - order[b.role];
        return a.email.localeCompare(b.email);
      });
  }, [users, query, roleFilter]);

  const handleSelectRole = async (user: UserRecord, nextRole: UserRole) => {
    if (user.role === nextRole) return;
    setBusyUid(user.uid);
    try {
      await onChangeRole(user, nextRole);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update role');
    } finally {
      setBusyUid(null);
    }
  };

  const handleDirectAssign = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeEmail(directEmail);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      onError('Enter a valid email address.');
      return;
    }
    if (isOwnerEmail(cleaned)) {
      onError('Owner accounts cannot be modified.');
      return;
    }
    if (!isOwner && (directRole === 'admin' || isStandaloneAdminEmail(cleaned))) {
      onError('Only Owners can assign or modify Admin roles.');
      return;
    }
    setAssigning(true);
    try {
      await onAssignRoleByEmail(cleaned, directName.trim(), directRole);
      if (
        canDelegateVerify &&
        alsoVerifyNow &&
        onGrantStaffVerify &&
        (directRole === 'admin' || directRole === 'moderator')
      ) {
        const code = await onGrantStaffVerify(cleaned, directRole);
        if (code) {
          setIssuedCodeBanner({ email: cleaned, role: directRole, code });
          setCopiedCode(false);
        }
      }
      setDirectEmail('');
      setDirectName('');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to assign role');
    } finally {
      setAssigning(false);
    }
  };

  const handleVerifyForUser = async (
    email: string,
    role: 'admin' | 'moderator'
  ) => {
    if (!onGrantStaffVerify) return;
    const cleaned = normalizeEmail(email);
    setVerifyBusyEmail(cleaned);
    try {
      const code = await onGrantStaffVerify(cleaned, role);
      if (code) {
        setIssuedCodeBanner({ email: cleaned, role, code });
        setCopiedCode(false);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to verify for user');
    } finally {
      setVerifyBusyEmail(null);
    }
  };

  const handleRevokeForUser = async (email: string) => {
    if (!onRevokeStaffVerify) return;
    const cleaned = normalizeEmail(email);
    setVerifyBusyEmail(cleaned);
    try {
      await onRevokeStaffVerify(cleaned);
      if (issuedCodeBanner?.email === cleaned) {
        setIssuedCodeBanner(null);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to revoke verification');
    } finally {
      setVerifyBusyEmail(null);
    }
  };

  const handleHandleRequest = async (requestId: string, approve: boolean) => {
    if (!onApproveVerifyRequest) return;
    setReqBusyId(requestId);
    try {
      await onApproveVerifyRequest(requestId, approve);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to handle verification request');
    } finally {
      setReqBusyId(null);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      onError('Could not copy automatically — select and copy the code manually.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Permission Levels Reference */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(['admin', 'moderator', 'viewer'] as UserRole[]).map((role) => {
          const info = ROLE_DESCRIPTIONS[role];
          const count = users.filter((u) => u.role === role).length;
          return (
            <div
              key={role}
              className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className={`font-display text-sm font-bold ${info.accent}`}>
                  {info.label}
                </span>
                <span className="font-mono text-xs tabular-nums text-zinc-500">
                  {count} {count === 1 ? 'user' : 'users'}
                </span>
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                {info.summary}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-500 leading-relaxed pt-1 border-t border-zinc-200/70 dark:border-zinc-800/70">
                {info.permissions}
              </p>
            </div>
          );
        })}
      </div>

      {/* Live Pending Verification Requests (Owner-Verified Admins only) */}
      {canDelegateVerify && pendingVerifyRequests.length > 0 && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/35 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <UserCheck className="h-4 w-4" />
                Live Staff Verification Requests ({pendingVerifyRequests.length})
              </h3>
              <p className="text-xs text-emerald-700/90 dark:text-emerald-300/80 mt-0.5">
                Click <span className="font-semibold">Verify for them</span> to permanently unlock their live Admin/Mod tools without Google Sign-In until you click <span className="font-semibold">Unverify</span>.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {pendingVerifyRequests.map((reqItem) => (
              <div
                key={reqItem.id}
                className="rounded-xl bg-white dark:bg-[#11141B] border border-emerald-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {reqItem.displayName}
                    </span>
                    <span className="text-xs font-mono text-zinc-500">
                      {reqItem.email}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      {reqItem.role}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5">
                    Pairing Code:{' '}
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tracking-wider">
                      {reqItem.pairingCode}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={reqBusyId === reqItem.id}
                    onClick={() => void handleHandleRequest(reqItem.id, true)}
                    className="h-8 px-3.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{reqBusyId === reqItem.id ? 'Verifying...' : 'Verify for them'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={reqBusyId === reqItem.id}
                    onClick={() => void handleHandleRequest(reqItem.id, false)}
                    className="h-8 px-3 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400 text-zinc-600 dark:text-zinc-300 transition-colors"
                  >
                    Deny
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Newly Generated Staff Verification Code Banner */}
      {issuedCodeBanner && (
        <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-emerald-500/40 p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <KeyRound className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Permanently verified for {issuedCodeBanner.email} ({issuedCodeBanner.role})
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Their {issuedCodeBanner.role} panel unlocks automatically on their device and stays verified permanently until you click <span className="font-semibold">Unverify</span>. Optional backup code if needed:
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIssuedCodeBanner(null)}
              className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              aria-label="Close code banner"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pl-10">
            <code className="px-3 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 font-mono text-sm font-bold tracking-wider text-emerald-700 dark:text-emerald-300 select-all">
              {issuedCodeBanner.code}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyCode(issuedCodeBanner.code)}
              className="h-8 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors inline-flex items-center gap-1.5"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedCode ? 'Copied!' : 'Copy Code'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Assign Role Directly by Email */}
      {isAdmin ? (
        <form
          onSubmit={handleDirectAssign}
          className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-3"
        >
          <div>
            <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-emerald-500" />
              Assign Role by Email
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Promote any email to Moderator or Admin immediately (auto-whitelists them too).
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="email"
              required
              value={directEmail}
              onChange={(e) => setDirectEmail(e.target.value)}
              placeholder="admin@school.edu"
              className="h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
            <input
              type="text"
              value={directName}
              onChange={(e) => setDirectName(e.target.value)}
              placeholder="Name (optional)"
              className="h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
            <select
              value={directRole}
              onChange={(e) => setDirectRole(e.target.value as UserRole)}
              className="h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="admin">Admin</option>
              <option value="moderator">Moderator</option>
              <option value="viewer">Viewer</option>
            </select>
            <button
              type="submit"
              disabled={assigning}
              className="h-9 px-4 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors"
            >
              {assigning ? 'Assigning...' : 'Assign Role'}
            </button>
          </div>
          {canDelegateVerify && directRole !== 'viewer' && (
            <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer select-none pt-0.5">
              <input
                type="checkbox"
                checked={alsoVerifyNow}
                onChange={(e) => setAlsoVerifyNow(e.target.checked)}
                className="rounded border-zinc-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500"
              />
              <span>
                Also permanently verify for them now (unlocks automatically until you click Unverify)
              </span>
            </label>
          )}
        </form>
      ) : (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          Viewing in Moderator mode — only full Admins can change user roles.
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or email..."
            className="w-full h-9 pl-9 pr-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
          />
        </div>
        <div className="flex items-center gap-1">
          {(['all', 'admin', 'moderator', 'viewer'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                roleFilter === r
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Role Table */}
      <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 overflow-hidden">
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-zinc-500">
              No matching users found.
            </div>
          ) : (
            filtered.map((user) => {
              const isRoot = isOwnerEmail(user.email);
              const isTargetAdmin =
                !isRoot && (user.role === 'admin' || isStandaloneAdminEmail(user.email));
              const locked =
                !isAdmin || isRoot || user.uid === currentUid || (!isOwner && isTargetAdmin);
              const cleanedEmail = normalizeEmail(user.email);
              const activeGrant = grantByEmail.get(cleanedEmail);
              const isStaffUser = user.role === 'admin' || user.role === 'moderator';
              const isVerifyingRow = verifyBusyEmail === cleanedEmail;

              return (
                <div
                  key={user.uid}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {user.displayName || user.email.split('@')[0]}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          isRoot
                            ? 'text-amber-500 dark:text-amber-300'
                            : ROLE_DESCRIPTIONS[user.role].accent
                        }`}
                      >
                        · {isRoot ? 'Owner' : ROLE_DESCRIPTIONS[user.role].label}
                      </span>
                      {(isRoot || isRainbowOwnerEmail(user.email)) && (
                        <RainbowOwnerBadge size="xs" />
                      )}
                      {activeGrant && isStaffUser && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                          <ShieldCheck className="h-3 w-3" />
                          Verified · Permanent
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {user.email}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {canDelegateVerify && isStaffUser && !isRoot && user.uid !== currentUid && (
                      <>
                        {!activeGrant ? (
                          <button
                            type="button"
                            disabled={isVerifyingRow}
                            onClick={() =>
                              void handleVerifyForUser(
                                user.email,
                                user.role === 'admin' ? 'admin' : 'moderator'
                              )
                            }
                            className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 hover:bg-emerald-600 hover:text-white transition-colors disabled:opacity-45 inline-flex items-center gap-1"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>{isVerifyingRow ? '...' : 'Verify for them'}</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isVerifyingRow}
                              onClick={() =>
                                void handleVerifyForUser(
                                  user.email,
                                  user.role === 'admin' ? 'admin' : 'moderator'
                                )
                              }
                              className="px-2 py-1 rounded-md text-xs font-medium bg-zinc-100 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors disabled:opacity-45"
                            >
                              {isVerifyingRow ? '...' : 'Backup Code'}
                            </button>
                            <button
                              type="button"
                              disabled={isVerifyingRow}
                              onClick={() => void handleRevokeForUser(user.email)}
                              className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 hover:bg-rose-600 hover:text-white transition-colors disabled:opacity-45"
                            >
                              {isVerifyingRow ? '...' : 'Unverify'}
                            </button>
                          </>
                        )}
                      </>
                    )}

                    {(['viewer', 'moderator', 'admin'] as UserRole[]).map(
                      (roleOpt) => {
                        const active = user.role === roleOpt;
                        const roleDisabled =
                          locked || busyUid === user.uid || (!isOwner && roleOpt === 'admin');
                        return (
                          <button
                            key={roleOpt}
                            type="button"
                            disabled={roleDisabled}
                            onClick={() => void handleSelectRole(user, roleOpt)}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors disabled:opacity-45 ${
                              active
                                ? 'bg-emerald-600 text-white'
                                : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                            }`}
                          >
                            {busyUid === user.uid && !active ? '...' : roleOpt}
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. Audit / Activity Log
// ============================================================================

interface AuditLogSectionProps {
  logs: AuditLogEntry[];
}

const AUDIT_CATEGORIES: Array<{ id: 'all' | AuditCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'whitelist', label: 'Whitelist' },
  { id: 'ban', label: 'Bans' },
  { id: 'role', label: 'Roles' },
  { id: 'announcement', label: 'Banner' },
  { id: 'update', label: 'Updates' },
  { id: 'config', label: 'Config' },
  { id: 'appeal', label: 'Appeals' },
  { id: 'strike', label: 'Strikes' },
];

export function AuditLogSection({ logs }: AuditLogSectionProps) {
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | AuditCategory>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs
      .filter((l) => (catFilter === 'all' ? true : l.category === catFilter))
      .filter((l) => {
        if (!q) return true;
        return (
          l.action.toLowerCase().includes(q) ||
          l.actorEmail.toLowerCase().includes(q) ||
          l.targetEmail.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [logs, query, catFilter]);

  const handleExportCsv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = [
      ['Timestamp', 'Category', 'Action', 'Actor', 'Target', 'Details'].join(','),
      ...filtered.map((l) =>
        [
          esc(l.createdAt ? new Date(l.createdAt).toISOString() : ''),
          esc(l.category),
          esc(l.action),
          esc(l.actorEmail),
          esc(l.targetEmail),
          esc(l.details),
        ].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `adamx-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search admin actions, emails, or details..."
            className="w-full h-9 pl-9 pr-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {AUDIT_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCatFilter(c.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                catFilter === c.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {c.label}
            </button>
          ))}
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            No audit activity recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
            {filtered.map((log) => (
              <div
                key={log.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-sm">
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {log.action}
                    </span>
                    <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium capitalize">
                      · {log.category}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {log.details}
                  </p>
                  <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-500">
                    By {log.actorEmail}
                    {log.targetEmail ? ` → ${log.targetEmail}` : ''}
                  </div>
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap tabular-nums shrink-0">
                  {formatRelativeTime(log.createdAt)}
                  {log.createdAt > 0 && (
                    <span className="block text-[11px] text-zinc-400 dark:text-zinc-500">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 3. Extra Section #1: Domain & Search Content Filter (Live Auto-Save)
// ============================================================================

interface DomainFilterSectionProps {
  filters: DomainFilterConfig;
  isAdmin: boolean;
  onSaveFilters: (next: {
    blockedDomains: string[];
    blockedKeywords: string[];
    blockMessage: string;
  }) => Promise<void>;
  onError: (msg: string) => void;
}

export function DomainFilterSection({
  filters,
  isAdmin,
  onSaveFilters,
  onError,
}: DomainFilterSectionProps) {
  const [domains, setDomains] = useState<string[]>(filters.blockedDomains);
  const [keywords, setKeywords] = useState<string[]>(filters.blockedKeywords);
  const [blockMessage, setBlockMessage] = useState(filters.blockMessage);
  const [domainInput, setDomainInput] = useState('');
  const [keywordInput, setKeywordInput] = useState('');
  const [saving, setSaving] = useState(false);

  // Keep synced with live Firestore updates
  useEffect(() => {
    setDomains(filters.blockedDomains);
    setKeywords(filters.blockedKeywords);
    setBlockMessage(filters.blockMessage);
  }, [filters]);

  const persistFilters = async (
    nextDomains: string[],
    nextKeywords: string[],
    nextMessage: string
  ) => {
    setSaving(true);
    try {
      await onSaveFilters({
        blockedDomains: nextDomains,
        blockedKeywords: nextKeywords,
        blockMessage: nextMessage,
      });
    } catch (err) {
      // Revert to live Firestore state on error
      setDomains(filters.blockedDomains);
      setKeywords(filters.blockedKeywords);
      setBlockMessage(filters.blockMessage);
      onError(err instanceof Error ? err.message : 'Failed to save filter rules');
    } finally {
      setSaving(false);
    }
  };

  const addDomain = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || saving) return;
    const cleaned = domainInput
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/.*$/, '');
    if (!cleaned || domains.includes(cleaned)) return;
    const nextDomains = [cleaned, ...domains];
    setDomains(nextDomains);
    setDomainInput('');
    await persistFilters(nextDomains, keywords, blockMessage);
  };

  const removeDomain = async (dom: string) => {
    if (!isAdmin || saving) return;
    const nextDomains = domains.filter((x) => x !== dom);
    setDomains(nextDomains);
    await persistFilters(nextDomains, keywords, blockMessage);
  };

  const addKeyword = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || saving) return;
    const cleaned = keywordInput.trim().toLowerCase();
    if (!cleaned || keywords.includes(cleaned)) return;
    const nextKeywords = [cleaned, ...keywords];
    setKeywords(nextKeywords);
    setKeywordInput('');
    await persistFilters(domains, nextKeywords, blockMessage);
  };

  const removeKeyword = async (kw: string) => {
    if (!isAdmin || saving) return;
    const nextKeywords = keywords.filter((x) => x !== kw);
    setKeywords(nextKeywords);
    await persistFilters(domains, nextKeywords, blockMessage);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <Filter className="h-4 w-4 text-emerald-500" />
              Live Browser Content Filter
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Every domain or keyword added or removed saves to Firestore immediately and blocks across all users.
            </p>
          </div>
          {saving && (
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Syncing live...
            </span>
          )}
        </div>

        {!isAdmin && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
            Viewing in Moderator mode — only full Admins can edit global domain filters.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Blocked Domains */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Blocked Domains ({domains.length})
            </label>
            <form onSubmit={(e) => void addDomain(e)} className="flex gap-2">
              <input
                type="text"
                disabled={!isAdmin || saving}
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="e.g. reddit.com, tiktok.com"
                className="flex-1 h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={!isAdmin || saving || !domainInput.trim()}
                className="px-3 h-9 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 inline-flex items-center gap-1"
              >
                <Plus className="h-4 w-4" />
                Add
              </button>
            </form>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 divide-y divide-zinc-200 dark:divide-zinc-800/80 max-h-56 overflow-y-auto">
              {domains.length === 0 ? (
                <p className="p-3 text-xs text-zinc-500">No domains blocked.</p>
              ) : (
                domains.map((dom) => (
                  <div
                    key={dom}
                    className="px-3 py-2 flex items-center justify-between text-xs font-mono"
                  >
                    <span className="truncate text-zinc-800 dark:text-zinc-200">
                      {dom}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void removeDomain(dom)}
                        className="text-zinc-400 hover:text-rose-500 disabled:opacity-40"
                        aria-label={`Remove ${dom}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Blocked Search Keywords */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Blocked Search Keywords ({keywords.length})
            </label>
            <form onSubmit={(e) => void addKeyword(e)} className="flex gap-2">
              <input
                type="text"
                disabled={!isAdmin || saving}
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="e.g. restricted phrase"
                className="flex-1 h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={!isAdmin || saving || !keywordInput.trim()}
                className="px-3 h-9 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 inline-flex items-center gap-1"
              >
                <Plus className="h-4 w-4" />
                Add
              </button>
            </form>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 divide-y divide-zinc-200 dark:divide-zinc-800/80 max-h-56 overflow-y-auto">
              {keywords.length === 0 ? (
                <p className="p-3 text-xs text-zinc-500">No keywords blocked.</p>
              ) : (
                keywords.map((kw) => (
                  <div
                    key={kw}
                    className="px-3 py-2 flex items-center justify-between text-xs"
                  >
                    <span className="truncate text-zinc-800 dark:text-zinc-200">
                      {kw}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void removeKeyword(kw)}
                        className="text-zinc-400 hover:text-rose-500 disabled:opacity-40"
                        aria-label={`Remove ${kw}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Custom Block Notice */}
        <div className="space-y-1.5 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            Notice shown when a user hits a blocked site or keyword
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              disabled={!isAdmin}
              maxLength={300}
              value={blockMessage}
              onChange={(e) => setBlockMessage(e.target.value)}
              className="flex-1 h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
            {isAdmin && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void persistFilters(domains, keywords, blockMessage)}
                className="px-4 h-9 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white whitespace-nowrap"
              >
                {saving ? 'Saving...' : 'Save Notice'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 4. Extra Section #2: Global Feature Switches & Maintenance Mode (Instant Save)
// ============================================================================

interface FeatureSwitchesSectionProps {
  siteSettings: SiteSettingsConfig;
  isAdmin: boolean;
  onSaveSettings: (
    next: Omit<SiteSettingsConfig, 'updatedBy' | 'updatedAt'>
  ) => Promise<void>;
  onError: (msg: string) => void;
}

export function FeatureSwitchesSection({
  siteSettings,
  isAdmin,
  onSaveSettings,
  onError,
}: FeatureSwitchesSectionProps) {
  const [draft, setDraft] = useState({
    requireWhitelist: siteSettings.requireWhitelist,
    maintenanceMode: siteSettings.maintenanceMode,
    maintenanceMessage: siteSettings.maintenanceMessage,
    allowBrowser: siteSettings.allowBrowser,
    allowGames: siteSettings.allowGames,
    allowApps: siteSettings.allowApps,
    allowHistory: siteSettings.allowHistory,
    allowSettings: siteSettings.allowSettings,
    allowAppeals: siteSettings.allowAppeals,
  });
  const [saving, setSaving] = useState(false);

  // Sync live changes from Firestore
  useEffect(() => {
    setDraft({
      requireWhitelist: siteSettings.requireWhitelist,
      maintenanceMode: siteSettings.maintenanceMode,
      maintenanceMessage: siteSettings.maintenanceMessage,
      allowBrowser: siteSettings.allowBrowser,
      allowGames: siteSettings.allowGames,
      allowApps: siteSettings.allowApps,
      allowHistory: siteSettings.allowHistory,
      allowSettings: siteSettings.allowSettings,
      allowAppeals: siteSettings.allowAppeals,
    });
  }, [siteSettings]);

  const persistDraft = async (next: typeof draft) => {
    setSaving(true);
    try {
      await onSaveSettings(next);
    } catch (err) {
      setDraft({
        requireWhitelist: siteSettings.requireWhitelist,
        maintenanceMode: siteSettings.maintenanceMode,
        maintenanceMessage: siteSettings.maintenanceMessage,
        allowBrowser: siteSettings.allowBrowser,
        allowGames: siteSettings.allowGames,
        allowApps: siteSettings.allowApps,
        allowHistory: siteSettings.allowHistory,
        allowSettings: siteSettings.allowSettings,
        allowAppeals: siteSettings.allowAppeals,
      });
      onError(err instanceof Error ? err.message : 'Failed to update setting');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (key: Exclude<keyof typeof draft, 'maintenanceMessage'>) => {
    if (!isAdmin || saving) return;
    const next = { ...draft, [key]: !draft[key] };
    setDraft(next);
    await persistDraft(next);
  };

  const switches: Array<{
    key: Exclude<keyof typeof draft, 'maintenanceMessage'>;
    label: string;
    description: string;
    danger?: boolean;
  }> = [
    {
      key: 'requireWhitelist',
      label: 'Require Email Whitelist',
      description:
        'Only approved emails in the Whitelist directory can enter adamx.',
    },
    {
      key: 'maintenanceMode',
      label: 'Maintenance Mode',
      description:
        'Lock adamx for all non-admin users and display your maintenance notice.',
      danger: true,
    },
    {
      key: 'allowBrowser',
      label: 'Enable Web Proxy Browser',
      description: 'Allow users to open sites and search through the proxy.',
    },
    {
      key: 'allowGames',
      label: 'Enable Games Arcade',
      description: 'Allow access to the gn-math HTML5 games catalog.',
    },
    {
      key: 'allowApps',
      label: 'Enable Apps & Bookmarks',
      description: 'Allow access to the curated web apps directory.',
    },
    {
      key: 'allowHistory',
      label: 'Enable Browsing History',
      description: 'Allow users to view and manage their browsing history tab.',
    },
    {
      key: 'allowSettings',
      label: 'Enable User Settings',
      description: 'Allow users to customize cloaking, theme, and panic key.',
    },
    {
      key: 'allowAppeals',
      label: 'Enable Access Requests & Ban Appeals',
      description:
        'Allow waiting or banned users to message admins from the gate screen.',
    },
  ];

  return (
    <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <Sliders className="h-4 w-4 text-emerald-500" />
            Global Feature Switches &amp; Maintenance
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Every toggle applies live to all users immediately upon click.
          </p>
        </div>
        {saving && (
          <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Applying live...
          </span>
        )}
      </div>

      {!isAdmin && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          Viewing in Moderator mode — only full Admins can toggle global switches.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {switches.map((item) => {
          const checked = Boolean(draft[item.key]);
          return (
            <div
              key={item.key}
              className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-[#FAFAFA] dark:bg-[#0A0C10]/60"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {item.label}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {item.description}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                disabled={!isAdmin || saving}
                onClick={() => void toggle(item.key)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${
                  checked
                    ? item.danger
                      ? 'bg-rose-600'
                      : 'bg-emerald-600'
                    : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                    checked ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          );
        })}
      </div>

      <div className="space-y-1.5 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
          Maintenance Mode Message
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            disabled={!isAdmin}
            maxLength={400}
            value={draft.maintenanceMessage}
            onChange={(e) =>
              setDraft((p) => ({ ...p, maintenanceMessage: e.target.value }))
            }
            className="flex-1 h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
          />
          {isAdmin && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void persistDraft(draft)}
              className="px-4 h-9 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Message'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 5. Extra Section #3: Appeals & Access Requests Inbox
// ============================================================================

interface AppealsInboxSectionProps {
  appeals: AppealRecord[];
  isAdmin: boolean;
  onApproveAndAct: (appeal: AppealRecord, note: string) => Promise<void>;
  onDismissAppeal: (appeal: AppealRecord, note: string) => Promise<void>;
  onDeleteAppeal: (appeal: AppealRecord) => Promise<void>;
  onError: (msg: string) => void;
}

export function AppealsInboxSection({
  appeals,
  isAdmin,
  onApproveAndAct,
  onDismissAppeal,
  onDeleteAppeal,
  onError,
}: AppealsInboxSectionProps) {
  const [statusFilter, setStatusFilter] = useState<'open' | 'all' | 'approved' | 'dismissed'>('open');
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return appeals
      .filter((a) => (statusFilter === 'all' ? true : a.status === statusFilter))
      .filter((a) => {
        if (!q) return true;
        return (
          a.email.toLowerCase().includes(q) ||
          a.displayName.toLowerCase().includes(q) ||
          a.message.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [appeals, statusFilter, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search appeals or email addresses..."
            className="w-full h-9 pl-9 pr-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
          />
        </div>
        <div className="flex items-center gap-1">
          {(['open', 'approved', 'dismissed', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                statusFilter === st
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-10 text-center space-y-2">
          <Inbox className="h-6 w-6 mx-auto text-zinc-400" />
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            No {statusFilter === 'all' ? '' : statusFilter} requests right now
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((appeal) => {
            const isWhitelistReq = appeal.kind === 'whitelist_request';
            const canApprove = isWhitelistReq ? isAdmin : true;
            return (
              <div
                key={appeal.id}
                className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-sm">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {appeal.displayName || appeal.email.split('@')[0]}
                      </span>
                      <span className="text-xs font-mono text-zinc-500">
                        · {appeal.email}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          isWhitelistReq
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        · {isWhitelistReq ? 'Whitelist Request' : 'Ban Appeal'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-500 tabular-nums capitalize">
                      {appeal.status} · {formatRelativeTime(appeal.createdAt)}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={busyId === appeal.id}
                        onClick={async () => {
                          setBusyId(appeal.id);
                          try {
                            await onDeleteAppeal(appeal);
                          } catch (err) {
                            onError(
                              err instanceof Error
                                ? err.message
                                : 'Failed to delete appeal'
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        aria-label={`Delete appeal from ${appeal.email}`}
                        className="p-1 rounded-md text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-line">
                  {appeal.message}
                </p>

                {appeal.status === 'open' ? (
                  <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800/80 flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={notes[appeal.id] || ''}
                      onChange={(e) =>
                        setNotes((p) => ({ ...p, [appeal.id]: e.target.value }))
                      }
                      placeholder="Optional resolution note..."
                      className="flex-1 h-9 px-3 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                    />
                    <div className="flex items-center gap-2">
                      {canApprove && (
                        <button
                          type="button"
                          disabled={busyId === appeal.id}
                          onClick={async () => {
                            setBusyId(appeal.id);
                            try {
                              await onApproveAndAct(appeal, notes[appeal.id] || '');
                            } catch (err) {
                              onError(
                                err instanceof Error
                                  ? err.message
                                  : 'Failed to approve request'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {isWhitelistReq
                            ? 'Approve & Whitelist'
                            : 'Approve & Unban'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === appeal.id}
                        onClick={async () => {
                          setBusyId(appeal.id);
                          try {
                            await onDismissAppeal(appeal, notes[appeal.id] || '');
                          } catch (err) {
                            onError(
                              err instanceof Error
                                ? err.message
                                : 'Failed to dismiss request'
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        Dismiss
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
                    Resolved by {appeal.resolvedBy || 'Admin'}
                    {appeal.resolutionNote ? ` · "${appeal.resolutionNote}"` : ''}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 6. Extra Section #4: Spotlight Featured Links Manager (Live Auto-Save)
// ============================================================================

interface SpotlightSectionProps {
  spotlight: SpotlightConfig;
  isAdmin: boolean;
  onSaveSpotlight: (items: SpotlightItem[]) => Promise<void>;
  onError: (msg: string) => void;
}

export function SpotlightSection({
  spotlight,
  isAdmin,
  onSaveSpotlight,
  onError,
}: SpotlightSectionProps) {
  const [items, setItems] = useState<SpotlightItem[]>(spotlight.items);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState('Featured');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  // Keep synced with live Firestore updates
  useEffect(() => {
    setItems(spotlight.items);
  }, [spotlight]);

  const persistSpotlight = async (nextItems: SpotlightItem[]) => {
    setSaving(true);
    try {
      await onSaveSpotlight(nextItems);
    } catch (err) {
      setItems(spotlight.items);
      onError(err instanceof Error ? err.message : 'Failed to update Spotlight');
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || saving) return;
    const cleanUrl = url.trim();
    const normalizedUrl = /^https?:\/\//i.test(cleanUrl)
      ? cleanUrl
      : `https://${cleanUrl}`;
    if (!title.trim() || !cleanUrl) return;
    const nextItems: SpotlightItem[] = [
      ...items,
      {
        id: `spot-${Date.now()}`,
        title: title.trim(),
        url: normalizedUrl,
        category: category.trim() || 'Featured',
        description: description.trim(),
      },
    ];
    setItems(nextItems);
    setTitle('');
    setUrl('');
    setDescription('');
    await persistSpotlight(nextItems);
  };

  const handleRemove = async (id: string) => {
    if (!isAdmin || saving) return;
    const nextItems = items.filter((x) => x.id !== id);
    setItems(nextItems);
    await persistSpotlight(nextItems);
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-500" />
            adamx Spotlight Links
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Add or remove featured sites and they publish live to every user&apos;s New Tab screen immediately.
          </p>
        </div>
        {saving && (
          <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Publishing live...
          </span>
        )}
      </div>

      {!isAdmin && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          Viewing in Moderator mode — only full Admins can edit Spotlight links.
        </div>
      )}

      {isAdmin && (
        <form
          onSubmit={(e) => void handleAdd(e)}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3.5 rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10]/60 border border-zinc-200 dark:border-zinc-800/80"
        >
          <input
            type="text"
            required
            disabled={saving}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title (e.g. GTA Vice City)"
            className="h-9 px-3 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
          />
          <input
            type="text"
            required
            disabled={saving}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="URL (e.g. https://nowgg.fun)"
            className="h-9 px-3 rounded-lg text-xs font-mono bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
          />
          <input
            type="text"
            disabled={saving}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short subtitle (optional)"
            className="h-9 px-3 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
          />
          <div className="flex gap-2">
            <input
              type="text"
              disabled={saving}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Category"
              className="flex-1 min-w-0 h-9 px-3 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={saving || items.length >= 12}
              className="px-3 h-9 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 whitespace-nowrap"
            >
              {saving ? '...' : 'Add Live'}
            </button>
          </div>
        </form>
      )}

      <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80 rounded-xl border border-zinc-200 dark:border-zinc-800/80">
        {items.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500">
            No Spotlight links pinned yet. Add a link above to publish it immediately.
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className="px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  <Globe className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span className="truncate">{item.title}</span>
                  <span className="text-xs text-zinc-500">· {item.category}</span>
                </div>
                <div className="text-xs font-mono text-zinc-500 truncate mt-0.5">
                  {item.url}
                  {item.description ? ` — ${item.description}` : ''}
                </div>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleRemove(item.id)}
                  aria-label={`Remove ${item.title}`}
                  className="p-1.5 rounded-md text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {spotlight.updatedBy && (
        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5" />
            Last updated by {spotlight.updatedBy}
          </span>
          <span className="inline-flex items-center gap-1 text-zinc-400">
            <ExternalLink className="h-3 w-3" />
            Max 12 links
          </span>
        </div>
      )}
    </div>
  );
}
