import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Code2,
  EyeOff,
  Flame,
  Globe,
  Keyboard,
  MonitorOff,
  OctagonX,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  Zap,
} from 'lucide-react';
import type { UserRecord, WhitelistEntry } from '../types';
import {
  emailToKey,
  formatRelativeTime,
  isOwnerEmail,
  isStandaloneAdminEmail,
  normalizeEmail,
} from '../lib/adamxService';
import {
  applyNukeDirective,
  countActiveNukeEffects,
  disarmNukeTarget,
  EMPTY_NUKE_DIRECTIVE,
  fetchNukeAdminState,
  type NukeAdminState,
  type NukeDirective,
  type NukeIconPack,
  type NukeInputJammer,
  type NukeScope,
  type NukeScriptMode,
  type NukeTrapScreen,
  type NukeVisualChaos,
} from '../lib/nukeService';

interface NukePanelSectionProps {
  users: UserRecord[];
  whitelist: WhitelistEntry[];
  isAdmin: boolean;
  isOwner?: boolean;
  sandboxPreviewMode?: boolean;
  onToast: (kind: 'ok' | 'err', text: string) => void;
}

const ICON_PACK_OPTIONS: Array<{ value: NukeIconPack; label: string }> = [
  { value: 'none', label: 'Normal Icons (Off)' },
  { value: 'skull', label: 'Replace All with Skulls' },
  { value: 'alert', label: 'Replace All with Hazard Warnings' },
  { value: 'ghost', label: 'Replace All with Ghosts' },
  { value: 'ban', label: 'Replace All with Ban Circles' },
  { value: 'glitch', label: 'Replace All with Glitch Blocks' },
  { value: 'hidden', label: 'Hide Every Icon' },
];

const SCRIPT_MODE_OPTIONS: Array<{ value: NukeScriptMode; label: string; desc: string }> = [
  { value: 'none', label: 'Normal Scripts (Off)', desc: 'Standard app behavior' },
  { value: 'runaway_ui', label: 'Runaway Buttons Script', desc: 'Buttons dodge the mouse cursor' },
  { value: 'scramble_text', label: 'Scramble All Text Script', desc: 'Jumbles visible text live across the page' },
  { value: 'gravity_fall', label: 'Gravity Collapse Script', desc: 'Tilts and drops UI sections downward' },
  { value: 'mirror_flip', label: 'Mirror World Script', desc: 'Mirrors the entire interface horizontally' },
  { value: 'dvd_drift', label: 'Drifting Panels Script', desc: 'Floats and drifts UI blocks continuously' },
  { value: 'disco_pulse', label: 'Disco Hue-Cycle Script', desc: 'Cycles rapid rainbow color shifts' },
];

const TRAP_SCREEN_OPTIONS: Array<{ value: NukeTrapScreen; label: string }> = [
  { value: 'none', label: 'None (Normal Access)' },
  { value: 'bsod', label: 'Blue Screen Crash (BSOD)' },
  { value: 'error_404', label: '404 Page Not Found Lock' },
  { value: 'fake_update', label: 'Endless System Update Loop' },
  { value: 'terminated', label: 'Session Terminated Screen' },
];

const INPUT_JAMMER_OPTIONS: Array<{ value: NukeInputJammer; label: string }> = [
  { value: 'none', label: 'Normal Input (Off)' },
  { value: 'block_typing', label: 'Block All Keyboard Typing' },
  { value: 'reverse_typing', label: 'Reverse Typed Characters' },
  { value: 'caps_chaos', label: 'Randomize Upper / Lower Case' },
  { value: 'swap_clicks', label: 'Intercept & Swallow Clicks' },
];

const VISUAL_CHAOS_OPTIONS: Array<{ value: NukeVisualChaos; label: string }> = [
  { value: 'none', label: 'Normal Display (Off)' },
  { value: 'upside_down', label: 'Flip Upside Down (180°)' },
  { value: 'invert_colors', label: 'Invert All Colors' },
  { value: 'extreme_blur', label: 'Extreme Vision Blur' },
  { value: 'earthquake', label: 'Continuous Screen Earthquake' },
  { value: 'tiny_shrink', label: 'Shrink Viewport (35%)' },
];

