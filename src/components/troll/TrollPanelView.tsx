import { useEffect, useState } from 'react';
import {
  Ban,
  Bell,
  Check,
  Crown,
  Download,
  Ghost,
  LayoutGrid,
  Lock,
  Play,
  Radio,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  TROLL_SOUND_PRESETS,
  trollAudio,
  type TrollSoundPreset,
} from '../../lib/trollAudio';
import { handleSpotlightMove } from '../../lib/spotlightHover';
import {
  TROLL_CONTROLLER_EMAIL,
  TROLL_OWNER_EMAIL,
  TrollApiError,
  triggerRemoteResetAll,
  triggerTrollAction,
  updateTrollConfig,
  type TrollActionType,
  type TrollServerState,
  type TrollTargetMode,
} from '../../lib/trollService';
import {
  PrankNotificationCard,
  type FakeBanConfig,
  type FakeLightspeedConfig,
  type FakeUpdateConfig,
  type PrankNotificationItem,
  type PrankNotificationStyle,
} from './TrollOverlays';
import { TrollTerminal } from './TrollTerminal';

type TrollTab =
  | 'dashboard'
  | 'controller'
  | 'soundboard'
  | 'fake-ban'
  | 'lightspeed'
  | 'system-update'
  | 'terminal'
  | 'notifications';

export interface TrollPanelViewProps {
  currentUserEmail: string;
  trollState: TrollServerState | null;
  onStateUpdate: (next: TrollServerState) => void;
  onTriggerLocalOverlay: (
    type: 'ban' | 'lightspeed' | 'update',
    payload: Record<string, unknown>
  ) => void;
  onTriggerLocalNotification: (
    payload: Record<string, unknown>,
    burst?: boolean
  ) => void;
  onClearLocalNotifications: () => void;
  activeNotificationsCount: number;
  onResetLocalAll: () => void;
}

const DEFAULT_BAN_CONFIG: FakeBanConfig = {
  reason: 'Unauthorized activity detected on managed workspace session',
  warningMessage:
    'Your session has been temporarily restricted by automated moderation. Access will resume automatically once the restriction timer expires.',
  durationSeconds: 300,
  caseId: 'ADX-4092',
};

const DEFAULT_LIGHTSPEED_CONFIG: FakeLightspeedConfig = {
  blockedUrl: 'https://arcade.unblocked-portal.example',
  category: 'Games & Entertainment',
  policyNote:
    "Your school's web filter policy does not allow access to this website during managed hours.",
  organizationName: 'Lightspeed Filter',
};

const DEFAULT_UPDATE_CONFIG: FakeUpdateConfig = {
  style: 'chromeos',
  headline: 'Updating your Chromebook',
  subMessage: "Please keep your device plugged in and don't close the lid.",
  speedSeconds: 35,
};

const DEFAULT_NOTIF_DRAFT: Omit<PrankNotificationItem, 'id' | 'createdAt'> = {
  title: 'Teacher Screen Mirror Connected',
  description:
    'Room 204 Classroom Display is now viewing your active browser tab.',
  appLabel: 'Classroom Relay',
  style: 'security',
};

const BAN_PRESETS = [
  {
    label: 'Too Many Tabs',
    reason: 'Opened 47 browser tabs on a school Chromebook',
    warning: 'RAM preservation policy triggered. Close tabs to restore full speed.',
    seconds: 180,
  },
  {
    label: 'Speedrun Limit',
    reason: 'Game high score exceeded classroom fairness threshold',
    warning: 'Cooldown active so classmates have a chance to catch up.',
    seconds: 600,
  },
  {
    label: 'Strict Admin Lock',
    reason: 'Unauthorized access attempt to restricted workspace tools',
    warning: 'Contact your classroom administrator if you believe this was a mistake.',
    seconds: 1800,
  },
];

const LIGHTSPEED_PRESETS = [
  {
    label: 'Games Portal',
    url: 'https://arcade.unblocked-portal.example',
    category: 'Games & Entertainment',
    org: 'Classroom Relay Web Filter',
  },
  {
    label: 'Video Streaming',
    url: 'https://stream.cinema-hub.example/watch',
    category: 'Streaming Media',
    org: 'District Media Filter',
  },
  {
    label: 'Social Chat',
    url: 'https://chat.social-lounge.example/room',
    category: 'Social Networking & Chat',
    org: 'Student Network Policy',
  },
];

const NOTIFICATION_STYLES: Array<{
  id: PrankNotificationStyle;
  label: string;
}> = [
  { id: 'system', label: 'System' },
  { id: 'security', label: 'Security Alert' },
  { id: 'achievement', label: 'Achievement' },
  { id: 'message', label: 'Message' },
  { id: 'battery', label: 'Low Battery' },
];

const NOTIFICATION_PRESETS: Array<
  Omit<PrankNotificationItem, 'id' | 'createdAt'> & { presetLabel: string }
> = [
  {
    presetLabel: 'Screen Mirror',
    title: 'Teacher Screen Mirror Connected',
    description: 'Room 204 Classroom Display is now viewing your active browser tab.',
    appLabel: 'Classroom Relay',
    style: 'security',
  },
  {
    presetLabel: '1% Battery',
    title: 'Battery Critically Low (1%)',
    description: 'Chromebook will shut down in 15 seconds unless connected to power.',
    appLabel: 'Power Manager',
    style: 'battery',
  },
  {
    presetLabel: 'Secret Unlock',
    title: 'Hidden Mode Unlocked',
    description: 'You unlocked Ultra Neon Mode + 9,999 bonus classroom points.',
    appLabel: 'adamx Rewards',
    style: 'achievement',
  },
  {
    presetLabel: 'Direct Ping',
    title: 'New Message from Admin',
    description: 'Hey, are you actually working on your assignment right now?',
    appLabel: 'Classroom Chat',
    style: 'message',
  },
];

function formatLimitLabel(limit: number): string {
  return limit < 0 ? 'Unlimited' : String(limit);
}

export function TrollPanelView({
  currentUserEmail,
  trollState,
  onStateUpdate,
  onTriggerLocalOverlay,
  onTriggerLocalNotification,
  onClearLocalNotifications,
  activeNotificationsCount,
  onResetLocalAll,
}: TrollPanelViewProps) {
  const [activeTab, setActiveTab] = useState<TrollTab>('dashboard');

  const normalizedSelf = currentUserEmail.trim().toLowerCase();
  const isController =
    trollState?.isController ?? normalizedSelf === TROLL_CONTROLLER_EMAIL;
  const isOwner =
    trollState?.isOwner ?? normalizedSelf === TROLL_OWNER_EMAIL;
  const canTrollAdmins =
    trollState?.canTrollAdmins ?? (isController || isOwner);
  const hasUnlimitedTrolls = isController || isOwner;

  // Target selection (Owner & Controller can target everyone/admins/viewers; regular admins can target viewers or self)
  const [targetMode, setTargetMode] = useState<TrollTargetMode>(() =>
    normalizedSelf === TROLL_CONTROLLER_EMAIL || normalizedSelf === TROLL_OWNER_EMAIL
      ? 'all_users'
      : 'all_viewers'
  );
  const [specificTargetEmail, setSpecificTargetEmail] = useState<string>('');

  // Status feedback banner for triggers / limit warnings / controller actions
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // 1. Soundboard Control State (strict opt-in defaults to false)
  const [audioOptIn, setAudioOptIn] = useState(false);
  const [volume, setVolume] = useState(70);
  const [muted, setMuted] = useState(false);
  const [soundCategory, setSoundCategory] = useState<
    'All' | TrollSoundPreset['category']
  >('All');
  const [selectedSoundId, setSelectedSoundId] = useState<string>(
    TROLL_SOUND_PRESETS[0].id
  );
  const [lastPlayedId, setLastPlayedId] = useState<string | null>(null);

  // 2. Fake Ban Screen State
  const [banConfig, setBanConfig] = useState<FakeBanConfig>(DEFAULT_BAN_CONFIG);

  // 3. Fake Lightspeed Block State
  const [lightspeedConfig, setLightspeedConfig] =
    useState<FakeLightspeedConfig>(DEFAULT_LIGHTSPEED_CONFIG);

  // 4. Fake System Update State
  const [updateConfig, setUpdateConfig] =
    useState<FakeUpdateConfig>(DEFAULT_UPDATE_CONFIG);

  // 5. Hacker Terminal Reset Token
  const [resetNonce, setResetNonce] = useState(0);

  // 6. Prank Notification State
  const [notifDraft, setNotifDraft] =
    useState<Omit<PrankNotificationItem, 'id' | 'createdAt'>>(
      DEFAULT_NOTIF_DRAFT
    );

  // Controller UI inputs (516749@bsd48.org only)
  const [defaultLimitInput, setDefaultLimitInput] = useState<string>('5');
  const [customAdminEmailInput, setCustomAdminEmailInput] = useState<string>('');
  const [customAdminLimitInput, setCustomAdminLimitInput] = useState<string>('3');
  const [perAdminDrafts, setPerAdminDrafts] = useState<Record<string, string>>(
    {}
  );

  // Master Reset Feedback
  const [justReset, setJustReset] = useState(false);

  // Sync controller draft inputs when server state arrives
  useEffect(() => {
    if (!trollState) return;
    setDefaultLimitInput(
      trollState.defaultAdminLimit < 0
        ? ''
        : String(trollState.defaultAdminLimit)
    );
    setPerAdminDrafts((prev) => {
      const next = { ...prev };
      for (const a of trollState.admins) {
        if (!(a.email in next)) {
          next[a.email] = a.limit < 0 ? '' : String(a.limit);
        }
      }
      return next;
    });
    if (!specificTargetEmail) {
      const onlineNonSelf = (trollState.onlineUsers ?? []).filter(
        (u) =>
          u.email !== normalizedSelf && (canTrollAdmins || u.role !== 'admin')
      );
      if (onlineNonSelf.length > 0) {
        setSpecificTargetEmail(onlineNonSelf[0].email);
      } else if (canTrollAdmins) {
        const firstOtherAdmin = trollState.admins.find(
          (a) => a.email !== normalizedSelf
        );
        if (firstOtherAdmin) setSpecificTargetEmail(firstOtherAdmin.email);
      }
    }
  }, [trollState, specificTargetEmail, normalizedSelf, canTrollAdmins]);

  // Ensure non-controller/non-owner cannot keep an admin-broadcast mode selected
  useEffect(() => {
    if (
      !canTrollAdmins &&
      (targetMode === 'all_users' ||
        targetMode === 'all_other_admins' ||
        targetMode === 'all_admins' ||
        targetMode === 'specific_admin')
    ) {
      setTargetMode('all_viewers');
    }
  }, [canTrollAdmins, targetMode]);

  // Sync audio engine state cleanly
  useEffect(() => {
    trollAudio.setOptedIn(audioOptIn);
  }, [audioOptIn]);

  useEffect(() => {
    trollAudio.setVolume(volume / 100);
  }, [volume]);

  useEffect(() => {
    trollAudio.setMuted(muted);
  }, [muted]);

  const showFeedback = (tone: 'ok' | 'error', text: string) => {
    setFeedback({ tone, text });
  };

  const myLimit = trollState?.myLimit ?? (hasUnlimitedTrolls ? -1 : 5);
  const myUsed = trollState?.myUsed ?? 0;
  const myRemaining =
    myLimit < 0 ? -1 : Math.max(0, myLimit - myUsed);
  const limitReached = !hasUnlimitedTrolls && myLimit >= 0 && myUsed >= myLimit;

  const effectiveTargetMode: TrollTargetMode = targetMode;
  const effectiveTargetEmail =
    effectiveTargetMode === 'specific_admin' ||
    effectiveTargetMode === 'specific_user'
      ? specificTargetEmail
      : null;

  const executeTroll = async (
    action: Exclude<TrollActionType, 'reset_remote'>,
    payload: Record<string, unknown>
  ): Promise<boolean> => {
    if (limitReached) {
      showFeedback(
        'error',
        `Troll limit reached (${myUsed}/${myLimit}). Only ${TROLL_CONTROLLER_EMAIL} can grant more trolls.`
      );
      return false;
    }

    if (
      (effectiveTargetMode === 'specific_admin' ||
        effectiveTargetMode === 'specific_user') &&
      !effectiveTargetEmail
    ) {
      showFeedback('error', 'Choose a person to target first.');
      return false;
    }

    setBusyAction(true);
    try {
      const res = await triggerTrollAction({
        action,
        targetMode: effectiveTargetMode,
        targetEmail: effectiveTargetEmail,
        payload,
      });
      onStateUpdate(res.state);

      if (effectiveTargetMode === 'self') {
        if (action === 'ban' || action === 'lightspeed' || action === 'update') {
          onTriggerLocalOverlay(action, payload);
        } else if (action === 'notification') {
          onTriggerLocalNotification(payload, false);
        } else if (action === 'notification_burst') {
          onTriggerLocalNotification(payload, true);
        } else if (action === 'sound') {
          const soundId = String(payload.soundId || selectedSoundId);
          if (audioOptIn && !muted) {
            const played = trollAudio.play(soundId);
            if (played) {
              setLastPlayedId(soundId);
              window.setTimeout(() => {
                setLastPlayedId((prev) => (prev === soundId ? null : prev));
              }, 650);
            }
          }
        }
        showFeedback(
          'ok',
          hasUnlimitedTrolls
            ? 'Prank launched locally.'
            : res.state.myLimit < 0
            ? 'Prank launched (Unlimited trolls).'
            : `Prank launched (${res.state.myUsed}/${res.state.myLimit} trolls used).`
        );
      } else {
        const label =
          effectiveTargetMode === 'all_users'
            ? 'everyone online'
            : effectiveTargetMode === 'all_viewers'
            ? 'all online users'
            : effectiveTargetMode === 'all_other_admins'
            ? 'all other connected admins'
            : effectiveTargetMode === 'all_admins'
            ? 'all connected admins'
            : effectiveTargetEmail || 'selected person';
        showFeedback(
          'ok',
          res.deliveredCount > 0
            ? `Sent live screen to ${label} (${res.deliveredCount} screen${res.deliveredCount === 1 ? '' : 's'} reached).`
            : `Triggered for ${label} (no matching user currently connected).`
        );
      }
      return true;
    } catch (err) {
      if (err instanceof TrollApiError) {
        if (err.state) onStateUpdate(err.state);
        showFeedback('error', err.message);
      } else {
        showFeedback('error', 'Could not trigger prank right now.');
      }
      return false;
    } finally {
      setBusyAction(false);
    }
  };

  const handlePlaySound = (soundId: string) => {
    setSelectedSoundId(soundId);
    if (effectiveTargetMode === 'self' && (!audioOptIn || muted)) {
      showFeedback('error', 'Enable Opt-In Audio (and unmute) to play sounds locally.');
      return;
    }
    void executeTroll('sound', { soundId });
  };

  const handleSaveDefaultLimit = async (nextLimit: number) => {
    setBusyAction(true);
    try {
      const updated = await updateTrollConfig({ defaultAdminLimit: nextLimit });
      onStateUpdate(updated);
      showFeedback(
        'ok',
        `Default admin troll limit set to ${formatLimitLabel(nextLimit)}.`
      );
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'Failed to update default limit.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleSetAdminLimit = async (email: string, limit: number | null) => {
    setBusyAction(true);
    try {
      const updated = await updateTrollConfig({
        setAdminEmail: email,
        setAdminLimit: limit,
      });
      onStateUpdate(updated);
      setPerAdminDrafts((prev) => ({
        ...prev,
        [email]:
          limit === null
            ? updated.defaultAdminLimit < 0
              ? ''
              : String(updated.defaultAdminLimit)
            : limit < 0
            ? ''
            : String(limit),
      }));
      showFeedback(
        'ok',
        limit === null
          ? `Reset ${email} to default admin limit.`
          : `Set ${email} troll limit to ${formatLimitLabel(limit)}.`
      );
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'Failed to update admin limit.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleResetUsage = async (email?: string) => {
    setBusyAction(true);
    try {
      const updated = await updateTrollConfig(
        email ? { resetUsageEmail: email } : { resetAllUsage: true }
      );
      onStateUpdate(updated);
      showFeedback(
        'ok',
        email ? `Reset troll count for ${email} to 0.` : 'Reset all admin troll counts to 0.'
      );
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'Failed to reset counts.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleRemoteResetScreens = async () => {
    setBusyAction(true);
    try {
      const res = await triggerRemoteResetAll();
      onStateUpdate(res.state);
      showFeedback(
        'ok',
        `Cleared active screens on ${res.cleared} connected session${res.cleared === 1 ? '' : 's'}.`
      );
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'Failed to remotely reset screens.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleMasterResetAll = () => {
    trollAudio.stopAll();
    setAudioOptIn(false);
    setMuted(false);
    setVolume(70);
    setLastPlayedId(null);
    setBanConfig(DEFAULT_BAN_CONFIG);
    setLightspeedConfig(DEFAULT_LIGHTSPEED_CONFIG);
    setUpdateConfig(DEFAULT_UPDATE_CONFIG);
    setNotifDraft(DEFAULT_NOTIF_DRAFT);
    setResetNonce((n) => n + 1);
    onResetLocalAll();
    setJustReset(true);
    window.setTimeout(() => setJustReset(false), 1800);
  };

  const navItems: Array<{
    id: TrollTab;
    label: string;
    shortLabel: string;
    icon: typeof LayoutGrid;
  }> = [
    { id: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutGrid },
    ...(isController
      ? [
          {
            id: 'controller' as TrollTab,
            label: 'Admin Limits',
            shortLabel: 'Limits',
            icon: SlidersHorizontal,
          },
        ]
      : []),
    { id: 'soundboard', label: 'Soundboard', shortLabel: 'Sounds', icon: Volume2 },
    { id: 'fake-ban', label: 'Fake Ban Screen', shortLabel: 'Fake Ban', icon: Ban },
    { id: 'lightspeed', label: 'Lightspeed Block', shortLabel: 'Lightspeed', icon: ShieldAlert },
    { id: 'system-update', label: 'System Update', shortLabel: 'Update', icon: Download },
    { id: 'terminal', label: 'Hacker Terminal', shortLabel: 'Terminal', icon: Terminal },
    { id: 'notifications', label: 'Notifications', shortLabel: 'Alerts', icon: Bell },
  ];

  const filteredSounds =
    soundCategory === 'All'
      ? TROLL_SOUND_PRESETS
      : TROLL_SOUND_PRESETS.filter((s) => s.category === soundCategory);

  const banMinutes = Math.floor(banConfig.durationSeconds / 60);
  const banSeconds = banConfig.durationSeconds % 60;
  const allOnlineUsers = trollState?.onlineUsers ?? [];
  const onlineOtherUsers = allOnlineUsers.filter((u) => u.email !== normalizedSelf);
  const onlineViewers = onlineOtherUsers.filter((u) => u.role !== 'admin');
  const onlineOtherAdminsCount = onlineOtherUsers.filter((u) => u.role === 'admin').length;

  // Build selectable target options for Specific Person dropdown
  const specificTargetOptions: Array<{ email: string; label: string }> = (() => {
    const map = new Map<string, string>();
    for (const u of allOnlineUsers) {
      if (u.email === normalizedSelf && !canTrollAdmins) continue;
      if (!canTrollAdmins && u.role === 'admin') continue;
      map.set(
        u.email,
        `${u.email} (${u.role === 'admin' ? 'Admin' : 'User'} · online)`
      );
    }
    if (canTrollAdmins) {
      for (const a of trollState?.admins ?? []) {
        if (!map.has(a.email)) {
          map.set(a.email, `${a.email} (Admin · ${a.online ? 'online' : 'offline'})`);
        }
      }
    }
    return Array.from(map.entries()).map(([email, label]) => ({ email, label }));
  })();

  return (
    <div className="relative h-full w-full flex flex-col bg-[#06040B] text-zinc-100 overflow-hidden select-none">
      {/* Subtle Purple Ambient Glassmorphism Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-28 -left-24 h-80 w-80 rounded-full bg-purple-700/20 blur-3xl" />
        <div className="absolute top-1/3 -right-24 h-96 w-96 rounded-full bg-fuchsia-700/15 blur-3xl" />
        <div className="absolute -bottom-28 left-1/3 h-72 w-72 rounded-full bg-violet-600/15 blur-3xl" />
      </div>

      {/* Top Glass Header Bar */}
      <header className="relative z-10 flex items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-[#0D0819]/80 backdrop-blur-xl border-b border-purple-500/20 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 to-fuchsia-600 text-white shadow-lg shadow-purple-900/50 shrink-0">
            <Ghost className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-sm sm:text-base font-bold tracking-tight text-white truncate">
                Troll Panel
              </h1>
              {isController && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-purple-500/25 border border-purple-400/45 text-purple-200 whitespace-nowrap shrink-0">
                  <Crown className="h-3 w-3" />
                  <span>Controller</span>
                </span>
              )}
              {isOwner && !isController && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-purple-500/25 border border-purple-400/45 text-purple-200 whitespace-nowrap shrink-0">
                  <Crown className="h-3 w-3" />
                  <span>Owner</span>
                </span>
              )}
            </div>
            <p className="text-[11px] text-purple-200/70 truncate">
              {isController
                ? 'Unlimited trolls · Control admin limits & troll everyone live'
                : isOwner
                ? 'Unlimited trolls · Send realistic screens to everyone & all admins live'
                : myLimit < 0
                ? `Admin-only studio · Unlimited trolls granted by ${TROLL_CONTROLLER_EMAIL}`
                : `Admin-only studio · ${myRemaining} of ${myLimit} trolls left (limit set by ${TROLL_CONTROLLER_EMAIL})`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Quota Counter Chip */}
          <div
            className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono tabular-nums border whitespace-nowrap shrink-0 ${
              hasUnlimitedTrolls
                ? 'bg-purple-500/20 border-purple-400/45 text-purple-100'
                : limitReached
                ? 'bg-rose-500/20 border-rose-400/45 text-rose-200'
                : 'bg-white/5 border-purple-500/25 text-purple-200'
            }`}
          >
            {hasUnlimitedTrolls ? (
              <>
                <Crown className="h-3.5 w-3.5 text-purple-300" />
                <span>Unlimited</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5 text-purple-300" />
                <span>
                  {myLimit < 0
                    ? `${myUsed} used · ∞`
                    : `${myUsed} / ${myLimit} used`}
                </span>
              </>
            )}
          </div>

          {/* Master RESET ALL Button */}
          <button
            type="button"
            onClick={handleMasterResetAll}
            className="adamx-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-600/90 hover:bg-rose-500 text-white border border-rose-400/40 shadow-lg shadow-rose-950/50 whitespace-nowrap shrink-0"
          >
            {justReset ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            <span>{justReset ? 'All Reset' : 'RESET ALL'}</span>
          </button>
        </div>
      </header>

      {/* Live Target Selector Bar (All Admins can target viewers; Owner & Controller can target everyone & admins) */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-2 bg-[#140B29]/90 backdrop-blur-xl border-b border-purple-500/25 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-purple-200">
            <Radio className="h-3.5 w-3.5 text-fuchsia-400" />
            <span>Target:</span>
          </span>
          {(canTrollAdmins
            ? ([
                { id: 'all_users', label: `Everyone Online (${onlineOtherUsers.length})` },
                { id: 'all_viewers', label: `All Users (${onlineViewers.length})` },
                { id: 'all_other_admins', label: `Other Admins (${onlineOtherAdminsCount})` },
                { id: 'specific_user', label: 'Specific Person' },
                { id: 'self', label: 'Self Preview' },
              ] as const)
            : ([
                { id: 'all_viewers', label: `All Users (${onlineViewers.length})` },
                { id: 'specific_user', label: 'Specific Person' },
                { id: 'self', label: 'Self Preview' },
              ] as const)
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTargetMode(opt.id)}
              className={`adamx-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                targetMode === opt.id
                  ? 'bg-purple-600 border-purple-400/60 text-white shadow-sm shadow-purple-900/50'
                  : 'bg-black/35 border-purple-500/25 text-zinc-300 hover:text-white hover:border-purple-400/45'
              }`}
            >
              {opt.label}
            </button>
          ))}

          {(targetMode === 'specific_user' || targetMode === 'specific_admin') && (
            <select
              value={specificTargetEmail}
              onChange={(e) => setSpecificTargetEmail(e.target.value)}
              aria-label="Choose specific target"
              className="rounded-lg bg-black/55 border border-purple-400/40 px-2.5 py-1 text-[11px] font-mono text-purple-100 focus:outline-none focus:border-purple-300 max-w-[260px]"
            >
              {specificTargetOptions.length === 0 ? (
                <option value="">No other users online</option>
              ) : (
                specificTargetOptions.map((item) => (
                  <option key={item.email} value={item.email}>
                    {item.label}
                  </option>
                ))
              )}
            </select>
          )}
        </div>

        {canTrollAdmins && (
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleRemoteResetScreens()}
            className="adamx-btn px-3 py-1 rounded-lg text-[11px] font-semibold bg-white/10 hover:bg-rose-500/25 border border-purple-400/30 hover:border-rose-400/45 text-purple-100 hover:text-rose-100 whitespace-nowrap shrink-0"
          >
            Clear All Screens
          </button>
        )}
      </div>

      {/* Mobile / Compact Chromebook Top Navigation Strip */}
      <nav
        aria-label="Troll Panel Sections"
        className="relative z-10 md:hidden no-scrollbar flex items-center gap-1.5 px-3 py-2 bg-[#0A0614]/85 backdrop-blur-xl border-b border-purple-500/15 overflow-x-auto shrink-0"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`adamx-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                active
                  ? 'bg-purple-600/30 border-purple-400/50 text-white'
                  : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Workspace Body: Inner Glass Sidebar + Scrollable Content */}
      <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
        {/* Inner Sidebar Navigation (Desktop & Chromebook) */}
        <aside className="hidden md:flex flex-col w-56 lg:w-60 shrink-0 bg-[#0B0716]/75 backdrop-blur-xl border-r border-purple-500/20 p-3 justify-between">
          <div className="space-y-1">
            <div className="px-2.5 pb-2 pt-1 text-[11px] font-mono text-purple-300/60">
              Admin Prank Modules
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all duration-200 text-left ${
                    active
                      ? 'bg-purple-600/25 text-white border border-purple-400/40 shadow-md shadow-purple-950/50'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-purple-300' : 'text-zinc-500'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-[#130C24]/80 border border-purple-500/20 p-3 space-y-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Your Trolls</span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  hasUnlimitedTrolls
                    ? 'text-purple-200'
                    : limitReached
                    ? 'text-rose-300'
                    : 'text-emerald-300'
                }`}
              >
                {hasUnlimitedTrolls
                  ? 'Unlimited'
                  : myLimit < 0
                  ? `${myUsed} / ∞`
                  : `${myUsed} / ${myLimit}`}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Active Alerts</span>
              <span className="font-mono tabular-nums font-semibold text-purple-200">
                {activeNotificationsCount}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Opt-In Sound</span>
              <span
                className={`font-mono font-semibold ${
                  audioOptIn ? 'text-emerald-300' : 'text-zinc-500'
                }`}
              >
                {audioOptIn ? (muted ? 'Muted' : `${volume}%`) : 'Off'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleMasterResetAll}
              className="adamx-btn w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-400/40 text-zinc-200 hover:text-rose-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Everything</span>
            </button>
          </div>
        </aside>

        {/* Scrollable Stage */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 lg:p-8 select-text">
          <div key={activeTab} className="adamx-view-enter max-w-5xl mx-auto space-y-5">
            {/* Inline Feedback / Limit Reached Banner */}
            {limitReached && (
              <div className="rounded-2xl bg-rose-950/55 border border-rose-500/40 px-4 py-3 text-xs sm:text-sm text-rose-100 flex items-center justify-between gap-3">
                <span>
                  You have reached your troll limit (
                  <strong className="font-mono tabular-nums">
                    {myUsed}/{myLimit}
                  </strong>
                  ). Ask <strong className="font-mono">{TROLL_CONTROLLER_EMAIL}</strong> to raise or reset your limit.
                </span>
              </div>
            )}

            {feedback && (
              <div
                className={`rounded-xl px-4 py-2.5 text-xs flex items-center justify-between gap-3 border ${
                  feedback.tone === 'error'
                    ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                    : 'bg-purple-950/60 border-purple-400/40 text-purple-100'
                }`}
              >
                <span>{feedback.text}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="text-[11px] font-mono opacity-75 hover:opacity-100 shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* ==================== DASHBOARD (ALL 6 FEATURES) ==================== */}
            {activeTab === 'dashboard' && (
              <>
                <div className="rounded-2xl bg-[#130D24]/70 backdrop-blur-xl border border-purple-500/25 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl shadow-purple-950/30">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 text-xs font-mono text-purple-300">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {isController
                          ? 'Troll Controller Active · All 6 Modules Unlocked'
                          : 'Admin-Only Prank Studio · 6 Interactive Modules'}
                      </span>
                    </div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                      Prank Control Center
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-300 max-w-xl leading-relaxed">
                      {isController
                        ? 'You control how many trolls each admin gets and can broadcast any prank live to all connected admins at once.'
                        : `Launch harmless local prank screens and effects within the troll limit set by ${TROLL_CONTROLLER_EMAIL}.`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isController && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('controller')}
                        className="adamx-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-fuchsia-600/90 hover:bg-fuchsia-500 text-white whitespace-nowrap"
                      >
                        <Users className="h-3.5 w-3.5" />
                        <span>Manage Admin Limits</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyAction || limitReached}
                      onClick={() => void executeTroll('ban', { ...banConfig })}
                      className="adamx-btn px-3.5 py-2 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-500 disabled:opacity-45 text-white shadow-lg shadow-purple-900/40 whitespace-nowrap"
                    >
                      {isController && targetMode !== 'self'
                        ? 'Send Fake Ban'
                        : 'Quick Fake Ban'}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction || limitReached}
                      onClick={() =>
                        void executeTroll('notification', { ...notifDraft })
                      }
                      className="adamx-btn px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 disabled:opacity-45 border border-purple-400/30 text-purple-100 whitespace-nowrap"
                    >
                      Send Test Alert
                    </button>
                  </div>
                </div>

                {/* 6 Interactive Feature Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {/* Card 1: Soundboard Control */}
                  <div
                    onMouseMove={handleSpotlightMove}
                    className="adamx-card adamx-spotlight rounded-2xl bg-[#120B22]/75 backdrop-blur-xl border border-purple-500/25 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/20 border border-purple-400/35 text-purple-300">
                          <Volume2 className="h-5 w-5" />
                        </div>
                        <span className="font-mono text-[11px] text-purple-200/80">
                          {audioOptIn ? (muted ? 'Muted' : `${volume}% Vol`) : 'Opt-In Required'}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-white">
                        1. Soundboard Control
                      </h3>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        Built-in Web Audio prank effects with volume control, mute switch, and strict user opt-in protection.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveTab('soundboard')}
                        className="adamx-btn flex-1 px-3 py-2 rounded-xl text-xs font-semibold bg-purple-600/85 hover:bg-purple-500 text-white whitespace-nowrap"
                      >
                        Open Controls
                      </button>
                      <button
                        type="button"
                        onClick={() => setAudioOptIn((v) => !v)}
                        className="adamx-btn px-3 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 whitespace-nowrap"
                      >
                        {audioOptIn ? 'Opt Out' : 'Opt In'}
                      </button>
                    </div>
                  </div>

                  {/* Card 2: Fake Ban Screen */}
                  <div
                    onMouseMove={handleSpotlightMove}
                    className="adamx-card adamx-spotlight rounded-2xl bg-[#120B22]/75 backdrop-blur-xl border border-purple-500/25 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-300">
                          <Ban className="h-5 w-5" />
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                          {banMinutes}m {banSeconds}s timer
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-white">
                        2. Fake Ban Screen
                      </h3>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        Realistic full-screen account suspension with live countdown timer, custom reason, and appeal form.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyAction || limitReached}
                        onClick={() => void executeTroll('ban', { ...banConfig })}
                        className="adamx-btn flex-1 px-3 py-2 rounded-xl text-xs font-semibold bg-purple-600/85 hover:bg-purple-500 disabled:opacity-45 text-white whitespace-nowrap"
                      >
                        Send Suspension
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('fake-ban')}
                        className="adamx-btn px-3 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 whitespace-nowrap"
                      >
                        Customize
                      </button>
                    </div>
                  </div>

                  {/* Card 3: Fake Lightspeed Block */}
                  <div
                    onMouseMove={handleSpotlightMove}
                    className="adamx-card adamx-spotlight rounded-2xl bg-[#120B22]/75 backdrop-blur-xl border border-purple-500/25 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-400/35 text-sky-300">
                          <ShieldAlert className="h-5 w-5" />
                        </div>
                        <span className="font-mono text-[11px] text-zinc-400">
                          Lightspeed Filter
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-white">
                        3. Lightspeed Block
                      </h3>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        Authentic Lightspeed Relay filter block page with custom URL, category, reference ID, and review form.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyAction || limitReached}
                        onClick={() =>
                          void executeTroll('lightspeed', { ...lightspeedConfig })
                        }
                        className="adamx-btn flex-1 px-3 py-2 rounded-xl text-xs font-semibold bg-purple-600/85 hover:bg-purple-500 disabled:opacity-45 text-white whitespace-nowrap"
                      >
                        Send Block
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('lightspeed')}
                        className="adamx-btn px-3 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 whitespace-nowrap"
                      >
                        Customize
                      </button>
                    </div>
                  </div>

                  {/* Card 4: Fake System Update */}
                  <div
                    onMouseMove={handleSpotlightMove}
                    className="adamx-card adamx-spotlight rounded-2xl bg-[#120B22]/75 backdrop-blur-xl border border-purple-500/25 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-fuchsia-500/15 border border-fuchsia-400/35 text-fuchsia-300">
                          <Download className="h-5 w-5" />
                        </div>
                        <span className="font-mono text-[11px] text-zinc-400">
                          {updateConfig.style === 'chromeos' ? 'ChromeOS' : 'Windows'} · 0–100%
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-white">
                        4. System Update
                      </h3>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        Full-screen ChromeOS or Windows OS update with realistic staging, progress pauses, and auto-restart finish.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyAction || limitReached}
                        onClick={() =>
                          void executeTroll('update', { ...updateConfig })
                        }
                        className="adamx-btn flex-1 px-3 py-2 rounded-xl text-xs font-semibold bg-purple-600/85 hover:bg-purple-500 disabled:opacity-45 text-white whitespace-nowrap"
                      >
                        Start Update
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('system-update')}
                        className="adamx-btn px-3 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 whitespace-nowrap"
                      >
                        Customize
                      </button>
                    </div>
                  </div>

                  {/* Card 5: Fake Hacker Terminal */}
                  <div
                    onMouseMove={handleSpotlightMove}
                    className="adamx-card adamx-spotlight rounded-2xl bg-[#120B22]/75 backdrop-blur-xl border border-purple-500/25 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">
                          <Terminal className="h-5 w-5" />
                        </div>
                        <span className="font-mono text-[11px] text-zinc-400">
                          Live Typing
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-white">
                        5. Fake Hacker Terminal
                      </h3>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        Animated typing console with fictional movie-style commands, auto-stream mode, and clear terminal action.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveTab('terminal')}
                        className="adamx-btn flex-1 px-3 py-2 rounded-xl text-xs font-semibold bg-purple-600/85 hover:bg-purple-500 text-white whitespace-nowrap"
                      >
                        Open Terminal
                      </button>
                    </div>
                  </div>

                  {/* Card 6: Prank Notification Generator */}
                  <div
                    onMouseMove={handleSpotlightMove}
                    className="adamx-card adamx-spotlight rounded-2xl bg-[#120B22]/75 backdrop-blur-xl border border-purple-500/25 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-300">
                          <Bell className="h-5 w-5" />
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                          {activeNotificationsCount} active
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-white">
                        6. Prank Notifications
                      </h3>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        Craft realistic custom notifications with 5 styles, live preview card, and instant toast stack triggers.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyAction || limitReached}
                        onClick={() =>
                          void executeTroll('notification', { ...notifDraft })
                        }
                        className="adamx-btn flex-1 px-3 py-2 rounded-xl text-xs font-semibold bg-purple-600/85 hover:bg-purple-500 disabled:opacity-45 text-white whitespace-nowrap"
                      >
                        Trigger Toast
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('notifications')}
                        className="adamx-btn px-3 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 whitespace-nowrap"
                      >
                        Builder
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* ==================== 516749@bsd48.org ADMIN LIMITS CONTROLLER ==================== */}
            {activeTab === 'controller' && isController && (
              <section className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-mono text-purple-300 mb-1">
                      <Crown className="h-3.5 w-3.5" />
                      <span>Exclusive to {TROLL_CONTROLLER_EMAIL}</span>
                    </div>
                    <h2 className="font-display text-2xl font-bold text-white">
                      Admin Troll Limits &amp; Controls
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-300 mt-1">
                      Choose how many times admins can troll, set per-admin custom limits, reset usage counts, or target any admin live.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleResetUsage()}
                    className="adamx-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 border border-purple-400/35 text-purple-100 whitespace-nowrap self-start sm:self-auto"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset All Counts to 0</span>
                  </button>
                </div>

                {/* Default Admin Troll Limit Card */}
                <div className="rounded-2xl bg-[#130D24]/80 backdrop-blur-xl border border-purple-500/25 p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Default Limit for All Admins
                      </h3>
                      <p className="text-xs text-zinc-400">
                        Applies to every admin who does not have a custom override below. Currently:{' '}
                        <strong className="font-mono text-purple-200">
                          {formatLimitLabel(trollState?.defaultAdminLimit ?? 5)}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { label: '0 (Locked)', val: 0 },
                      { label: '1 Troll', val: 1 },
                      { label: '3 Trolls', val: 3 },
                      { label: '5 Trolls', val: 5 },
                      { label: '10 Trolls', val: 10 },
                      { label: 'Unlimited', val: -1 },
                    ].map((preset) => {
                      const active = (trollState?.defaultAdminLimit ?? 5) === preset.val;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleSaveDefaultLimit(preset.val)}
                          className={`adamx-btn px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                            active
                              ? 'bg-purple-600 border-purple-400/60 text-white'
                              : 'bg-black/40 border-purple-500/25 text-zinc-200 hover:border-purple-400/50'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={defaultLimitInput}
                      onChange={(e) => setDefaultLimitInput(e.target.value)}
                      placeholder="Custom number (0-999)"
                      className="w-52 rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2 text-xs font-mono tabular-nums text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-400"
                    />
                    <button
                      type="button"
                      disabled={busyAction || defaultLimitInput.trim() === ''}
                      onClick={() =>
                        void handleSaveDefaultLimit(
                          Math.max(0, Math.min(999, Number(defaultLimitInput) || 0))
                        )
                      }
                      className="adamx-btn px-4 py-2 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-500 disabled:opacity-45 text-white whitespace-nowrap"
                    >
                      Save Default Limit
                    </button>
                  </div>
                </div>

                {/* Per-Admin Custom Limits Table */}
                <div className="rounded-2xl bg-[#130D24]/80 backdrop-blur-xl border border-purple-500/25 p-5 space-y-4">
                  <h3 className="font-display text-base font-bold text-white">
                    Per-Admin Limits &amp; Live Usage
                  </h3>

                  <div className="divide-y divide-purple-500/15">
                    {(trollState?.admins ?? []).map((admin) => (
                      <div
                        key={admin.email}
                        className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs sm:text-sm font-semibold text-white truncate">
                              {admin.email}
                            </span>
                            {admin.isController && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-purple-500/25 text-purple-200 border border-purple-400/40">
                                Controller · Unlimited
                              </span>
                            )}
                            {admin.isOwner && !admin.isController && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/40">
                                Owner · Unlimited
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-mono ${
                                admin.online ? 'text-emerald-300' : 'text-zinc-500'
                              }`}
                            >
                              {admin.online ? 'Online' : 'Offline'}
                            </span>
                          </div>
                          <div className="text-xs text-zinc-400 font-mono tabular-nums">
                            Used: <strong className="text-zinc-200">{admin.used}</strong> · Limit:{' '}
                            <strong className="text-purple-200">
                              {formatLimitLabel(admin.limit)}
                            </strong>
                            {admin.hasCustomLimit && (
                              <span className="text-purple-300/80"> (custom)</span>
                            )}
                          </div>
                        </div>

                        {!admin.isController && (
                          <div className="flex flex-wrap items-center gap-2">
                            {!admin.isOwner && (
                              <>
                                <input
                                  type="number"
                                  min={0}
                                  max={999}
                                  value={perAdminDrafts[admin.email] ?? ''}
                                  onChange={(e) =>
                                    setPerAdminDrafts((prev) => ({
                                      ...prev,
                                      [admin.email]: e.target.value,
                                    }))
                                  }
                                  placeholder="Limit"
                                  className="w-20 rounded-lg bg-black/45 border border-purple-500/25 px-2.5 py-1.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-purple-400"
                                />
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() =>
                                    void handleSetAdminLimit(
                                      admin.email,
                                      Math.max(
                                        0,
                                        Math.min(
                                          999,
                                          Number(perAdminDrafts[admin.email]) || 0
                                        )
                                      )
                                    )
                                  }
                                  className="adamx-btn px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-purple-600 hover:bg-purple-500 text-white whitespace-nowrap"
                                >
                                  Set
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void handleSetAdminLimit(admin.email, -1)}
                                  className="adamx-btn px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 whitespace-nowrap"
                                >
                                  Unlimited
                                </button>
                                {admin.hasCustomLimit && (
                                  <button
                                    type="button"
                                    disabled={busyAction}
                                    onClick={() => void handleSetAdminLimit(admin.email, null)}
                                    className="adamx-btn px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 whitespace-nowrap"
                                  >
                                    Use Default
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void handleResetUsage(admin.email)}
                                  className="adamx-btn px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 whitespace-nowrap"
                                >
                                  Reset Used
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setTargetMode('specific_user');
                                setSpecificTargetEmail(admin.email);
                                setActiveTab('dashboard');
                              }}
                              className="adamx-btn px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-fuchsia-600/30 hover:bg-fuchsia-600/50 border border-fuchsia-400/40 text-fuchsia-100 whitespace-nowrap"
                            >
                              Troll Now
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Add Custom Admin Limit by Email */}
                  <div className="pt-3 border-t border-purple-500/15 flex flex-wrap items-center gap-2">
                    <input
                      type="email"
                      value={customAdminEmailInput}
                      onChange={(e) => setCustomAdminEmailInput(e.target.value)}
                      placeholder="Set limit for another admin email..."
                      className="flex-1 min-w-[200px] rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-400"
                    />
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={customAdminLimitInput}
                      onChange={(e) => setCustomAdminLimitInput(e.target.value)}
                      className="w-24 rounded-xl bg-black/45 border border-purple-500/25 px-3 py-2 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-purple-400"
                    />
                    <button
                      type="button"
                      disabled={busyAction || !customAdminEmailInput.trim()}
                      onClick={() => {
                        const email = customAdminEmailInput.trim().toLowerCase();
                        const lim = Math.max(
                          0,
                          Math.min(999, Number(customAdminLimitInput) || 0)
                        );
                        setCustomAdminEmailInput('');
                        void handleSetAdminLimit(email, lim);
                      }}
                      className="adamx-btn px-4 py-2 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-500 disabled:opacity-45 text-white whitespace-nowrap"
                    >
                      Add Limit
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* ==================== 1. SOUNDBOARD CONTROL ==================== */}
            {activeTab === 'soundboard' && (
              <section className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-white">
                      Soundboard Control
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-300 mt-1">
                      Local synthesized audio engine. Sounds only play for users who have explicitly opted in.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => trollAudio.stopAll()}
                    className="adamx-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 whitespace-nowrap self-start sm:self-auto"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>Stop All Audio</span>
                  </button>
                </div>

                {/* Opt-In + Volume + Mute Glass Bar */}
                <div className="rounded-2xl bg-[#130D24]/80 backdrop-blur-xl border border-purple-500/25 p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-purple-500/15">
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-white">
                        User Audio Opt-In
                      </div>
                      <p className="text-xs text-zinc-400">
                        Required before any soundboard effect (local or broadcast) plays on this device.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={audioOptIn}
                      onClick={() => setAudioOptIn((v) => !v)}
                      className={`adamx-btn inline-flex items-center gap-2.5 px-4 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                        audioOptIn
                          ? 'bg-purple-600 border-purple-400/60 text-white'
                          : 'bg-black/40 border-zinc-700 text-zinc-300 hover:border-purple-400/40'
                      }`}
                    >
                      <span>{audioOptIn ? 'Opted In (Audio Enabled)' : 'Enable Opt-In Audio'}</span>
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setMuted((m) => !m)}
                      className={`adamx-btn inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 ${
                        muted
                          ? 'bg-rose-500/20 border-rose-400/45 text-rose-200'
                          : 'bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10'
                      }`}
                    >
                      {muted ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4 text-purple-300" />
                      )}
                      <span>{muted ? 'Unmute' : 'Mute'}</span>
                    </button>

                    <div className="flex-1 flex items-center gap-3">
                      <label
                        htmlFor="troll-volume"
                        className="text-xs font-medium text-zinc-300 whitespace-nowrap"
                      >
                        Volume
                      </label>
                      <input
                        id="troll-volume"
                        type="range"
                        min={0}
                        max={100}
                        value={volume}
                        onChange={(e) => {
                          setVolume(Number(e.target.value));
                          if (muted && Number(e.target.value) > 0) setMuted(false);
                        }}
                        className="flex-1 accent-purple-500 cursor-pointer"
                      />
                      <span className="font-mono tabular-nums text-xs text-purple-200 w-10 text-right">
                        {muted ? '0%' : `${volume}%`}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={
                        busyAction ||
                        limitReached ||
                        (effectiveTargetMode === 'self' && (!audioOptIn || muted))
                      }
                      onClick={() => handlePlaySound(selectedSoundId)}
                      className="adamx-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white whitespace-nowrap shrink-0"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>
                        {effectiveTargetMode === 'self'
                          ? 'Play Selected'
                          : 'Send Sound'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Category Filter */}
                <div className="flex flex-wrap items-center gap-2">
                  {(['All', 'Classic', 'Alerts', 'Comedy', 'System'] as const).map(
                    (cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSoundCategory(cat)}
                        className={`adamx-btn px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                          soundCategory === cat
                            ? 'bg-purple-600/30 border-purple-400/50 text-white'
                            : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {cat}
                      </button>
                    )
                  )}
                </div>

                {/* Sound Selection Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredSounds.map((sound) => {
                    const selected = selectedSoundId === sound.id;
                    const playing = lastPlayedId === sound.id;
                    return (
                      <button
                        key={sound.id}
                        type="button"
                        disabled={busyAction || limitReached}
                        onClick={() => handlePlaySound(sound.id)}
                        className={`adamx-card text-left rounded-2xl p-4 border backdrop-blur-xl transition-all disabled:opacity-45 ${
                          playing
                            ? 'bg-purple-600/35 border-purple-300/70 shadow-lg shadow-purple-700/30'
                            : selected
                            ? 'bg-[#1A1030]/90 border-purple-400/55'
                            : 'bg-[#120B22]/70 border-purple-500/20 hover:border-purple-400/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-semibold text-white truncate">
                            {sound.label}
                          </span>
                          <span className="font-mono text-[11px] text-purple-300/80 shrink-0">
                            {sound.durationLabel}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-400 line-clamp-1">
                          {sound.description}
                        </p>
                        <div className="mt-3 flex items-center justify-between text-[11px]">
                          <span className="font-mono text-zinc-500">
                            {sound.category}
                          </span>
                          <span
                            className={`font-medium ${
                              effectiveTargetMode === 'self' && !audioOptIn
                                ? 'text-zinc-500'
                                : playing
                                ? 'text-purple-200'
                                : 'text-purple-300'
                            }`}
                          >
                            {effectiveTargetMode !== 'self'
                              ? 'Send to target'
                              : !audioOptIn
                              ? 'Opt in to play'
                              : playing
                              ? 'Playing...'
                              : 'Click to play'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ==================== 2. FAKE BAN SCREEN ==================== */}
            {activeTab === 'fake-ban' && (
              <section className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-white">
                      Fake Ban Screen
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-300 mt-1">
                      Customize the suspension reason, live countdown timer, and moderator warning. Includes a clear Reveal Prank button.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction || limitReached}
                    onClick={() => void executeTroll('ban', { ...banConfig })}
                    className="adamx-btn inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-500 disabled:opacity-45 text-white shadow-lg shadow-purple-900/40 whitespace-nowrap self-start sm:self-auto"
                  >
                    <Ban className="h-4 w-4" />
                    <span>
                      {effectiveTargetMode === 'self'
                        ? 'Launch Fake Ban Screen'
                        : 'Send Fake Ban to Target'}
                    </span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-zinc-400 mr-1">Presets:</span>
                  {BAN_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setBanConfig((prev) => ({
                          ...prev,
                          reason: preset.reason,
                          warningMessage: preset.warning,
                          durationSeconds: preset.seconds,
                        }))
                      }
                      className="adamx-btn px-3 py-1.5 rounded-xl text-xs font-medium bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/30 text-purple-200"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="rounded-2xl bg-[#130D24]/80 backdrop-blur-xl border border-purple-500/25 p-5 sm:p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Ban Reason
                      </label>
                      <input
                        type="text"
                        value={banConfig.reason}
                        onChange={(e) =>
                          setBanConfig((prev) => ({ ...prev, reason: e.target.value }))
                        }
                        className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-400"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Case ID
                      </label>
                      <input
                        type="text"
                        value={banConfig.caseId}
                        onChange={(e) =>
                          setBanConfig((prev) => ({ ...prev, caseId: e.target.value }))
                        }
                        className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-400"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-300">
                      Warning Message
                    </label>
                    <textarea
                      rows={3}
                      value={banConfig.warningMessage}
                      onChange={(e) =>
                        setBanConfig((prev) => ({
                          ...prev,
                          warningMessage: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-400 resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Minutes
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={999}
                        value={banMinutes}
                        onChange={(e) => {
                          const mins = Math.max(0, Math.min(999, Number(e.target.value) || 0));
                          setBanConfig((prev) => ({
                            ...prev,
                            durationSeconds: mins * 60 + (prev.durationSeconds % 60),
                          }));
                        }}
                        className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-purple-400"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Seconds
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={59}
                        value={banSeconds}
                        onChange={(e) => {
                          const secs = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                          setBanConfig((prev) => ({
                            ...prev,
                            durationSeconds:
                              Math.floor(prev.durationSeconds / 60) * 60 + secs,
                          }));
                        }}
                        className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-purple-400"
                      />
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* ==================== 3. FAKE LIGHTSPEED BLOCK ==================== */}
            {activeTab === 'lightspeed' && (
              <section className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-white">
                      Fake Lightspeed Block
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-300 mt-1">
                      100% locally simulated classroom web filter page with zero external requests and an instant Reveal Prank button.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction || limitReached}
                    onClick={() =>
                      void executeTroll('lightspeed', { ...lightspeedConfig })
                    }
                    className="adamx-btn inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-500 disabled:opacity-45 text-white shadow-lg shadow-purple-900/40 whitespace-nowrap self-start sm:self-auto"
                  >
                    <ShieldAlert className="h-4 w-4" />
                    <span>
                      {effectiveTargetMode === 'self'
                        ? 'Launch Fake Block Screen'
                        : 'Send Lightspeed Block'}
                    </span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-zinc-400 mr-1">Presets:</span>
                  {LIGHTSPEED_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setLightspeedConfig((prev) => ({
                          ...prev,
                          blockedUrl: preset.url,
                          category: preset.category,
                          organizationName: preset.org,
                        }))
                      }
                      className="adamx-btn px-3 py-1.5 rounded-xl text-xs font-medium bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/30 text-purple-200"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="rounded-2xl bg-[#130D24]/80 backdrop-blur-xl border border-purple-500/25 p-5 sm:p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Simulated Blocked URL
                      </label>
                      <input
                        type="text"
                        value={lightspeedConfig.blockedUrl}
                        onChange={(e) =>
                          setLightspeedConfig((prev) => ({
                            ...prev,
                            blockedUrl: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-purple-400"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Filter Category
                      </label>
                      <input
                        type="text"
                        value={lightspeedConfig.category}
                        onChange={(e) =>
                          setLightspeedConfig((prev) => ({
                            ...prev,
                            category: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-400"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-300">
                      Organization / Header Title
                    </label>
                    <input
                      type="text"
                      value={lightspeedConfig.organizationName}
                      onChange={(e) =>
                        setLightspeedConfig((prev) => ({
                          ...prev,
                          organizationName: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-400"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-300">
                      Policy Message
                    </label>
                    <textarea
                      rows={3}
                      value={lightspeedConfig.policyNote}
                      onChange={(e) =>
                        setLightspeedConfig((prev) => ({
                          ...prev,
                          policyNote: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-400 resize-none"
                    />
                  </div>
                </div>
              </section>
            )}

            {/* ==================== 4. FAKE SYSTEM UPDATE ==================== */}
            {activeTab === 'system-update' && (
              <section className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-white">
                      Fake System Update
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-300 mt-1">
                      Full-screen simulated OS update with smooth 0–100% progress bar, custom messages, pause, and restart.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction || limitReached}
                    onClick={() => void executeTroll('update', { ...updateConfig })}
                    className="adamx-btn inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-500 disabled:opacity-45 text-white shadow-lg shadow-purple-900/40 whitespace-nowrap self-start sm:self-auto"
                  >
                    <Download className="h-4 w-4" />
                    <span>
                      {effectiveTargetMode === 'self'
                        ? 'Launch Update Screen'
                        : 'Send System Update'}
                    </span>
                  </button>
                </div>

                <div className="rounded-2xl bg-[#130D24]/80 backdrop-blur-xl border border-purple-500/25 p-5 sm:p-6 space-y-5">
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-zinc-300 block">
                      Update Screen Style
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: 'chromeos', label: 'ChromeOS Dark Update' },
                          { id: 'windows', label: 'Windows Blue Update' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setUpdateConfig((prev) => ({
                              ...prev,
                              style: opt.id,
                              headline:
                                opt.id === 'chromeos'
                                  ? 'Updating your Chromebook'
                                  : 'Working on updates',
                              subMessage:
                                opt.id === 'chromeos'
                                  ? "Please keep your device plugged in and don't close the lid."
                                  : "Don't turn off your PC. This will take a while.",
                            }))
                          }
                          className={`adamx-btn px-4 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            updateConfig.style === opt.id
                              ? 'bg-purple-600/35 border-purple-400/60 text-white'
                              : 'bg-black/40 border-white/10 text-zinc-300 hover:border-purple-400/35'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Update Headline
                      </label>
                      <input
                        type="text"
                        value={updateConfig.headline}
                        onChange={(e) =>
                          setUpdateConfig((prev) => ({
                            ...prev,
                            headline: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-400"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Status Message
                      </label>
                      <input
                        type="text"
                        value={updateConfig.subMessage}
                        onChange={(e) =>
                          setUpdateConfig((prev) => ({
                            ...prev,
                            subMessage: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-400"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="update-speed" className="font-medium text-zinc-300">
                        0% to 100% Duration
                      </label>
                      <span className="font-mono tabular-nums text-purple-200">
                        {updateConfig.speedSeconds} seconds
                      </span>
                    </div>
                    <input
                      id="update-speed"
                      type="range"
                      min={8}
                      max={120}
                      value={updateConfig.speedSeconds}
                      onChange={(e) =>
                        setUpdateConfig((prev) => ({
                          ...prev,
                          speedSeconds: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-purple-500 cursor-pointer"
                    />
                  </div>
                </div>
              </section>
            )}

            {/* ==================== 5. FAKE HACKER TERMINAL ==================== */}
            {activeTab === 'terminal' && (
              <section className="space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">
                    Fake Hacker Terminal
                  </h2>
                  <p className="text-xs sm:text-sm text-zinc-300 mt-1">
                    Animated typing console with fictional commands, Auto Stream feed, fullscreen mode, and Clear Terminal button.
                  </p>
                </div>
                <TrollTerminal resetNonce={resetNonce} />
              </section>
            )}

            {/* ==================== 6. PRANK NOTIFICATION GENERATOR ==================== */}
            {activeTab === 'notifications' && (
              <section className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-white">
                      Prank Notification Generator
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-300 mt-1">
                      Build custom notifications with live preview before displaying them on screen.
                    </p>
                  </div>
                  {activeNotificationsCount > 0 && (
                    <button
                      type="button"
                      onClick={onClearLocalNotifications}
                      className="adamx-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-400/40 text-zinc-200 whitespace-nowrap self-start sm:self-auto"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear Active ({activeNotificationsCount})</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-zinc-400 mr-1">Presets:</span>
                  {NOTIFICATION_PRESETS.map((preset) => (
                    <button
                      key={preset.presetLabel}
                      type="button"
                      onClick={() =>
                        setNotifDraft({
                          title: preset.title,
                          description: preset.description,
                          appLabel: preset.appLabel,
                          style: preset.style,
                        })
                      }
                      className="adamx-btn px-3 py-1.5 rounded-xl text-xs font-medium bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/30 text-purple-200"
                    >
                      {preset.presetLabel}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
                  <div className="lg:col-span-3 rounded-2xl bg-[#130D24]/80 backdrop-blur-xl border border-purple-500/25 p-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Notification Title
                        </label>
                        <input
                          type="text"
                          value={notifDraft.title}
                          onChange={(e) =>
                            setNotifDraft((prev) => ({ ...prev, title: e.target.value }))
                          }
                          className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-400"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          App / Source Label
                        </label>
                        <input
                          type="text"
                          value={notifDraft.appLabel}
                          onChange={(e) =>
                            setNotifDraft((prev) => ({
                              ...prev,
                              appLabel: e.target.value,
                            }))
                          }
                          className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-400"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Description
                      </label>
                      <textarea
                        rows={3}
                        value={notifDraft.description}
                        onChange={(e) =>
                          setNotifDraft((prev) => ({
                            ...prev,
                            description: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl bg-black/45 border border-purple-500/25 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-400 resize-none"
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="text-xs font-medium text-zinc-300 block">
                        Notification Style
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {NOTIFICATION_STYLES.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() =>
                              setNotifDraft((prev) => ({ ...prev, style: st.id }))
                            }
                            className={`adamx-btn px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                              notifDraft.style === st.id
                                ? 'bg-purple-600/35 border-purple-400/60 text-white'
                                : 'bg-black/40 border-white/10 text-zinc-300 hover:border-purple-400/35'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 pt-2">
                      <button
                        type="button"
                        disabled={busyAction || limitReached}
                        onClick={() =>
                          void executeTroll('notification', { ...notifDraft })
                        }
                        className="adamx-btn inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-500 disabled:opacity-45 text-white shadow-lg shadow-purple-900/40 whitespace-nowrap"
                      >
                        <Bell className="h-3.5 w-3.5" />
                        <span>
                          {effectiveTargetMode === 'self'
                            ? 'Display Notification'
                            : 'Send Notification'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction || limitReached}
                        onClick={() =>
                          void executeTroll('notification_burst', { ...notifDraft })
                        }
                        className="adamx-btn px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 disabled:opacity-45 border border-purple-400/30 text-purple-100 whitespace-nowrap"
                      >
                        Trigger 3x Burst
                      </button>
                    </div>
                  </div>

                  {/* Live Preview Column */}
                  <div className="lg:col-span-2 rounded-2xl bg-[#0E091C]/85 backdrop-blur-xl border border-purple-500/25 p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-purple-300">
                        Live Preview
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        Top-right toast appearance
                      </span>
                    </div>
                    <div className="rounded-xl bg-black/50 border border-white/5 p-4 flex items-center justify-center min-h-[150px]">
                      <PrankNotificationCard item={notifDraft} preview />
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      Tip: Enable Opt-In Audio in the Soundboard tab if you also want a chime when displaying a notification.
                    </p>
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