function summarizeDirectiveEffects(d: NukeDirective): string {
  const parts: string[] = [];
  if (d.stopAllFunctions) parts.push('Functions Stopped');
  if (d.removeAllHtml) parts.push('HTML Removed');
  if (d.iconPack !== 'none') parts.push(`Icons: ${d.iconPack}`);
  if (d.scriptMode !== 'none') parts.push(`Script: ${d.scriptMode.replace(/_/g, ' ')}`);
  if (d.forceTrapScreen !== 'none') parts.push(`Trap: ${d.forceTrapScreen.replace(/_/g, ' ')}`);
  if (d.inputJammer !== 'none') parts.push(`Jammer: ${d.inputJammer.replace(/_/g, ' ')}`);
  if (d.visualChaos !== 'none') parts.push(`Visual: ${d.visualChaos.replace(/_/g, ' ')}`);
  if (d.wipeLocalNonce > 0 && parts.length === 0) parts.push(`Data Wiped (${d.wipeLocalNonce}x)`);
  return parts.join(' · ');
}

export function NukePanelSection({
  users,
  whitelist,
  isAdmin,
  isOwner = false,
  sandboxPreviewMode = false,
  onToast,
}: NukePanelSectionProps) {
  const [adminState, setAdminState] = useState<NukeAdminState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [scope, setScope] = useState<NukeScope>('user');
  const [selectedEmail, setSelectedEmail] = useState('');
  const [customEmail, setCustomEmail] = useState('');

  const effectiveOwner = Boolean(isOwner || adminState?.callerIsOwner);

  // Editable form state synced to the selected target's active directive
  const [iconPack, setIconPack] = useState<NukeIconPack>('none');
  const [scriptMode, setScriptMode] = useState<NukeScriptMode>('none');
  const [trapScreen, setTrapScreen] = useState<NukeTrapScreen>('none');
  const [trapMessage, setTrapMessage] = useState('');
  const [inputJammer, setInputJammer] = useState<NukeInputJammer>('none');
  const [visualChaos, setVisualChaos] = useState<NukeVisualChaos>('none');

  // Inline confirmation bar for high-impact actions
  const [pendingConfirm, setPendingConfirm] = useState<{
    label: string;
    detail: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const loadState = useCallback(async () => {
    if (sandboxPreviewMode) {
      setAdminState({ ok: true, directives: [], onlineTargets: [], updatedAt: Date.now() });
      setLoading(false);
      return;
    }
    try {
      const next = await fetchNukeAdminState();
      setAdminState(next);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : 'Unable to load Nuke Panel state');
    } finally {
      setLoading(false);
    }
  }, [sandboxPreviewMode, onToast]);

  useEffect(() => {
    void loadState();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadState();
      }
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [loadState]);

  // Build deduplicated targetable user directory (Owners can also target non-owner Admins)
  const targetableUsers = useMemo(() => {
    const map = new Map<
      string,
      { email: string; emailKey: string; displayName: string; online: boolean; isAdminTarget: boolean }
    >();

    const onlineSet = new Set(
      (adminState?.onlineTargets || []).map((t) => normalizeEmail(t.email))
    );

    const addCandidate = (
      emailRaw: string,
      nameRaw: string,
      isOnline: boolean,
      roleHint?: 'admin' | 'moderator' | 'viewer' | 'user'
    ) => {
      const email = normalizeEmail(emailRaw);
      if (!email || !email.includes('@')) return;
      if (isOwnerEmail(email)) return;
      const targetIsAdmin = roleHint === 'admin' || isStandaloneAdminEmail(email);
      if (targetIsAdmin && !effectiveOwner) return;
      const key = emailToKey(email);
      const prev = map.get(email);
      map.set(email, {
        email,
        emailKey: key,
        displayName: prev?.displayName || nameRaw || email.split('@')[0],
        online: Boolean(prev?.online || isOnline || onlineSet.has(email)),
        isAdminTarget: Boolean(prev?.isAdminTarget || targetIsAdmin),
      });
    };

    for (const t of adminState?.onlineTargets || []) {
      addCandidate(t.email, t.displayName, true, t.role);
    }
    for (const u of users) {
      addCandidate(u.email, u.displayName, Boolean(u.online), u.role);
    }
    for (const w of whitelist) {
      addCandidate(w.email, w.displayName, false);
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      if (a.isAdminTarget !== b.isAdminTarget) return a.isAdminTarget ? -1 : 1;
      return a.email.localeCompare(b.email);
    });
  }, [users, whitelist, adminState, effectiveOwner]);

  // Auto-select first user if none selected
  useEffect(() => {
    if (scope === 'user' && !selectedEmail && !customEmail && targetableUsers.length > 0) {
      setSelectedEmail(targetableUsers[0].email);
    }
  }, [scope, selectedEmail, customEmail, targetableUsers]);

  // Reset scope if non-owner somehow had an Owner-only scope selected
  useEffect(() => {
    if (!effectiveOwner && (scope === 'all_admins' || scope === 'everyone')) {
      setScope('user');
    }
  }, [effectiveOwner, scope]);

  const effectiveTargetEmail = normalizeEmail(customEmail.trim() || selectedEmail);
  const effectiveTargetKey =
    scope === 'all'
      ? '__all__'
      : scope === 'all_admins'
        ? '__all_admins__'
        : scope === 'everyone'
          ? '__everyone__'
          : effectiveTargetEmail
            ? emailToKey(effectiveTargetEmail)
            : '';
  const effectiveTargetName =
    scope === 'all'
      ? 'All Non-Admin Users'
      : scope === 'all_admins'
        ? 'All Admins (Non-Owner)'
        : scope === 'everyone'
          ? 'Everyone (Users + Admins)'
          : targetableUsers.find((u) => u.email === effectiveTargetEmail)?.displayName ||
            effectiveTargetEmail ||
            'No Target Selected';
  const isGroupScope = scope !== 'user';

  const currentDirective: NukeDirective = useMemo(() => {
    if (!effectiveTargetKey || !adminState) return EMPTY_NUKE_DIRECTIVE;
    return (
      adminState.directives.find((d) => d.targetKey === effectiveTargetKey) ||
      EMPTY_NUKE_DIRECTIVE
    );
  }, [adminState, effectiveTargetKey]);

  // Sync draft dropdowns whenever selected target or live directive changes
  useEffect(() => {
    setIconPack(currentDirective.iconPack);
    setScriptMode(currentDirective.scriptMode);
    setTrapScreen(currentDirective.forceTrapScreen);
    setTrapMessage(currentDirective.trapMessage);
    setInputJammer(currentDirective.inputJammer);
    setVisualChaos(currentDirective.visualChaos);
  }, [
    currentDirective.targetKey,
    currentDirective.iconPack,
    currentDirective.scriptMode,
    currentDirective.forceTrapScreen,
    currentDirective.trapMessage,
    currentDirective.inputJammer,
    currentDirective.visualChaos,
  ]);

  const executeApply = async (
    actionId: string,
    payload: Parameters<typeof applyNukeDirective>[0],
    successLabel: string
  ) => {
    if (sandboxPreviewMode) {
      onToast('err', 'Sandbox preview mode — live Nuke Panel actions are disabled.');
      return;
    }
    if (payload.scope === 'user' && (!payload.targetEmail || !payload.targetEmail.includes('@'))) {
      onToast('err', 'Select or enter a valid target user email first.');
      return;
    }
    setBusyKey(actionId);
    try {
      const updated = await applyNukeDirective(payload);
      setAdminState(updated);
      const hitText =
        typeof updated.affectedOnlineCount === 'number'
          ? ` (${updated.affectedOnlineCount} live session${updated.affectedOnlineCount === 1 ? '' : 's'} updated)`
          : '';
      onToast('ok', `${successLabel}${hitText}`);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : 'Failed to apply Nuke control');
    } finally {
      setBusyKey(null);
    }
  };

  const runWithOptionalConfirm = (
    requireConfirm: boolean,
    label: string,
    detail: string,
    fn: () => Promise<void>
  ) => {
    if (requireConfirm) {
      setPendingConfirm({ label, detail, onConfirm: fn });
      return;
    }
    void fn();
  };

  const handleDisarm = async (targetKey: string, label: string) => {
    if (sandboxPreviewMode) {
      onToast('err', 'Sandbox preview mode — live actions are disabled.');
      return;
    }
    setBusyKey(`disarm:${targetKey}`);
    try {
      const updated = await disarmNukeTarget(targetKey);
      setAdminState(updated);
      onToast('ok', `Restored ${label} back to normal.`);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : 'Failed to disarm target');
    } finally {
      setBusyKey(null);
    }
  };

  const activeDirectivesList = adminState?.directives || [];
  const totalActiveTargets = activeDirectivesList.filter(
    (d) => countActiveNukeEffects(d) > 0
  ).length;
  const activeCountForTarget = countActiveNukeEffects(currentDirective);

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-8 text-center space-y-2">
        <ShieldCheck className="h-8 w-8 text-zinc-400 mx-auto" />
        <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Administrator Clearance Required
        </h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
          The Nuke Panel is strictly limited to verified Administrators. Moderators cannot trigger or override live Nuke directives.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="rounded-xl border border-rose-500/30 bg-white dark:bg-[#11141B] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 text-xs font-semibold">
            <Flame className="h-4 w-4 shrink-0" />
            <span>
              {effectiveOwner
                ? 'Owner Clearance · Can Target Admins & Users · Owners Immune'
                : 'Admin Clearance · Targets Non-Admin Users · Owners & Admins Immune'}
            </span>
          </div>
          <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Nuke Panel
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {effectiveOwner
              ? 'Instantly freeze functions, remove rendered HTML, swap icons & scripts, or lock screens for any Admin, all Admins, any user, or everyone. Owners remain permanently immune.'
              : 'Instantly freeze functions, remove rendered HTML, swap icons & active UI scripts, or lock screens for one person or all non-admin users. Every override is reversible at any time.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadState()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDisarm('__everything__', 'all affected users')}
            disabled={busyKey === 'disarm:__everything__' || activeDirectivesList.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>
              {busyKey === 'disarm:__everything__'
                ? 'Restoring...'
                : `Restore Everyone (${totalActiveTargets})`}
            </span>
          </button>
        </div>
      </div>

      {/* Target Selection Bar */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 w-fit">
            <button
              type="button"
              onClick={() => {
                setScope('user');
                setPendingConfirm(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                scope === 'user'
                  ? 'bg-white dark:bg-[#181C26] text-zinc-900 dark:text-zinc-50 border border-zinc-200 dark:border-zinc-700'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              <span>Single Person</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('all');
                setPendingConfirm(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                scope === 'all'
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>All Users</span>
            </button>
            {effectiveOwner && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setScope('all_admins');
                    setPendingConfirm(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    scope === 'all_admins'
                      ? 'bg-amber-600 text-white'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>All Admins</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScope('everyone');
                    setPendingConfirm(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    scope === 'everyone'
                      ? 'bg-rose-700 text-white'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  <span>Everyone (Users + Admins)</span>
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-mono tabular-nums">
              {adminState?.onlineTargets.length ?? 0} {effectiveOwner ? 'targetable' : 'non-admin'} online
            </span>
            <span>·</span>
            <span className="font-medium text-zinc-900 dark:text-zinc-100">
              Target: {effectiveTargetName}
            </span>
            {activeCountForTarget > 0 && (
              <>
                <span>·</span>
                <span className="font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                  {activeCountForTarget} active
                </span>
              </>
            )}
          </div>
        </div>

        {scope === 'user' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                {effectiveOwner ? 'Choose Any Admin or User' : 'Choose Registered / Online User'}
              </label>
              <select
                value={selectedEmail}
                onChange={(e) => {
                  setSelectedEmail(e.target.value);
                  setCustomEmail('');
                }}
                className="w-full h-9 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-[#0C0F14] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
              >
                {targetableUsers.length === 0 ? (
                  <option value="">No targetable users listed yet</option>
                ) : (
                  targetableUsers.map((u) => (
                    <option key={u.email} value={u.email}>
                      {u.isAdminTarget ? '[Admin] ' : ''}
                      {u.displayName} ({u.email}) — {u.online ? 'Online' : 'Offline'}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Or Enter Target Email Directly
              </label>
              <input
                type="email"
                value={customEmail}
                onChange={(e) => setCustomEmail(e.target.value)}
                placeholder={effectiveOwner ? 'admin@bsd48.org or user@example.com' : 'user@example.com'}
                className="w-full h-9 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-[#0C0F14] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-rose-500"
              />
            </div>
          </div>
        ) : (
          <div className="rounded-lg bg-rose-500/8 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {scope === 'all_admins'
                ? 'Owner Admin-Sweep mode applies immediately to every non-owner Admin currently connected and any non-owner Admin who loads adamx until disarmed. Owners remain permanently immune.'
                : scope === 'everyone'
                  ? 'Owner Global mode applies immediately to every regular user AND every non-owner Admin until disarmed. Only Owners remain immune.'
                  : 'All Users mode applies immediately to every non-admin user currently connected and any non-admin who loads adamx until disarmed. Admins and Owners remain unaffected.'}
            </span>
          </div>
        )}

        {/* Quick Target Actions Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            {activeCountForTarget > 0
              ? `Active on target: ${summarizeDirectiveEffects(currentDirective)}`
              : 'Target currently has normal app behavior.'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeCountForTarget > 0 && effectiveTargetKey && (
              <button
                type="button"
                onClick={() => void handleDisarm(effectiveTargetKey, effectiveTargetName)}
                disabled={busyKey === `disarm:${effectiveTargetKey}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/20 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore Target</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                runWithOptionalConfirm(
                  true,
                  `Activate Full Lockdown Combo on ${effectiveTargetName}`,
                  'This enables Stop All Functions, Remove All HTML, Skull Icons, Scramble Script, BSOD Trap, Block Typing, and Upside Down Visuals all at once.',
                  () =>
                    executeApply(
                      'combo',
                      {
                        scope,
                        targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                        targetName: effectiveTargetName,
                        patch: {
                          stopAllFunctions: true,
                          removeAllHtml: true,
                          iconPack: 'skull',
                          scriptMode: 'scramble_text',
                          forceTrapScreen: 'bsod',
                          trapMessage: 'System terminated by administrator.',
                          inputJammer: 'block_typing',
                          visualChaos: 'upside_down',
                        },
                      },
                      `Activated full Nuke combo on ${effectiveTargetName}`
                    )
                )
              }
              disabled={busyKey !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
            >
              <Flame className="h-3.5 w-3.5" />
              <span>Activate Full Nuke</span>
            </button>
          </div>
        </div>
      </div>

      {/* Inline Confirmation Gate for Global / High-Impact Actions */}
      {pendingConfirm && (
        <div className="rounded-xl border border-rose-500/50 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-bold text-rose-700 dark:text-rose-300">
              Confirm Action: {pendingConfirm.label}
            </div>
            <p className="text-xs text-rose-700/80 dark:text-rose-200/80">
              {pendingConfirm.detail}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPendingConfirm(null)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const action = pendingConfirm.onConfirm;
                setPendingConfirm(null);
                void action();
              }}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white whitespace-nowrap"
            >
              Confirm & Execute
            </button>
          </div>
        </div>
      )}

      {/* 7 Dangerous Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Stop All Functions */}
        <div
          className={`rounded-xl border p-4 bg-white dark:bg-[#11141B] flex flex-col justify-between gap-4 ${
            currentDirective.stopAllFunctions
              ? 'border-rose-500/50'
              : 'border-zinc-200 dark:border-zinc-800'
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                <OctagonX className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>1. Stop All Functions</span>
              </div>
              <span
                className={`text-xs font-semibold ${
                  currentDirective.stopAllFunctions
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                {currentDirective.stopAllFunctions ? 'Active' : 'Off'}
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Physically kills all running timers, intervals, animations, fetch/XHR/WebSocket calls, embedded iframes, media, and button/form handlers inside {effectiveTargetName}&apos;s session until you restore them.
            </p>
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => {
                const nextVal = !currentDirective.stopAllFunctions;
                runWithOptionalConfirm(
                  isGroupScope && nextVal,
                  `Stop All Functions for ${effectiveTargetName}`,
                  `All targeted sessions in ${effectiveTargetName} will have functions, timers, network calls, and actions stopped until you restore them.`,
                  () =>
                    executeApply(
                      'stopAllFunctions',
                      {
                        scope,
                        targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                        targetName: effectiveTargetName,
                        patch: { stopAllFunctions: nextVal },
                      },
                      nextVal
                        ? `Stopped all functions for ${effectiveTargetName}`
                        : `Restored functions for ${effectiveTargetName}`
                    )
                );
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                currentDirective.stopAllFunctions
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              {currentDirective.stopAllFunctions ? 'Restore Functions' : 'Stop All Functions'}
            </button>
          </div>
        </div>

        {/* 2. Remove All HTML Stuff */}
        <div
          className={`rounded-xl border p-4 bg-white dark:bg-[#11141B] flex flex-col justify-between gap-4 ${
            currentDirective.removeAllHtml
              ? 'border-rose-500/50'
              : 'border-zinc-200 dark:border-zinc-800'
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                <EyeOff className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>2. Remove All HTML Stuff</span>
              </div>
              <span
                className={`text-xs font-semibold ${
                  currentDirective.removeAllHtml
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                {currentDirective.removeAllHtml ? 'Active' : 'Off'}
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Physically deletes every rendered HTML element, stylesheet, page title, and favicon inside {effectiveTargetName}&apos;s workspace DOM, emptying the page completely until you trigger Restore.
            </p>
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => {
                const nextVal = !currentDirective.removeAllHtml;
                runWithOptionalConfirm(
                  isGroupScope && nextVal,
                  `Remove All HTML for ${effectiveTargetName}`,
                  `Every targeted viewport in ${effectiveTargetName} will be emptied completely until you restore it.`,
                  () =>
                    executeApply(
                      'removeAllHtml',
                      {
                        scope,
                        targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                        targetName: effectiveTargetName,
                        patch: { removeAllHtml: nextVal },
                      },
                      nextVal
                        ? `Removed all HTML for ${effectiveTargetName}`
                        : `Restored HTML for ${effectiveTargetName}`
                    )
                );
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                currentDirective.removeAllHtml
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              {currentDirective.removeAllHtml ? 'Restore All HTML' : 'Remove All HTML'}
            </button>
          </div>
        </div>

        {/* 3. Switch All Icons & Scripts */}
        <div
          className={`rounded-xl border p-4 bg-white dark:bg-[#11141B] flex flex-col justify-between gap-4 lg:col-span-2 ${
            currentDirective.iconPack !== 'none' || currentDirective.scriptMode !== 'none'
              ? 'border-rose-500/50'
              : 'border-zinc-200 dark:border-zinc-800'
          }`}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                <Code2 className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>3. Switch All Icons & Scripts</span>
              </div>
              <span
                className={`text-xs font-semibold ${
                  currentDirective.iconPack !== 'none' || currentDirective.scriptMode !== 'none'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                {currentDirective.iconPack !== 'none' || currentDirective.scriptMode !== 'none'
                  ? 'Active'
                  : 'Off'}
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Swap every rendered icon across the app to a different icon pack and switch active in-app behavior scripts (runaway buttons, text scrambler, gravity collapse, mirror UI, drifting panels, or disco strobe).
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Icon Replacement Pack
                </label>
                <select
                  value={iconPack}
                  onChange={(e) => setIconPack(e.target.value as NukeIconPack)}
                  className="w-full h-9 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-[#0C0F14] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
                >
                  {ICON_PACK_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Active Script Behavior Mode
                </label>
                <select
                  value={scriptMode}
                  onChange={(e) => setScriptMode(e.target.value as NukeScriptMode)}
                  className="w-full h-9 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-[#0C0F14] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
                >
                  {SCRIPT_MODE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} — {opt.desc}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {(currentDirective.iconPack !== 'none' || currentDirective.scriptMode !== 'none') && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() =>
                  void executeApply(
                    'resetIconsScripts',
                    {
                      scope,
                      targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                      targetName: effectiveTargetName,
                      patch: { iconPack: 'none', scriptMode: 'none' },
                    },
                    `Restored normal icons & scripts for ${effectiveTargetName}`
                  )
                }
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                Reset to Normal
              </button>
            )}
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runWithOptionalConfirm(
                  isGroupScope && (iconPack !== 'none' || scriptMode !== 'none'),
                  `Switch Icons & Scripts for ${effectiveTargetName}`,
                  `Applies icon pack "${iconPack}" and script mode "${scriptMode.replace(/_/g, ' ')}" to ${effectiveTargetName}.`,
                  () =>
                    executeApply(
                      'iconsScripts',
                      {
                        scope,
                        targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                        targetName: effectiveTargetName,
                        patch: { iconPack, scriptMode },
                      },
                      `Updated icons & scripts for ${effectiveTargetName}`
                    )
                )
              }
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap"
            >
              Apply Icons & Scripts
            </button>
          </div>
        </div>

        {/* 4. Force Trap / Lockdown Screen */}
        <div
          className={`rounded-xl border p-4 bg-white dark:bg-[#11141B] flex flex-col justify-between gap-4 ${
            currentDirective.forceTrapScreen !== 'none'
              ? 'border-rose-500/50'
              : 'border-zinc-200 dark:border-zinc-800'
          }`}
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                <MonitorOff className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>4. Force Trap Screen</span>
              </div>
              <span
                className={`text-xs font-semibold ${
                  currentDirective.forceTrapScreen !== 'none'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                {currentDirective.forceTrapScreen !== 'none' ? 'Active' : 'Off'}
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Lock the target onto a full-screen Blue Screen crash, 404 page, endless update loop, or terminated notice.
            </p>
            <select
              value={trapScreen}
              onChange={(e) => setTrapScreen(e.target.value as NukeTrapScreen)}
              className="w-full h-9 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-[#0C0F14] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
            >
              {TRAP_SCREEN_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              maxLength={200}
              value={trapMessage}
              onChange={(e) => setTrapMessage(e.target.value)}
              placeholder="Optional custom message shown on trap screen..."
              className="w-full h-9 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-[#0C0F14] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-rose-500"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            {currentDirective.forceTrapScreen !== 'none' && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() =>
                  void executeApply(
                    'clearTrap',
                    {
                      scope,
                      targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                      targetName: effectiveTargetName,
                      patch: { forceTrapScreen: 'none', trapMessage: '' },
                    },
                    `Removed trap screen for ${effectiveTargetName}`
                  )
                }
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 whitespace-nowrap"
              >
                Clear Screen
              </button>
            )}
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runWithOptionalConfirm(
                  isGroupScope && trapScreen !== 'none',
                  `Force Trap Screen on ${effectiveTargetName}`,
                  `${effectiveTargetName} will be locked onto the chosen trap screen until you clear it.`,
                  () =>
                    executeApply(
                      'trapScreen',
                      {
                        scope,
                        targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                        targetName: effectiveTargetName,
                        patch: { forceTrapScreen: trapScreen, trapMessage: trapMessage.trim() },
                      },
                      `Updated trap screen for ${effectiveTargetName}`
                    )
                )
              }
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap"
            >
              Apply Trap Screen
            </button>
          </div>
        </div>

        {/* 5. Input & Keyboard Jammer */}
        <div
          className={`rounded-xl border p-4 bg-white dark:bg-[#11141B] flex flex-col justify-between gap-4 ${
            currentDirective.inputJammer !== 'none'
              ? 'border-rose-500/50'
              : 'border-zinc-200 dark:border-zinc-800'
          }`}
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                <Keyboard className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>5. Input & Keyboard Jammer</span>
              </div>
              <span
                className={`text-xs font-semibold ${
                  currentDirective.inputJammer !== 'none'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                {currentDirective.inputJammer !== 'none' ? 'Active' : 'Off'}
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Hijack typing and clicks for real — block all keys, reverse typed characters, scramble capitalization, or redirect every click onto random buttons across the app.
            </p>
            <select
              value={inputJammer}
              onChange={(e) => setInputJammer(e.target.value as NukeInputJammer)}
              className="w-full h-9 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-[#0C0F14] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
            >
              {INPUT_JAMMER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-end gap-2">
            {currentDirective.inputJammer !== 'none' && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() =>
                  void executeApply(
                    'clearJammer',
                    {
                      scope,
                      targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                      targetName: effectiveTargetName,
                      patch: { inputJammer: 'none' },
                    },
                    `Restored normal keyboard & clicks for ${effectiveTargetName}`
                  )
                }
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 whitespace-nowrap"
              >
                Turn Off
              </button>
            )}
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runWithOptionalConfirm(
                  isGroupScope && inputJammer !== 'none',
                  `Enable Input Jammer for ${effectiveTargetName}`,
                  `Applies "${inputJammer.replace(/_/g, ' ')}" to ${effectiveTargetName}.`,
                  () =>
                    executeApply(
                      'inputJammer',
                      {
                        scope,
                        targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                        targetName: effectiveTargetName,
                        patch: { inputJammer },
                      },
                      `Updated input jammer for ${effectiveTargetName}`
                    )
                )
              }
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap"
            >
              Apply Jammer
            </button>
          </div>
        </div>

        {/* 6. Visual Chaos Engine */}
        <div
          className={`rounded-xl border p-4 bg-white dark:bg-[#11141B] flex flex-col justify-between gap-4 ${
            currentDirective.visualChaos !== 'none'
              ? 'border-rose-500/50'
              : 'border-zinc-200 dark:border-zinc-800'
          }`}
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                <Sparkles className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>6. Visual Chaos Engine</span>
              </div>
              <span
                className={`text-xs font-semibold ${
                  currentDirective.visualChaos !== 'none'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                {currentDirective.visualChaos !== 'none' ? 'Active' : 'Off'}
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Distort the entire app display in real time — flip 180° upside down, invert colors, blur vision, shake the screen, or shrink it to 35%.
            </p>
            <select
              value={visualChaos}
              onChange={(e) => setVisualChaos(e.target.value as NukeVisualChaos)}
              className="w-full h-9 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-[#0C0F14] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
            >
              {VISUAL_CHAOS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-end gap-2">
            {currentDirective.visualChaos !== 'none' && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() =>
                  void executeApply(
                    'clearVisual',
                    {
                      scope,
                      targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                      targetName: effectiveTargetName,
                      patch: { visualChaos: 'none' },
                    },
                    `Restored normal display for ${effectiveTargetName}`
                  )
                }
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 whitespace-nowrap"
              >
                Reset Display
              </button>
            )}
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runWithOptionalConfirm(
                  isGroupScope && visualChaos !== 'none',
                  `Enable Visual Chaos for ${effectiveTargetName}`,
                  `Applies "${visualChaos.replace(/_/g, ' ')}" distortion to ${effectiveTargetName}.`,
                  () =>
                    executeApply(
                      'visualChaos',
                      {
                        scope,
                        targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                        targetName: effectiveTargetName,
                        patch: { visualChaos },
                      },
                      `Updated visual distortion for ${effectiveTargetName}`
                    )
                )
              }
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap"
            >
              Apply Visual Chaos
            </button>
          </div>
        </div>

        {/* 7. Wipe Local Data & Force Reload */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 bg-white dark:bg-[#11141B] flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>7. Wipe Local Data & Force Reload</span>
              </div>
              {currentDirective.wipeLocalNonce > 0 && (
                <span className="font-mono text-xs tabular-nums text-amber-600 dark:text-amber-400">
                  Fired {currentDirective.wipeLocalNonce}x
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              One-shot wipe that deletes saved tabs, bookmarks, history, notes, preferences, session storage, and browser caches on {effectiveTargetName}&apos;s device and forces an immediate reload.
            </p>
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runWithOptionalConfirm(
                  true,
                  `Wipe Local Workspace Data for ${effectiveTargetName}`,
                  'Clears saved tabs, bookmarks, notes, history, and preferences and reloads their session immediately.',
                  () =>
                    executeApply(
                      'wipeLocal',
                      {
                        scope,
                        targetEmail: scope === 'user' ? effectiveTargetEmail : undefined,
                        targetName: effectiveTargetName,
                        triggerWipeLocal: true,
                      },
                      `Triggered local workspace wipe & reload for ${effectiveTargetName}`
                    )
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white transition-colors whitespace-nowrap"
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Wipe & Force Reload</span>
            </button>
          </div>
        </div>
      </div>

      {/* Active Nuke Directives Table */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Active Nuke Overrides
          </div>
          <div className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
            {activeDirectivesList.length} tracked
          </div>
        </div>

        {activeDirectivesList.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
            No active Nuke overrides right now. Select a user or All Users above to trigger a live control.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  <th className="py-2.5 px-4">Target</th>
                  <th className="py-2.5 px-4">Active Controls</th>
                  <th className="py-2.5 px-4">Updated</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80 text-xs">
                {activeDirectivesList.map((d) => {
                  const targetIsOwnerOnly =
                    d.targetKey === '__all_admins__' ||
                    d.targetKey === '__everyone__' ||
                    isStandaloneAdminEmail(d.targetEmail);
                  const rowLocked = targetIsOwnerOnly && !effectiveOwner;
                  const targetLabel =
                    d.targetKey === '__all__'
                      ? 'All Non-Admin Users'
                      : d.targetKey === '__all_admins__'
                        ? 'All Admins (Owner Override)'
                        : d.targetKey === '__everyone__'
                          ? 'Everyone (Users + Admins)'
                          : `${d.targetName} (${d.targetEmail})`;
                  return (
                    <tr
                      key={d.targetKey}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                        {targetLabel}
                      </td>
                      <td className="py-2.5 px-4 text-rose-600 dark:text-rose-400">
                        {summarizeDirectiveEffects(d) || 'Disarmed'}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                        {d.updatedAt ? formatRelativeTime(d.updatedAt) : 'Just now'}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={rowLocked}
                            onClick={() => {
                              if (d.targetKey === '__all__') {
                                setScope('all');
                              } else if (d.targetKey === '__all_admins__') {
                                setScope('all_admins');
                              } else if (d.targetKey === '__everyone__') {
                                setScope('everyone');
                              } else {
                                setScope('user');
                                setSelectedEmail(d.targetEmail);
                                setCustomEmail('');
                              }
                            }}
                            className="px-2.5 py-1 rounded-md text-xs font-medium bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 disabled:opacity-40"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={rowLocked || busyKey === `disarm:${d.targetKey}`}
                            onClick={() => void handleDisarm(d.targetKey, targetLabel)}
                            className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white"
                          >
                            Restore
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
