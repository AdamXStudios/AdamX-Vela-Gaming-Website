import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity,
  Ban,
  BarChart3,
  Check,
  Edit3,
  FileWarning,
  Filter,
  Flame,
  Gift,
  History,
  Inbox,
  LifeBuoy,
  Mail,
  Megaphone,
  MessageSquare,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AnnouncementData,
  AnnouncementStyle,
  AppealRecord,
  AuditLogEntry,
  CopyStrikeEnforcementMode,
  CopyStrikeRecord,
  CopyStrikeTask,
  CopyStrikeViolationType,
  DomainFilterConfig,
  LivePoll,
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
import {
  DEFAULT_BANS,
  emailToKey,
  formatRemainingDuration,
  formatRelativeTime,
  getEffectiveBans,
  isAnyBanFlagOn,
  isCopyStrikeOpen,
  isOwnerEmail,
  isStandaloneAdminEmail,
  isUserOnline,
  normalizeEmail,
} from '../lib/adamxService';
import {
  AppealsInboxSection,
  AuditLogSection,
  DomainFilterSection,
  FeatureSwitchesSection,
  RolesSection,
  SpotlightSection,
} from './AdminPanelExtraSections';
import { PublicChat } from './chat/PublicChat';
import { SupportView } from './SupportView';
import { AdminPollsSection } from './AdminPollsSection';
import { CopyStrikesAdminSection } from './CopyStrikesAdminSection';
import { NukePanelSection } from './NukePanelSection';
import type {
  OwnerStaffGrantSummary,
  PendingStaffVerifyRequest,
} from '../lib/staffVerifyService';
import { SLS_BADGE_IMAGE_URL, SLS_OWNER_EMAIL } from '../lib/slsOwner';
import { isRainbowOwnerEmail } from '../lib/ownerBadge';
import { SlsOwnerBadge } from './SlsOwnerBadge';
import { RainbowOwnerBadge } from './RainbowOwnerBadge';

export type AdminSectionId =
  | 'sessions'
  | 'whitelist'
  | 'bans'
  | 'strikes'
  | 'chat'
  | 'support'
  | 'polls'
  | 'announcements'
  | 'roles'
  | 'audit'
  | 'filters'
  | 'switches'
  | 'appeals'
  | 'spotlight'
  | 'nuke'
  | 'sls';

interface AdminPanelProps {
  initialSection?: AdminSectionId;
  currentUser: UserRecord;
  authUid: string;
  isAdmin: boolean;
  users: UserRecord[];
  whitelist: WhitelistEntry[];
  announcement: AnnouncementData;
  updates: UpdateEntry[];
  auditLogs: AuditLogEntry[];
  siteSettings: SiteSettingsConfig;
  domainFilters: DomainFilterConfig;
  spotlight: SpotlightConfig;
  appeals: AppealRecord[];
  copyStrikes?: CopyStrikeRecord[];
  livePolls?: LivePoll[];
  onPollMutated?: (poll: LivePoll) => void;
  onPollDeleted?: (pollId: string) => void;
  onIssueCopyStrike?: (params: {
    email: string;
    displayName?: string;
    violationType: CopyStrikeViolationType;
    reason: string;
    leakLocation: string;
    adminNotes: string;
    enforcementMode: CopyStrikeEnforcementMode;
    requiredTasks: CopyStrikeTask[];
  }) => Promise<void>;
  onReviewCopyStrike?: (params: {
    strike: CopyStrikeRecord;
    decision: 'approve' | 'request_revision' | 'escalate_ban';
    adminFeedback: string;
  }) => Promise<void>;
  onDeleteCopyStrike?: (strike: CopyStrikeRecord) => Promise<void>;
  onUpsertWhitelist: (params: {
    email: string;
    displayName: string;
    note: string;
    active: boolean;
    matchedUserUid?: string;
    preserveEmptyFields?: boolean;
  }) => Promise<void>;
  onDeleteWhitelist: (email: string, matchedUserUid?: string) => Promise<void>;
  onUpdateUserBans: (params: {
    targetUser: UserRecord;
    bans: UserBans;
    banReason: string;
    banExpiresAt: number;
  }) => Promise<void>;
  onBanByEmail: (params: {
    email: string;
    bans: UserBans;
    banReason: string;
    banExpiresAt: number;
  }) => Promise<void>;
  onDeleteUser: (targetUser: UserRecord) => Promise<void>;
  onUpdateUserRole: (targetUser: UserRecord, newRole: UserRole) => Promise<void>;
  onAssignRoleByEmail: (
    email: string,
    displayName: string,
    newRole: UserRole
  ) => Promise<void>;
  onSaveAnnouncement: (params: {
    enabled: boolean;
    message: string;
    style: AnnouncementStyle;
    linkText: string;
    linkUrl: string;
  }) => Promise<void>;
  onCreateUpdate: (params: {
    title: string;
    version: string;
    dateLabel: string;
    description: string;
    category: UpdateCategory;
    pinned: boolean;
    published: boolean;
  }) => Promise<void>;
  onEditUpdate: (params: {
    id: string;
    title: string;
    version: string;
    dateLabel: string;
    description: string;
    category: UpdateCategory;
    pinned: boolean;
    published: boolean;
  }) => Promise<void>;
  onDeleteUpdate: (id: string, title: string) => Promise<void>;
  onSaveSiteSettings: (
    next: Omit<SiteSettingsConfig, 'updatedBy' | 'updatedAt'>
  ) => Promise<void>;
  onSaveDomainFilters: (next: {
    blockedDomains: string[];
    blockedKeywords: string[];
    blockMessage: string;
  }) => Promise<void>;
  onSaveSpotlight: (items: SpotlightItem[]) => Promise<void>;
  onApproveAppeal: (appeal: AppealRecord, note: string) => Promise<void>;
  onDismissAppeal: (appeal: AppealRecord, note: string) => Promise<void>;
  onDeleteAppeal: (appeal: AppealRecord) => Promise<void>;
  canDelegateVerify?: boolean;
  verifiedByOwnerEmail?: string | null;
  pendingVerifyRequests?: PendingStaffVerifyRequest[];
  delegatedGrants?: OwnerStaffGrantSummary[];
  onGrantStaffVerify?: (
    email: string,
    role?: 'admin' | 'moderator'
  ) => Promise<string | null>;
  onApproveVerifyRequest?: (requestId: string, approve: boolean) => Promise<void>;
  onRevokeStaffVerify?: (email: string) => Promise<void>;
  ownerSigningIn?: boolean;
  onOwnerGoogleSignIn?: () => void;
  slsOwnerPreviewActive?: boolean;
  slsBadgeEquipped?: boolean;
  onToggleSlsOwnerPreview?: (enabled: boolean) => void;
  onTestSlsWelcomeGift?: () => void;
  onToggleSlsBadge?: () => void;
  onRefreshData?: () => void;
  refreshingData?: boolean;
  isOwnerMode?: boolean;
  sandboxPreviewMode?: boolean;
}

const BAN_FLAGS: Array<{ key: keyof UserBans; label: string; desc: string }> = [
  { key: 'search', label: 'Ban from searching', desc: 'Blocks proxy navigation & web search' },
  { key: 'games', label: 'Ban from games', desc: 'Blocks gn-math HTML5 arcade access' },
  { key: 'apps', label: 'Ban from apps', desc: 'Blocks apps & bookmarks directory' },
  { key: 'history', label: 'Ban from history', desc: 'Blocks browsing history tab' },
  { key: 'settings', label: 'Ban from settings', desc: 'Blocks cloak & settings changes' },
  { key: 'full', label: 'Full ban (everything)', desc: 'Locks user out of all of adamx' },
];

const DURATION_PRESETS = [
  { id: 'permanent', label: 'Permanent', hours: 0 },
  { id: '1h', label: '1 hour', hours: 1 },
  { id: '6h', label: '6 hours', hours: 6 },
  { id: '24h', label: '24 hours', hours: 24 },
  { id: '7d', label: '7 days', hours: 24 * 7 },
  { id: 'custom', label: 'Custom hours', hours: -1 },
];

export function AdminPanel({
  initialSection = 'sessions',
  currentUser,
  authUid,
  isAdmin,
  users,
  whitelist,
  announcement,
  updates,
  auditLogs,
  siteSettings,
  domainFilters,
  spotlight,
  appeals,
  copyStrikes = [],
  livePolls = [],
  onPollMutated,
  onPollDeleted,
  onIssueCopyStrike,
  onReviewCopyStrike,
  onDeleteCopyStrike,
  onUpsertWhitelist,
  onDeleteWhitelist,
  onUpdateUserBans,
  onBanByEmail,
  onDeleteUser,
  onUpdateUserRole,
  onAssignRoleByEmail,
  onSaveAnnouncement,
  onCreateUpdate,
  onEditUpdate,
  onDeleteUpdate,
  onSaveSiteSettings,
  onSaveDomainFilters,
  onSaveSpotlight,
  onApproveAppeal,
  onDismissAppeal,
  onDeleteAppeal,
  canDelegateVerify = false,
  verifiedByOwnerEmail = null,
  pendingVerifyRequests = [],
  delegatedGrants = [],
  onGrantStaffVerify,
  onApproveVerifyRequest,
  onRevokeStaffVerify,
  ownerSigningIn = false,
  onOwnerGoogleSignIn,
  slsOwnerPreviewActive = false,
  slsBadgeEquipped = true,
  onToggleSlsOwnerPreview,
  onTestSlsWelcomeGift,
  onToggleSlsBadge,
  onRefreshData,
  refreshingData = false,
  isOwnerMode,
  sandboxPreviewMode = false,
}: AdminPanelProps) {
  const effectiveOwnerMode = isOwnerMode ?? isOwnerEmail(currentUser.email);
  const [section, setSection] = useState<AdminSectionId>(initialSection);
  const [strikePrefillEmail, setStrikePrefillEmail] = useState('');
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [liveTick, setLiveTick] = useState<number>(() => Date.now());

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (section === 'sls' && !effectiveOwnerMode) {
      setSection('sessions');
    } else if (section === 'nuke' && !isAdmin) {
      setSection('sessions');
    }
  }, [section, effectiveOwnerMode, isAdmin]);

  // Lightweight 10s live clock so Online/Offline status, relative timestamps, and ban timers stay fresh
  useEffect(() => {
    const id = window.setInterval(() => {
      setLiveTick(Date.now());
    }, 10000);
    return () => window.clearInterval(id);
  }, []);

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  // Whitelist lookup map
  const whitelistByKey = useMemo(() => {
    const map = new Map<string, WhitelistEntry>();
    for (const entry of whitelist) {
      map.set(entry.id, entry);
    }
    return map;
  }, [whitelist]);

  const userByEmail = useMemo(() => {
    const map = new Map<string, UserRecord>();
    for (const u of users) {
      map.set(normalizeEmail(u.email), u);
    }
    return map;
  }, [users]);

  const isEmailEffectivelyWhitelisted = (email: string) => {
    if (isOwnerEmail(email)) return true;
    const wl = whitelistByKey.get(emailToKey(email));
    return Boolean(wl?.active);
  };

  // Summary Stats
  const stats = useMemo(() => {
    void liveTick;
    const onlineCount = users.filter((u) => isUserOnline(u)).length;
    const activeWhitelistCount = whitelist.filter((w) => w.active).length;
    const activeBansCount = users.filter((u) =>
      isAnyBanFlagOn(getEffectiveBans(u))
    ).length;
    const openAppealsCount = appeals.filter((a) => a.status === 'open').length;
    const pendingUsersCount = users.filter(
      (u) => !isEmailEffectivelyWhitelisted(u.email)
    ).length;
    return {
      onlineCount,
      activeWhitelistCount,
      activeBansCount,
      openAppealsCount,
      pendingUsersCount,
      totalUsers: users.length,
    };
  }, [users, whitelist, appeals, whitelistByKey, liveTick]);

  // --- Section 1: Live Sessions & Users state ---
  const [sessionQuery, setSessionQuery] = useState('');
  const [sessionFilter, setSessionFilter] = useState<
    'all' | 'online' | 'pending' | 'banned'
  >('all');

  const filteredSessionUsers = useMemo(() => {
    void liveTick;
    const q = sessionQuery.trim().toLowerCase();
    return users
      .filter((u) => {
        const online = isUserOnline(u);
        const whitelisted = isEmailEffectivelyWhitelisted(u.email);
        const banned = isAnyBanFlagOn(getEffectiveBans(u));
        if (sessionFilter === 'online') return online;
        if (sessionFilter === 'pending') return !whitelisted;
        if (sessionFilter === 'banned') return banned;
        return true;
      })
      .filter((u) => {
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.currentSection.toLowerCase().includes(q) ||
          u.lastActivity.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aOn = isUserOnline(a) ? 1 : 0;
        const bOn = isUserOnline(b) ? 1 : 0;
        if (aOn !== bOn) return bOn - aOn;
        return b.lastActiveAt - a.lastActiveAt;
      });
  }, [users, sessionQuery, sessionFilter, whitelistByKey, liveTick]);

  // --- Section 2: Whitelist state ---
  const [wlEmail, setWlEmail] = useState('');
  const [wlName, setWlName] = useState('');
  const [wlNote, setWlNote] = useState('');
  const [bulkEmails, setBulkEmails] = useState('');
  const [showBulkAdd, setShowBulkAdd] = useState(false);
  const [wlQuery, setWlQuery] = useState('');
  const [wlFilter, setWlFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [wlBusy, setWlBusy] = useState(false);
  const [wlRowBusyId, setWlRowBusyId] = useState<string | null>(null);
  const [wlGateBusy, setWlGateBusy] = useState(false);
  const [editingWlId, setEditingWlId] = useState<string | null>(null);
  const [editWlName, setEditWlName] = useState('');
  const [editWlNote, setEditWlNote] = useState('');

  const pendingVisitors = useMemo(
    () =>
      users
        .filter((u) => !isEmailEffectivelyWhitelisted(u.email))
        .sort((a, b) => b.lastActiveAt - a.lastActiveAt),
    [users, whitelistByKey]
  );

  const filteredWhitelist = useMemo(() => {
    const q = wlQuery.trim().toLowerCase();
    return whitelist
      .filter((w) => {
        if (wlFilter === 'active') return w.active;
        if (wlFilter === 'paused') return !w.active;
        return true;
      })
      .filter((w) => {
        if (!q) return true;
        return (
          w.email.toLowerCase().includes(q) ||
          w.displayName.toLowerCase().includes(q) ||
          w.note.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [whitelist, wlQuery, wlFilter]);

  const handleAddWhitelist = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeEmail(wlEmail);
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      showToast('err', 'Please enter a valid email address.');
      return;
    }
    setWlBusy(true);
    try {
      const matched = userByEmail.get(cleaned);
      await onUpsertWhitelist({
        email: cleaned,
        displayName: wlName.trim() || matched?.displayName || '',
        note: wlNote.trim(),
        active: true,
        matchedUserUid: matched?.uid,
        preserveEmptyFields: true,
      });
      setWlEmail('');
      setWlName('');
      setWlNote('');
      showToast('ok', `Whitelisted ${cleaned}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to whitelist email');
    } finally {
      setWlBusy(false);
    }
  };

  const handleBulkAddWhitelist = async () => {
    const candidates = Array.from(
      new Set(
        bulkEmails
          .split(/[\n,;]+/)
          .map((s) => normalizeEmail(s))
          .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
      )
    );
    if (candidates.length === 0) {
      showToast('err', 'No valid emails found in the bulk list.');
      return;
    }
    setWlBusy(true);
    try {
      for (const email of candidates) {
        const matched = userByEmail.get(email);
        await onUpsertWhitelist({
          email,
          displayName: matched?.displayName || '',
          note: 'Bulk whitelisted',
          active: true,
          matchedUserUid: matched?.uid,
        });
      }
      setBulkEmails('');
      setShowBulkAdd(false);
      showToast('ok', `Whitelisted ${candidates.length} email(s)`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Bulk whitelist failed');
    } finally {
      setWlBusy(false);
    }
  };

  // --- Section 3: Ban Management state ---
  const [banSearch, setBanSearch] = useState('');
  const [selectedBanUid, setSelectedBanUid] = useState<string>('');
  const [draftBans, setDraftBans] = useState<UserBans>({ ...DEFAULT_BANS });
  const [banReason, setBanReason] = useState('');
  const [durationPreset, setDurationPreset] = useState('permanent');
  const [customHours, setCustomHours] = useState('12');
  const [banBusy, setBanBusy] = useState(false);
  const [activeBansQuery, setActiveBansQuery] = useState('');
  const [activeBanFilter, setActiveBanFilter] = useState<'all' | keyof UserBans>('all');
  const [directBanEmail, setDirectBanEmail] = useState('');
  const [directBanReason, setDirectBanReason] = useState('');

  const selectedBanUser = useMemo(
    () => users.find((u) => u.uid === selectedBanUid) || null,
    [users, selectedBanUid]
  );

  // Keep top Ban editor switches synced whenever the selected user updates live in Firestore
  useEffect(() => {
    if (!selectedBanUser) return;
    setDraftBans(getEffectiveBans(selectedBanUser));
    setBanReason(selectedBanUser.banReason || '');
  }, [
    selectedBanUser?.uid,
    selectedBanUser?.updatedAt,
    selectedBanUser?.banExpiresAt,
  ]);

  const selectUserForBan = (user: UserRecord) => {
    setSelectedBanUid(user.uid);
    setDraftBans(getEffectiveBans(user));
    setBanReason(user.banReason || '');
    setDurationPreset('permanent');
  };

  const handleDirectBanEmail = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeEmail(directBanEmail);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      showToast('err', 'Enter a valid email address to ban.');
      return;
    }
    if (isOwnerEmail(cleaned)) {
      showToast('err', 'Cannot ban an Owner account.');
      return;
    }
    const matchedTarget = userByEmail.get(cleaned);
    if (!effectiveOwnerMode && (isStandaloneAdminEmail(cleaned) || matchedTarget?.role === 'admin')) {
      showToast('err', 'Only Owners can ban Admin accounts.');
      return;
    }
    setBanBusy(true);
    try {
      await onBanByEmail({
        email: cleaned,
        bans: { ...DEFAULT_BANS, full: true },
        banReason: directBanReason.trim() || 'Banned by administrator',
        banExpiresAt: 0,
      });
      setDirectBanEmail('');
      setDirectBanReason('');
      showToast('ok', `Applied full ban to ${cleaned}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to ban email');
    } finally {
      setBanBusy(false);
    }
  };

  const selectableBanUsers = useMemo(() => {
    const q = banSearch.trim().toLowerCase();
    return users
      .filter((u) => !isOwnerEmail(u.email) && u.uid !== currentUser.uid)
      .filter((u) =>
        effectiveOwnerMode
          ? true
          : u.role !== 'admin' && !isStandaloneAdminEmail(u.email)
      )
      .filter((u) => {
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.email.localeCompare(b.email));
  }, [users, banSearch, currentUser.uid, effectiveOwnerMode]);

  const activeBannedUsers = useMemo(() => {
    void liveTick;
    const q = activeBansQuery.trim().toLowerCase();
    return users
      .filter((u) => {
        const eff = getEffectiveBans(u);
        if (!isAnyBanFlagOn(eff)) return false;
        if (activeBanFilter !== 'all') return Boolean(eff[activeBanFilter]);
        return true;
      })
      .filter((u) => {
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.banReason.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [users, activeBansQuery, activeBanFilter, liveTick]);

  const computeBanExpiresAt = (): number => {
    if (durationPreset === 'permanent') return 0;
    if (durationPreset === 'custom') {
      const hrs = Math.max(0.25, Number(customHours) || 1);
      return Date.now() + Math.round(hrs * 3600 * 1000);
    }
    const preset = DURATION_PRESETS.find((p) => p.id === durationPreset);
    if (!preset || preset.hours <= 0) return 0;
    return Date.now() + preset.hours * 3600 * 1000;
  };

  const handleApplyBans = async () => {
    if (!selectedBanUser) return;
    setBanBusy(true);
    try {
      await onUpdateUserBans({
        targetUser: selectedBanUser,
        bans: draftBans,
        banReason,
        banExpiresAt: isAnyBanFlagOn(draftBans) ? computeBanExpiresAt() : 0,
      });
      showToast('ok', `Updated restrictions live for ${selectedBanUser.email}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update bans');
    } finally {
      setBanBusy(false);
    }
  };

  // Instant-push live save whenever an admin flips one of the 6 granular ban switches
  const handleToggleDraftBanLive = async (flag: keyof UserBans) => {
    if (!selectedBanUser) return;
    const prev = draftBans;
    const next: UserBans = { ...prev, [flag]: !prev[flag] };
    setDraftBans(next);
    setBanBusy(true);
    try {
      const hasAny = isAnyBanFlagOn(next);
      const nextExpiry = hasAny
        ? durationPreset === 'permanent'
          ? selectedBanUser.banExpiresAt > Date.now()
            ? selectedBanUser.banExpiresAt
            : 0
          : computeBanExpiresAt()
        : 0;
      await onUpdateUserBans({
        targetUser: selectedBanUser,
        bans: next,
        banReason: hasAny ? banReason : '',
        banExpiresAt: nextExpiry,
      });
      showToast(
        'ok',
        `${next[flag] ? 'Enabled' : 'Removed'} ${flag} restriction live for ${selectedBanUser.email}`
      );
    } catch (err) {
      setDraftBans(prev);
      showToast('err', err instanceof Error ? err.message : 'Failed to update ban');
    } finally {
      setBanBusy(false);
    }
  };

  const handleQuickToggleBanFlag = async (
    user: UserRecord,
    flag: keyof UserBans
  ) => {
    const current = getEffectiveBans(user);
    const next: UserBans = { ...current, [flag]: !current[flag] };
    try {
      await onUpdateUserBans({
        targetUser: user,
        bans: next,
        banReason: user.banReason,
        banExpiresAt: user.banExpiresAt,
      });
      if (selectedBanUid === user.uid) {
        setDraftBans(next);
      }
      showToast('ok', `Updated ${flag} restriction for ${user.email}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to toggle ban');
    }
  };

  const handleUnbanRestore = async (user: UserRecord) => {
    try {
      await onUpdateUserBans({
        targetUser: user,
        bans: { ...DEFAULT_BANS },
        banReason: '',
        banExpiresAt: 0,
      });
      if (selectedBanUid === user.uid) {
        setDraftBans({ ...DEFAULT_BANS });
        setBanReason('');
      }
      showToast('ok', `Restored full access for ${user.email}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to restore access');
    }
  };

  // --- Section 4: Top Announcement Bar & Center Update Log state ---
  const [bannerEnabled, setBannerEnabled] = useState(announcement.enabled);
  const [bannerMessage, setBannerMessage] = useState(announcement.message);
  const [bannerStyle, setBannerStyle] = useState<AnnouncementStyle>(
    announcement.style
  );
  const [bannerLinkText, setBannerLinkText] = useState(announcement.linkText);
  const [bannerLinkUrl, setBannerLinkUrl] = useState(announcement.linkUrl);
  const [bannerSaving, setBannerSaving] = useState(false);

  useEffect(() => {
    setBannerEnabled(announcement.enabled);
    setBannerMessage(announcement.message);
    setBannerStyle(announcement.style);
    setBannerLinkText(announcement.linkText);
    setBannerLinkUrl(announcement.linkUrl);
  }, [announcement]);

  const handlePushAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    setBannerSaving(true);
    try {
      await onSaveAnnouncement({
        enabled: bannerEnabled,
        message: bannerMessage,
        style: bannerStyle,
        linkText: bannerLinkText,
        linkUrl: bannerLinkUrl,
      });
      showToast(
        'ok',
        bannerEnabled
          ? 'Announcement pushed live to all users'
          : 'Announcement banner turned off'
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to push banner');
    } finally {
      setBannerSaving(false);
    }
  };

  // Center Update Log form state
  const [editingUpdateId, setEditingUpdateId] = useState<string | null>(null);
  const [updTitle, setUpdTitle] = useState('');
  const [updVersion, setUpdVersion] = useState('v1.0');
  const [updDateLabel, setUpdDateLabel] = useState(() =>
    new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  );
  const [updCategory, setUpdCategory] = useState<UpdateCategory>('feature');
  const [updDescription, setUpdDescription] = useState('');
  const [updPinned, setUpdPinned] = useState(false);
  const [updPublished, setUpdPublished] = useState(true);
  const [updSaving, setUpdSaving] = useState(false);
  const [updSearch, setUpdSearch] = useState('');
  const [updCatFilter, setUpdCatFilter] = useState<'all' | UpdateCategory>('all');

  const resetUpdateForm = () => {
    setEditingUpdateId(null);
    setUpdTitle('');
    setUpdVersion('v1.0');
    setUpdDateLabel(
      new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    );
    setUpdCategory('feature');
    setUpdDescription('');
    setUpdPinned(false);
    setUpdPublished(true);
  };

  const handleStartEditUpdate = (item: UpdateEntry) => {
    setEditingUpdateId(item.id);
    setUpdTitle(item.title);
    setUpdVersion(item.version);
    setUpdDateLabel(item.dateLabel);
    setUpdCategory(item.category);
    setUpdDescription(item.description);
    setUpdPinned(item.pinned);
    setUpdPublished(item.published);
  };

  const handleSubmitUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!updTitle.trim() || !updDescription.trim()) return;
    setUpdSaving(true);
    try {
      if (editingUpdateId) {
        await onEditUpdate({
          id: editingUpdateId,
          title: updTitle,
          version: updVersion || 'Update',
          dateLabel: updDateLabel || new Date().toLocaleDateString(),
          description: updDescription,
          category: updCategory,
          pinned: updPinned,
          published: updPublished,
        });
        showToast('ok', 'Update log entry saved');
      } else {
        await onCreateUpdate({
          title: updTitle,
          version: updVersion || 'Update',
          dateLabel: updDateLabel || new Date().toLocaleDateString(),
          description: updDescription,
          category: updCategory,
          pinned: updPinned,
          published: updPublished,
        });
        showToast('ok', 'New update posted to Center Update Log');
      }
      resetUpdateForm();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save update');
    } finally {
      setUpdSaving(false);
    }
  };

  const filteredAdminUpdates = useMemo(() => {
    const q = updSearch.trim().toLowerCase();
    return updates
      .filter((u) => (updCatFilter === 'all' ? true : u.category === updCatFilter))
      .filter((u) => {
        if (!q) return true;
        return (
          u.title.toLowerCase().includes(q) ||
          u.version.toLowerCase().includes(q) ||
          u.description.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      });
  }, [updates, updSearch, updCatFilter]);

  const NAV_SECTIONS: Array<{
    id: AdminSectionId;
    label: string;
    icon: typeof Users;
    badge?: number;
  }> = [
    { id: 'sessions', label: 'Live Sessions', icon: Activity, badge: stats.onlineCount },
    {
      id: 'whitelist',
      label: 'Email Whitelist',
      icon: Mail,
      badge: stats.pendingUsersCount || undefined,
    },
    { id: 'bans', label: 'Ban Management', icon: Ban, badge: stats.activeBansCount || undefined },
    {
      id: 'strikes',
      label: 'Copying Strikes',
      icon: FileWarning,
      badge: copyStrikes.filter((s) => isCopyStrikeOpen(s)).length || undefined,
    },
    { id: 'chat', label: 'Public Chat', icon: MessageSquare },
    { id: 'support', label: 'Support Tickets', icon: LifeBuoy },
    {
      id: 'polls',
      label: 'Live Polls & Results',
      icon: BarChart3,
      badge: livePolls.reduce((sum, p) => sum + p.totalVotes, 0) || undefined,
    },
    { id: 'announcements', label: 'Announcements & Updates', icon: Megaphone },
    {
      id: 'roles',
      label: 'Roles & Permissions',
      icon: Shield,
      badge: pendingVerifyRequests.length || undefined,
    },
    { id: 'audit', label: 'Audit Log', icon: History },
    { id: 'filters', label: 'Domain & Search Filter', icon: Filter },
    { id: 'switches', label: 'Feature Switches', icon: Sliders },
    {
      id: 'appeals',
      label: 'Appeals & Requests',
      icon: Inbox,
      badge: stats.openAppealsCount || undefined,
    },
    { id: 'spotlight', label: 'Spotlight Links', icon: Sparkles },
    ...(isAdmin
      ? [{ id: 'nuke' as AdminSectionId, label: 'Nuke Panel', icon: Flame }]
      : []),
    ...(effectiveOwnerMode
      ? [{ id: 'sls' as AdminSectionId, label: 'SLS Owner VIP', icon: Gift }]
      : []),
  ];

  const isSlsUserWhitelisted = isEmailEffectivelyWhitelisted(SLS_OWNER_EMAIL);
  const [whitelistingSls, setWhitelistingSls] = useState(false);

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[#FAFAFA] dark:bg-[#0A0C10]">
      {/* Header & KPI Bar */}
      <div className="px-6 pt-6 pb-4 border-b border-zinc-200 dark:border-zinc-800/80 shrink-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              adamx Governance · {effectiveOwnerMode ? 'Owner' : isAdmin ? 'Administrator' : 'Moderator'}
              {sandboxPreviewMode ? ' · Sandbox Preview' : verifiedByOwnerEmail ? ` · Verified by ${verifiedByOwnerEmail}` : ''}
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              Admin Panel
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {effectiveOwnerMode &&
              slsOwnerPreviewActive &&
              onToggleSlsOwnerPreview && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleSlsOwnerPreview(false);
                    showToast('ok', 'SLS Owner preview deactivated for your session.');
                  }}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600/15 border border-red-500/40 text-red-700 dark:text-red-300 hover:bg-red-600/25 transition-colors whitespace-nowrap"
                >
                  <SlsOwnerBadge size="xs" />
                  <span>SLS Preview On · Deactivate</span>
                </button>
              )}

            {onRefreshData && (
              <button
                type="button"
                onClick={onRefreshData}
                disabled={refreshingData}
                title="Refresh latest Admin Panel data from Firestore"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <RotateCcw className={`h-3.5 w-3.5 shrink-0 ${refreshingData ? 'animate-spin' : ''}`} />
                <span>{refreshingData ? 'Syncing...' : 'Refresh'}</span>
              </button>
            )}

            {effectiveOwnerMode && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>{sandboxPreviewMode ? 'Owner Preview' : 'Owner Verified'}</span>
              </div>
            )}

            {toast && (
              <div
                role="status"
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border ${
                  toast.kind === 'ok'
                    ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/12 border-rose-500/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                {toast.text}
              </div>
            )}
          </div>
        </div>

        {/* Clean 5-metric KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 px-4 py-3">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Online Now</div>
            <div className="font-display text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {stats.onlineCount}
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 px-4 py-3">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Registered Users</div>
            <div className="font-display text-xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100 mt-0.5">
              {stats.totalUsers}
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 px-4 py-3">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Whitelisted Emails</div>
            <div className="font-display text-xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100 mt-0.5">
              {stats.activeWhitelistCount}
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 px-4 py-3">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Active Bans</div>
            <div className="font-display text-xl font-bold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
              {stats.activeBansCount}
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 px-4 py-3 col-span-2 sm:col-span-1">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Open Appeals</div>
            <div className="font-display text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
              {stats.openAppealsCount}
            </div>
          </div>
        </div>

        {/* Live Pending Staff Verification Alert (visible from any Admin Panel tab) */}
        {canDelegateVerify && pendingVerifyRequests.length > 0 && section !== 'roles' && (
          <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/35 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-emerald-800 dark:text-emerald-200">
              <span className="font-semibold">
                {pendingVerifyRequests[0].displayName} ({pendingVerifyRequests[0].email})
              </span>{' '}
              is requesting {pendingVerifyRequests[0].role} verification · Pairing Code:{' '}
              <span className="font-mono font-bold tracking-wider">
                {pendingVerifyRequests[0].pairingCode}
              </span>
              {pendingVerifyRequests.length > 1 && ` (+${pendingVerifyRequests.length - 1} more)`}
            </div>
            <div className="flex items-center gap-2">
              {onApproveVerifyRequest && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await onApproveVerifyRequest(pendingVerifyRequests[0].id, true);
                      showToast(
                        'ok',
                        `Permanently verified ${pendingVerifyRequests[0].email} until you unverify them.`
                      );
                    } catch (err) {
                      showToast(
                        'err',
                        err instanceof Error ? err.message : 'Failed to verify'
                      );
                    }
                  }}
                  className="px-3 py-1 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  Verify for them
                </button>
              )}
              <button
                type="button"
                onClick={() => setSection('roles')}
                className="px-2.5 py-1 rounded-lg font-medium bg-white/80 dark:bg-[#11141B] border border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
              >
                Open Roles
              </button>
            </div>
          </div>
        )}

        {/* Section Tabs Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {NAV_SECTIONS.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? tab.id === 'nuke'
                      ? 'bg-rose-600 text-white'
                      : 'bg-emerald-600 text-white'
                    : tab.id === 'nuke'
                    ? 'bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20'
                    : 'bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-emerald-100' : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Admin Section Body */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div
          className={`mx-auto space-y-6 ${
            section === 'chat' || section === 'support' ? 'max-w-7xl' : 'max-w-6xl'
          }`}
        >
          {/* ==============================================================
              SECTION 1: LIVE USER & SESSION MONITOR
             ============================================================== */}
          {section === 'sessions' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  <input
                    type="text"
                    value={sessionQuery}
                    onChange={(e) => setSessionQuery(e.target.value)}
                    placeholder="Search names, emails, sections, or activity..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex items-center gap-1">
                  {(['all', 'online', 'pending', 'banned'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setSessionFilter(f)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                        sessionFilter === f
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-zinc-800/80 text-xs text-zinc-500 dark:text-zinc-400">
                        <th className="py-3 px-4 font-medium">User Name &amp; Email</th>
                        <th className="py-3 px-4 font-medium">Status</th>
                        <th className="py-3 px-4 font-medium">Current Section &amp; Activity</th>
                        <th className="py-3 px-4 font-medium">Last Active</th>
                        <th className="py-3 px-4 font-medium text-right">Quick Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80 text-sm">
                      {filteredSessionUsers.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-zinc-500 text-sm">
                            No users match this filter.
                          </td>
                        </tr>
                      ) : (
                        filteredSessionUsers.map((u) => {
                          const online = isUserOnline(u);
                          const whitelisted = isEmailEffectivelyWhitelisted(u.email);
                          const effBans = getEffectiveBans(u);
                          const banned = isAnyBanFlagOn(effBans);
                          const isTargetOwner = isOwnerEmail(u.email);
                          const isTargetAdmin =
                            !isTargetOwner &&
                            (u.role === 'admin' || isStandaloneAdminEmail(u.email));
                          const canModerateTarget =
                            !isTargetOwner &&
                            u.uid !== currentUser.uid &&
                            (effectiveOwnerMode || !isTargetAdmin);
                          return (
                            <tr
                              key={u.uid}
                              className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                            >
                              <td className="py-3 px-4">
                                <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                                  {u.displayName || u.email.split('@')[0]}
                                </div>
                                <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                                  {u.email}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-xs whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`h-2 w-2 rounded-full ${
                                      online ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-600'
                                    }`}
                                  />
                                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                                    {online ? 'Online' : 'Offline'}
                                  </span>
                                  <span className="text-zinc-400">·</span>
                                  <span className="capitalize text-zinc-500 dark:text-zinc-400">
                                    {isTargetOwner ? 'Owner' : u.role}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px]">
                                  {banned ? (
                                    <span className="text-rose-600 dark:text-rose-400 font-medium">
                                      {effBans.full ? 'Full Ban' : 'Restricted'}
                                    </span>
                                  ) : whitelisted ? (
                                    <span className="text-emerald-600 dark:text-emerald-400">
                                      Whitelisted
                                    </span>
                                  ) : (
                                    <span className="text-amber-600 dark:text-amber-400 font-medium">
                                      Awaiting Whitelist
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div
                                  className={`text-xs font-medium capitalize ${
                                    online
                                      ? 'text-zinc-800 dark:text-zinc-200'
                                      : 'text-zinc-500 dark:text-zinc-400'
                                  }`}
                                >
                                  {online
                                    ? u.currentSection || 'browser'
                                    : `Last in ${u.currentSection || 'browser'}`}
                                </div>
                                <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate max-w-[220px]">
                                  {u.lastActivity || 'Signed in'}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-xs tabular-nums whitespace-nowrap">
                                {online ? (
                                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                    Active now
                                  </span>
                                ) : (
                                  <span className="text-zinc-500 dark:text-zinc-400">
                                    {formatRelativeTime(u.lastActiveAt)}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {!whitelisted && isAdmin && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await onUpsertWhitelist({
                                            email: u.email,
                                            displayName: u.displayName,
                                            note: 'Approved from Live Monitor',
                                            active: true,
                                            matchedUserUid: u.uid,
                                          });
                                          showToast('ok', `Whitelisted ${u.email}`);
                                        } catch (err) {
                                          showToast(
                                            'err',
                                            err instanceof Error
                                              ? err.message
                                              : 'Failed to whitelist user'
                                          );
                                        }
                                      }}
                                      className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                                    >
                                      Approve
                                    </button>
                                  )}
                                  {canModerateTarget && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          selectUserForBan(u);
                                          setSection('bans');
                                        }}
                                        className="px-2.5 py-1 rounded-md text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                                      >
                                        {banned ? 'Edit Bans' : 'Manage Bans'}
                                      </button>
                                      {onIssueCopyStrike && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setStrikePrefillEmail(u.email);
                                            setSection('strikes');
                                          }}
                                          className="px-2.5 py-1 rounded-md text-xs font-medium bg-rose-500/12 border border-rose-500/25 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                                        >
                                          Copy Strike
                                        </button>
                                      )}
                                    </>
                                  )}
                                  {isAdmin && canModerateTarget && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await onDeleteUser(u);
                                          showToast('ok', `Removed ${u.email}`);
                                        } catch (err) {
                                          showToast(
                                            'err',
                                            err instanceof Error
                                              ? err.message
                                              : 'Failed to delete user'
                                          );
                                        }
                                      }}
                                      aria-label={`Remove ${u.email}`}
                                      title="Remove user from directory & whitelist"
                                      className="p-1.5 rounded-md text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ==============================================================
              SECTION 2: EMAIL WHITELIST & DIRECTORY MANAGER
             ============================================================== */}
          {section === 'whitelist' && (
            <div className="space-y-6">
              {/* Live Whitelist Gate Enforcement Toggle */}
              <div
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  siteSettings.requireWhitelist
                    ? 'bg-emerald-500/8 border-emerald-500/30'
                    : 'bg-amber-500/10 border-amber-500/30'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                        siteSettings.requireWhitelist ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      {siteSettings.requireWhitelist
                        ? 'Email Whitelist Gate is ON (Enforcing)'
                        : 'Email Whitelist Gate is OFF (Open Access)'}
                    </h3>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                    {siteSettings.requireWhitelist
                      ? 'Only active emails listed below can enter adamx. Adding, pausing, or removing an email applies live instantly.'
                      : 'Anyone who types an email can currently enter adamx without being on the whitelist. Turn this ON to enforce the whitelist.'}
                  </p>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={siteSettings.requireWhitelist}
                    disabled={wlGateBusy}
                    onClick={async () => {
                      const nextVal = !siteSettings.requireWhitelist;
                      setWlGateBusy(true);
                      try {
                        await onSaveSiteSettings({
                          ...siteSettings,
                          requireWhitelist: nextVal,
                        });
                        showToast(
                          'ok',
                          nextVal
                            ? 'Whitelist enforcement turned ON live'
                            : 'Whitelist enforcement turned OFF (open access)'
                        );
                      } catch (err) {
                        showToast(
                          'err',
                          err instanceof Error
                            ? err.message
                            : 'Failed to toggle whitelist enforcement'
                        );
                      } finally {
                        setWlGateBusy(false);
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
                      siteSettings.requireWhitelist
                        ? 'bg-emerald-600'
                        : 'bg-zinc-400 dark:bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                        siteSettings.requireWhitelist ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                )}
              </div>

              {/* Pending Non-Whitelisted Visitors */}
              {pendingVisitors.length > 0 && (
                <div className="rounded-2xl bg-amber-500/8 border border-amber-500/30 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-display text-sm font-bold text-amber-900 dark:text-amber-200">
                        Pending Visitors Waiting for Approval ({pendingVisitors.length})
                      </h3>
                      <p className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                        These users entered their email on adamx and are currently blocked by the whitelist.
                      </p>
                    </div>
                  </div>
                  <div className="divide-y divide-amber-500/20">
                    {pendingVisitors.map((u) => {
                      const rowBusy = wlRowBusyId === u.uid;
                      return (
                        <div
                          key={u.uid}
                          className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {u.displayName || u.email.split('@')[0]}
                            </span>
                            <span className="ml-2 text-xs font-mono text-zinc-600 dark:text-zinc-300">
                              {u.email}
                            </span>
                            <span className="ml-2 text-xs text-zinc-500">
                              · {formatRelativeTime(u.lastActiveAt)}
                            </span>
                          </div>
                          {isAdmin && (
                            <div className="flex items-center gap-1.5 self-start sm:self-auto">
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={async () => {
                                  setWlRowBusyId(u.uid);
                                  try {
                                    await onUpsertWhitelist({
                                      email: u.email,
                                      displayName: u.displayName,
                                      note: 'Approved from pending queue',
                                      active: true,
                                      matchedUserUid: u.uid,
                                      preserveEmptyFields: true,
                                    });
                                    showToast('ok', `Approved ${u.email} to enter adamx live`);
                                  } catch (err) {
                                    showToast(
                                      'err',
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to approve email'
                                    );
                                  } finally {
                                    setWlRowBusyId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                {rowBusy ? 'Approving...' : 'Whitelist & Allow In'}
                              </button>
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={async () => {
                                  setWlRowBusyId(u.uid);
                                  try {
                                    await onDeleteUser(u);
                                    showToast('ok', `Dismissed ${u.email}`);
                                  } catch (err) {
                                    showToast(
                                      'err',
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to remove visitor'
                                    );
                                  } finally {
                                    setWlRowBusyId(null);
                                  }
                                }}
                                aria-label={`Dismiss ${u.email}`}
                                title="Remove pending visitor"
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-50"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {!isAdmin && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
                  Viewing in Moderator mode — only full Admins can add, edit, or remove whitelisted emails.
                </div>
              )}

              {/* Add Email to Whitelist Form */}
              {isAdmin && (
                <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                        Add Email to Whitelist
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Pre-approve anyone by email so they get instant access to adamx.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowBulkAdd((p) => !p)}
                      className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                    >
                      {showBulkAdd ? 'Single email form' : 'Bulk add emails'}
                    </button>
                  </div>

                  {showBulkAdd ? (
                    <div className="space-y-3">
                      <textarea
                        rows={4}
                        value={bulkEmails}
                        onChange={(e) => setBulkEmails(e.target.value)}
                        placeholder="Paste emails separated by commas or new lines..."
                        className="w-full rounded-xl p-3 text-xs font-mono bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        disabled={wlBusy || !bulkEmails.trim()}
                        onClick={handleBulkAddWhitelist}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {wlBusy ? 'Adding...' : 'Whitelist All Emails'}
                      </button>
                    </div>
                  ) : (
                    <form
                      onSubmit={handleAddWhitelist}
                      className="grid grid-cols-1 sm:grid-cols-4 gap-2.5"
                    >
                      <input
                        type="email"
                        required
                        value={wlEmail}
                        onChange={(e) => setWlEmail(e.target.value)}
                        placeholder="friend@gmail.com"
                        className="h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                      />
                      <input
                        type="text"
                        value={wlName}
                        onChange={(e) => setWlName(e.target.value)}
                        placeholder="Name (optional)"
                        className="h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                      />
                      <input
                        type="text"
                        value={wlNote}
                        onChange={(e) => setWlNote(e.target.value)}
                        placeholder="Note (optional)"
                        className="h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="submit"
                        disabled={wlBusy}
                        className="h-9 px-4 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white inline-flex items-center justify-center gap-1.5"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {wlBusy ? 'Saving...' : 'Whitelist Email'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* Search & Whitelist Table */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                    <input
                      type="text"
                      value={wlQuery}
                      onChange={(e) => setWlQuery(e.target.value)}
                      placeholder="Search whitelisted names or emails..."
                      className="w-full h-9 pl-9 pr-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    {(['all', 'active', 'paused'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setWlFilter(f)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize ${
                          wlFilter === f
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 divide-y divide-zinc-200 dark:divide-zinc-800/80">
                  {filteredWhitelist.length === 0 ? (
                    <div className="p-8 text-center text-sm text-zinc-500">
                      No whitelisted emails match your search.
                    </div>
                  ) : (
                    filteredWhitelist.map((entry) => {
                      const matchedUser = userByEmail.get(normalizeEmail(entry.email));
                      const isRoot = isOwnerEmail(entry.email);
                      const isTargetAdmin =
                        !isRoot &&
                        (isStandaloneAdminEmail(entry.email) || matchedUser?.role === 'admin');
                      const canEditWhitelistRow =
                        isAdmin && !isRoot && (effectiveOwnerMode || !isTargetAdmin);
                      const isEditing = editingWlId === entry.id;
                      return (
                        <div
                          key={entry.id}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          {isEditing ? (
                            <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                type="text"
                                value={editWlName}
                                onChange={(e) => setEditWlName(e.target.value)}
                                placeholder="Display name"
                                className="h-8 px-2.5 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                              />
                              <input
                                type="text"
                                value={editWlNote}
                                onChange={(e) => setEditWlNote(e.target.value)}
                                placeholder="Note"
                                className="h-8 px-2.5 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                              />
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={wlBusy}
                                  onClick={async () => {
                                    setWlBusy(true);
                                    try {
                                      await onUpsertWhitelist({
                                        email: entry.email,
                                        displayName: editWlName.trim(),
                                        note: editWlNote.trim(),
                                        active: entry.active,
                                        matchedUserUid: matchedUser?.uid,
                                      });
                                      setEditingWlId(null);
                                      showToast('ok', `Updated ${entry.email}`);
                                    } catch (err) {
                                      showToast(
                                        'err',
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to save changes'
                                      );
                                    } finally {
                                      setWlBusy(false);
                                    }
                                  }}
                                  className="px-3 h-8 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingWlId(null)}
                                  className="px-2.5 h-8 rounded-lg text-xs bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                  {entry.displayName ||
                                    matchedUser?.displayName ||
                                    entry.email.split('@')[0]}
                                </span>
                                <span
                                  className={`text-xs font-medium ${
                                    entry.active
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  · {entry.active ? 'Allowed' : 'Paused'}
                                </span>
                                {(isRoot || isRainbowOwnerEmail(entry.email)) && (
                                  <RainbowOwnerBadge size="xs" />
                                )}
                              </div>
                              <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate">
                                {entry.email}
                                {entry.note ? ` — ${entry.note}` : ''}
                              </div>
                            </div>
                          )}

                          {canEditWhitelistRow && !isEditing && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={wlRowBusyId === entry.id}
                                onClick={() => {
                                  setEditingWlId(entry.id);
                                  setEditWlName(entry.displayName || '');
                                  setEditWlNote(entry.note || '');
                                }}
                                aria-label={`Edit ${entry.email}`}
                                className="p-1.5 rounded-md text-zinc-400 hover:text-emerald-600 hover:bg-emerald-500/10 disabled:opacity-50"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={wlRowBusyId === entry.id}
                                onClick={async () => {
                                  setWlRowBusyId(entry.id);
                                  try {
                                    await onUpsertWhitelist({
                                      email: entry.email,
                                      displayName: entry.displayName,
                                      note: entry.note,
                                      active: !entry.active,
                                      matchedUserUid: matchedUser?.uid,
                                    });
                                    showToast(
                                      'ok',
                                      entry.active
                                        ? `Paused access live for ${entry.email}`
                                        : `Re-enabled access live for ${entry.email}`
                                    );
                                  } catch (err) {
                                    showToast(
                                      'err',
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to update whitelist status'
                                    );
                                  } finally {
                                    setWlRowBusyId(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-md text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-50"
                              >
                                {wlRowBusyId === entry.id
                                  ? '...'
                                  : entry.active
                                  ? 'Pause'
                                  : 'Enable'}
                              </button>
                              <button
                                type="button"
                                disabled={wlRowBusyId === entry.id}
                                onClick={async () => {
                                  setWlRowBusyId(entry.id);
                                  try {
                                    await onDeleteWhitelist(entry.email, matchedUser?.uid);
                                    showToast('ok', `Removed ${entry.email} from whitelist live`);
                                  } catch (err) {
                                    showToast(
                                      'err',
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to remove from whitelist'
                                    );
                                  } finally {
                                    setWlRowBusyId(null);
                                  }
                                }}
                                aria-label={`Remove ${entry.email}`}
                                className="p-1.5 rounded-md text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-50"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ==============================================================
              SECTION 3: BAN MANAGEMENT SECTION
             ============================================================== */}
          {section === 'bans' && (
            <div className="space-y-6">
              {/* Direct Ban by Email (works even if user hasn't signed in yet) */}
              {isAdmin && (
                <form
                  onSubmit={handleDirectBanEmail}
                  className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-3"
                >
                  <div>
                    <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Quick Full Ban by Email
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Ban any email immediately even before they sign in (you can customize individual toggles below afterward).
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="email"
                      required
                      value={directBanEmail}
                      onChange={(e) => setDirectBanEmail(e.target.value)}
                      placeholder="user@school.edu"
                      className="h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
                    />
                    <input
                      type="text"
                      value={directBanReason}
                      onChange={(e) => setDirectBanReason(e.target.value)}
                      placeholder="Reason (optional)"
                      className="h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
                    />
                    <button
                      type="submit"
                      disabled={banBusy}
                      className="h-9 px-4 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white"
                    >
                      {banBusy ? 'Applying...' : 'Apply Full Ban'}
                    </button>
                  </div>
                </form>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Column: Select / Search User */}
                <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      Select User to Restrict
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Pick a user by name or email to toggle granular or full bans.
                    </p>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                    <input
                      type="text"
                      value={banSearch}
                      onChange={(e) => setBanSearch(e.target.value)}
                      placeholder="Search user name or email..."
                      className="w-full h-9 pl-9 pr-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800/80 rounded-xl border border-zinc-200 dark:border-zinc-800/80">
                    {selectableBanUsers.length === 0 ? (
                      <div className="p-4 text-xs text-zinc-500 text-center">
                        No eligible users found.
                      </div>
                    ) : (
                      selectableBanUsers.map((u) => {
                        const selected = u.uid === selectedBanUid;
                        const eff = getEffectiveBans(u);
                        const hasBans = isAnyBanFlagOn(eff);
                        return (
                          <button
                            key={u.uid}
                            type="button"
                            onClick={() => selectUserForBan(u)}
                            className={`w-full px-3.5 py-2.5 text-left transition-colors flex items-center justify-between gap-2 ${
                              selected
                                ? 'bg-emerald-600/12 dark:bg-emerald-500/15'
                                : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                {u.displayName || u.email.split('@')[0]}
                              </div>
                              <div className="text-xs font-mono text-zinc-500 truncate">
                                {u.email}
                              </div>
                            </div>
                            {hasBans && (
                              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                                {eff.full ? 'Full Ban' : 'Banned'}
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right Column: Granular Ban Switches + Reason & Duration */}
                <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-5">
                  {!selectedBanUser ? (
                    <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center space-y-2 text-zinc-500">
                      <Ban className="h-7 w-7 text-zinc-400" />
                      <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                        Select a user on the left to manage bans
                      </p>
                      <p className="text-xs max-w-xs">
                        Apply individual restrictions (searching, games, apps, history, settings) or a full ban with optional reason and duration.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800/80">
                        <div>
                          <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                            {selectedBanUser.displayName || selectedBanUser.email}
                          </h3>
                          <p className="text-xs font-mono text-zinc-500">
                            {selectedBanUser.email} · {selectedBanUser.role}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={banBusy}
                          onClick={() => handleUnbanRestore(selectedBanUser)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/12 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600/20 transition-colors"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Unban / Restore Access
                        </button>
                      </div>

                      {/* 6 Granular Toggle Switches */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {BAN_FLAGS.map((flag) => {
                          const on = draftBans[flag.key];
                          return (
                            <div
                              key={flag.key}
                              className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${
                                on
                                  ? 'border-rose-500/40 bg-rose-500/5'
                                  : 'border-zinc-200 dark:border-zinc-800/80 bg-[#FAFAFA] dark:bg-[#0A0C10]/60'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                  {flag.label}
                                </div>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {flag.desc}
                                </div>
                              </div>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={on}
                                disabled={banBusy}
                                onClick={() => void handleToggleDraftBanLive(flag.key)}
                                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
                                  on ? 'bg-rose-600' : 'bg-zinc-300 dark:bg-zinc-700'
                                }`}
                              >
                                <span
                                  className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                                    on ? 'translate-x-6' : 'translate-x-1'
                                  }`}
                                />
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      {/* Optional Reason & Duration */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                            Reason <span className="text-zinc-400">(optional)</span>
                          </label>
                          <input
                            type="text"
                            maxLength={400}
                            value={banReason}
                            onChange={(e) => setBanReason(e.target.value)}
                            placeholder="e.g. Repeated misuse during class"
                            className="w-full h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                            Duration <span className="text-zinc-400">(optional)</span>
                          </label>
                          <div className="flex gap-2">
                            <select
                              value={durationPreset}
                              onChange={(e) => setDurationPreset(e.target.value)}
                              className="flex-1 h-9 px-2.5 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                            >
                              {DURATION_PRESETS.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.label}
                                </option>
                              ))}
                            </select>
                            {durationPreset === 'custom' && (
                              <input
                                type="number"
                                min={1}
                                max={8760}
                                value={customHours}
                                onChange={(e) => setCustomHours(e.target.value)}
                                className="w-20 h-9 px-2.5 rounded-lg text-sm font-mono bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                                aria-label="Custom duration in hours"
                              />
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={banBusy}
                          onClick={handleApplyBans}
                          className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white transition-colors"
                        >
                          {banBusy ? 'Saving...' : 'Save Ban Settings'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Active Bans Per User List with Quick Toggle Switches & Restore Button */}
              <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-4">
                <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
                  <div>
                    <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      Active Bans ({activeBannedUsers.length})
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Flip any restriction switch immediately or restore full access in one click.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                      <input
                        type="text"
                        value={activeBansQuery}
                        onChange={(e) => setActiveBansQuery(e.target.value)}
                        placeholder="Filter active bans..."
                        className="h-8 pl-8 pr-3 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <select
                      value={activeBanFilter}
                      onChange={(e) =>
                        setActiveBanFilter(e.target.value as 'all' | keyof UserBans)
                      }
                      className="h-8 px-2.5 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="all">All ban types</option>
                      <option value="full">Full ban</option>
                      <option value="search">Search ban</option>
                      <option value="games">Games ban</option>
                      <option value="apps">Apps ban</option>
                      <option value="history">History ban</option>
                      <option value="settings">Settings ban</option>
                    </select>
                  </div>
                </div>

                {activeBannedUsers.length === 0 ? (
                  <div className="py-8 text-center text-sm text-zinc-500">
                    No active user bans right now.
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                    {activeBannedUsers.map((u) => {
                      const eff = getEffectiveBans(u);
                      return (
                        <div key={u.uid} className="py-4 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                {u.displayName || u.email.split('@')[0]}
                                <span className="ml-2 text-xs font-mono font-normal text-zinc-500">
                                  {u.email}
                                </span>
                              </div>
                              <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                                {formatRemainingDuration(u.banExpiresAt)}
                                {u.banReason ? ` · Reason: ${u.banReason}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleUnbanRestore(u)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Unban / Restore Access
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {BAN_FLAGS.map((flag) => {
                              const on = eff[flag.key];
                              return (
                                <button
                                  key={flag.key}
                                  type="button"
                                  onClick={() => handleQuickToggleBanFlag(u, flag.key)}
                                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                                    on
                                      ? 'bg-rose-600 border-rose-600 text-white'
                                      : 'bg-transparent border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                                  }`}
                                >
                                  {flag.key === 'full' ? 'Full Ban' : flag.key}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==============================================================
              SECTION 4: ANNOUNCEMENTS & UPDATE LOG SECTION
             ============================================================== */}
          {section === 'announcements' && (
            <div className="space-y-6">
              {/* Top Announcement Bar Live Editor */}
              <form
                onSubmit={handlePushAnnouncement}
                className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      Top Announcement Bar
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Edit, style, toggle on/off, and push live to the top of adamx for every user immediately.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                      {bannerEnabled ? 'Banner ON' : 'Banner OFF'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={bannerEnabled}
                      disabled={bannerSaving}
                      onClick={async () => {
                        const nextEnabled = !bannerEnabled;
                        setBannerEnabled(nextEnabled);
                        if (!nextEnabled || bannerMessage.trim()) {
                          setBannerSaving(true);
                          try {
                            await onSaveAnnouncement({
                              enabled: nextEnabled,
                              message: bannerMessage,
                              style: bannerStyle,
                              linkText: bannerLinkText,
                              linkUrl: bannerLinkUrl,
                            });
                            showToast(
                              'ok',
                              nextEnabled
                                ? 'Announcement banner turned ON live'
                                : 'Announcement banner turned OFF live'
                            );
                          } catch (err) {
                            setBannerEnabled(!nextEnabled);
                            showToast(
                              'err',
                              err instanceof Error
                                ? err.message
                                : 'Failed to toggle banner'
                            );
                          } finally {
                            setBannerSaving(false);
                          }
                        }
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                        bannerEnabled ? 'bg-emerald-600' : 'bg-zinc-300 dark:bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                          bannerEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-zinc-500 mr-1">Style:</span>
                  {(['info', 'warning', 'urgent'] as AnnouncementStyle[]).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={bannerSaving}
                        onClick={async () => {
                          const prevStyle = bannerStyle;
                          setBannerStyle(st);
                          if (bannerEnabled && bannerMessage.trim()) {
                            setBannerSaving(true);
                            try {
                              await onSaveAnnouncement({
                                enabled: bannerEnabled,
                                message: bannerMessage,
                                style: st,
                                linkText: bannerLinkText,
                                linkUrl: bannerLinkUrl,
                              });
                              showToast('ok', `Banner style switched to ${st} live`);
                            } catch (err) {
                              setBannerStyle(prevStyle);
                              showToast(
                                'err',
                                err instanceof Error
                                  ? err.message
                                  : 'Failed to update banner style'
                              );
                            } finally {
                              setBannerSaving(false);
                            }
                          }
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition-colors disabled:opacity-60 ${
                          bannerStyle === st
                            ? st === 'urgent'
                              ? 'bg-rose-600 text-white'
                              : st === 'warning'
                              ? 'bg-amber-500 text-zinc-950'
                              : 'bg-emerald-600 text-white'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {st}
                      </button>
                    )
                  )}
                </div>

                <textarea
                  rows={2}
                  maxLength={400}
                  value={bannerMessage}
                  onChange={(e) => setBannerMessage(e.target.value)}
                  placeholder="Write your live banner message here..."
                  className="w-full rounded-xl p-3 text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    maxLength={80}
                    value={bannerLinkText}
                    onChange={(e) => setBannerLinkText(e.target.value)}
                    placeholder="Optional button/link text (e.g. Read changelog)"
                    className="h-9 px-3 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    maxLength={400}
                    value={bannerLinkUrl}
                    onChange={(e) => setBannerLinkUrl(e.target.value)}
                    placeholder="Optional link URL (e.g. https://...)"
                    className="h-9 px-3 rounded-lg text-xs font-mono bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-zinc-500">
                    {announcement.updatedBy
                      ? `Last pushed by ${announcement.updatedBy} · ${formatRelativeTime(announcement.updatedAt)}`
                      : 'Not pushed yet'}
                  </span>
                  <button
                    type="submit"
                    disabled={bannerSaving}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
                  >
                    {bannerSaving ? 'Pushing...' : 'Push Announcement Live'}
                  </button>
                </div>
              </form>

              {/* Center Update Log Composer & Entries */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSubmitUpdate}
                  className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-3.5 self-start"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      {editingUpdateId ? 'Edit Update Entry' : 'Post Center Update'}
                    </h3>
                    {editingUpdateId && (
                      <button
                        type="button"
                        onClick={resetUpdateForm}
                        className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                      >
                        Cancel edit
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={updTitle}
                    onChange={(e) => setUpdTitle(e.target.value)}
                    placeholder="Update title (e.g. nowgg.fun & Proxy Speed Boost)"
                    className="w-full h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />

                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={updVersion}
                      onChange={(e) => setUpdVersion(e.target.value)}
                      placeholder="Version (v2.4)"
                      className="h-9 px-3 rounded-lg text-xs font-mono bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                    />
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={updDateLabel}
                      onChange={(e) => setUpdDateLabel(e.target.value)}
                      placeholder="Date tag"
                      className="h-9 px-3 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <select
                    value={updCategory}
                    onChange={(e) =>
                      setUpdCategory(e.target.value as UpdateCategory)
                    }
                    className="w-full h-9 px-3 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="feature">Feature</option>
                    <option value="fix">Fix</option>
                    <option value="games">Games</option>
                    <option value="security">Security</option>
                    <option value="announcement">Announcement</option>
                  </select>

                  <textarea
                    rows={5}
                    required
                    maxLength={2000}
                    value={updDescription}
                    onChange={(e) => setUpdDescription(e.target.value)}
                    placeholder="Write patch notes, changes, or announcement details..."
                    className="w-full rounded-xl p-3 text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />

                  <div className="flex items-center gap-4 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={updPinned}
                        onChange={(e) => setUpdPinned(e.target.checked)}
                        className="accent-emerald-600"
                      />
                      Pin to top
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={updPublished}
                        onChange={(e) => setUpdPublished(e.target.checked)}
                        className="accent-emerald-600"
                      />
                      Published
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={updSaving}
                    className="w-full h-9 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
                  >
                    {updSaving
                      ? 'Saving...'
                      : editingUpdateId
                      ? 'Save Changes'
                      : 'Publish Update'}
                  </button>
                </form>

                {/* Existing Update Entries */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2 justify-between">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                      <input
                        type="text"
                        value={updSearch}
                        onChange={(e) => setUpdSearch(e.target.value)}
                        placeholder="Search past updates..."
                        className="w-full h-9 pl-9 pr-3 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                    <select
                      value={updCatFilter}
                      onChange={(e) =>
                        setUpdCatFilter(e.target.value as 'all' | UpdateCategory)
                      }
                      className="h-9 px-2.5 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="all">All categories</option>
                      <option value="feature">Feature</option>
                      <option value="fix">Fix</option>
                      <option value="games">Games</option>
                      <option value="security">Security</option>
                      <option value="announcement">Announcement</option>
                    </select>
                  </div>

                  <div className="space-y-3">
                    {filteredAdminUpdates.length === 0 ? (
                      <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-8 text-center text-sm text-zinc-500">
                        No update log entries yet. Post your first release on the left.
                      </div>
                    ) : (
                      filteredAdminUpdates.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-4 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                                {item.pinned && (
                                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                                    <Pin className="h-3 w-3" /> Pinned ·
                                  </span>
                                )}
                                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                                  {item.version}
                                </span>
                                <span>·</span>
                                <span className="capitalize">{item.category}</span>
                                <span>·</span>
                                <span>{item.dateLabel}</span>
                                {!item.published && (
                                  <span className="text-amber-600 dark:text-amber-400 font-medium">
                                    · Draft
                                  </span>
                                )}
                              </div>
                              <h4 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 mt-1">
                                {item.title}
                              </h4>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleStartEditUpdate(item)}
                                aria-label={`Edit ${item.title}`}
                                className="p-1.5 rounded-md text-zinc-500 hover:text-emerald-600 hover:bg-emerald-500/10"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await onDeleteUpdate(item.id, item.title);
                                      showToast('ok', `Deleted "${item.title}"`);
                                    } catch (err) {
                                      showToast(
                                        'err',
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to delete update'
                                      );
                                    }
                                  }}
                                  aria-label={`Delete ${item.title}`}
                                  className="p-1.5 rounded-md text-zinc-500 hover:text-rose-500 hover:bg-rose-500/10"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed whitespace-pre-line">
                            {item.description}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==============================================================
              SECTION 5: ROLES & PERMISSIONS
             ============================================================== */}
          {section === 'roles' && (
            <RolesSection
              users={users}
              isAdmin={isAdmin}
              isOwner={effectiveOwnerMode}
              currentUid={currentUser.uid}
              canDelegateVerify={canDelegateVerify}
              pendingVerifyRequests={pendingVerifyRequests}
              delegatedGrants={delegatedGrants}
              onChangeRole={async (u, r) => {
                await onUpdateUserRole(u, r);
                showToast('ok', `Updated ${u.email} to ${r}`);
              }}
              onAssignRoleByEmail={async (email, name, role) => {
                await onAssignRoleByEmail(email, name, role);
                showToast('ok', `Assigned ${role} role to ${email}`);
              }}
              onGrantStaffVerify={
                onGrantStaffVerify
                  ? async (email, role) => {
                      const code = await onGrantStaffVerify(email, role);
                      showToast(
                        'ok',
                        `Permanently verified ${email} (active until unverified)`
                      );
                      return code;
                    }
                  : undefined
              }
              onApproveVerifyRequest={
                onApproveVerifyRequest
                  ? async (requestId, approve) => {
                      await onApproveVerifyRequest(requestId, approve);
                      showToast(
                        'ok',
                        approve
                          ? 'Permanently verified staff member live'
                          : 'Declined verification request'
                      );
                    }
                  : undefined
              }
              onRevokeStaffVerify={
                onRevokeStaffVerify
                  ? async (email) => {
                      await onRevokeStaffVerify(email);
                      showToast('ok', `Unverified ${email} — access removed immediately`);
                    }
                  : undefined
              }
              onError={(msg) => showToast('err', msg)}
            />
          )}

          {/* ==============================================================
              SECTION 6: AUDIT / ACTIVITY LOG
             ============================================================== */}
          {section === 'audit' && <AuditLogSection logs={auditLogs} />}

          {/* ==============================================================
              SECTION 7 (EXTRA #1): DOMAIN & SEARCH FILTER
             ============================================================== */}
          {section === 'filters' && (
            <DomainFilterSection
              filters={domainFilters}
              isAdmin={isAdmin}
              onSaveFilters={async (next) => {
                await onSaveDomainFilters(next);
                showToast('ok', 'Browser filter rules saved live');
              }}
              onError={(msg) => showToast('err', msg)}
            />
          )}

          {/* ==============================================================
              SECTION 8 (EXTRA #2): FEATURE SWITCHES & MAINTENANCE
             ============================================================== */}
          {section === 'switches' && (
            <FeatureSwitchesSection
              siteSettings={siteSettings}
              isAdmin={isAdmin}
              onSaveSettings={async (next) => {
                await onSaveSiteSettings(next);
                showToast('ok', 'Global feature switches updated live');
              }}
              onError={(msg) => showToast('err', msg)}
            />
          )}

          {/* ==============================================================
              SECTION 9 (EXTRA #3): APPEALS & ACCESS REQUESTS INBOX
             ============================================================== */}
          {section === 'appeals' && (
            <AppealsInboxSection
              appeals={appeals}
              isAdmin={isAdmin}
              onApproveAndAct={async (appeal, note) => {
                await onApproveAppeal(appeal, note);
                showToast('ok', `Approved request for ${appeal.email}`);
              }}
              onDismissAppeal={async (appeal, note) => {
                await onDismissAppeal(appeal, note);
                showToast('ok', `Dismissed request for ${appeal.email}`);
              }}
              onDeleteAppeal={async (appeal) => {
                await onDeleteAppeal(appeal);
                showToast('ok', `Deleted appeal from ${appeal.email}`);
              }}
              onError={(msg) => showToast('err', msg)}
            />
          )}

          {/* ==============================================================
              SECTION 10 (EXTRA #4): SPOTLIGHT FEATURED LINKS
             ============================================================== */}
          {section === 'spotlight' && (
            <SpotlightSection
              spotlight={spotlight}
              isAdmin={isAdmin}
              onSaveSpotlight={async (items) => {
                await onSaveSpotlight(items);
                showToast('ok', 'Spotlight links published live');
              }}
              onError={(msg) => showToast('err', msg)}
            />
          )}

          {/* ==============================================================
              SECTION 11: LIVE PUBLIC CHAT & MODERATION CONSOLE
             ============================================================== */}
          {section === 'chat' && (
            <PublicChat
              mode="admin"
              currentUserEmail={currentUser.email}
              currentUserName={
                currentUser.displayName || currentUser.email.split('@')[0]
              }
              currentUserRole={
                effectiveOwnerMode || isRainbowOwnerEmail(currentUser.email)
                  ? 'Owner'
                  : isAdmin
                  ? 'Admin'
                  : 'Mod'
              }
              isVerifiedModerator
              authUid={authUid}
              registeredUsers={users}
              slsOwnerPreviewActive={slsOwnerPreviewActive}
              slsBadgeEquipped={slsBadgeEquipped}
              onToggleSlsBadge={onToggleSlsBadge}
              onOpenSlsWelcome={onTestSlsWelcomeGift}
            />
          )}

          {/* ==============================================================
              SECTION 13: SLS OWNER VIP & OWNER PREVIEW TESTER
             ============================================================== */}
          {section === 'sls' && effectiveOwnerMode && (
            <div className="space-y-6">
              {/* Permanent SLS Owner Account Card */}
              <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="h-14 w-14 rounded-xl overflow-hidden bg-black ring-1 ring-red-500/55 shadow-[0_0_20px_rgba(220,38,38,0.28)] shrink-0">
                      <img
                        src={SLS_BADGE_IMAGE_URL}
                        alt="SLS Owner Crest"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                        Permanent SLS Owner Account
                      </h2>
                      <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                        {SLS_OWNER_EMAIL} · Trusted Admin · Permanent SLS Owner VIP
                      </p>
                    </div>
                  </div>

                  {!isSlsUserWhitelisted ? (
                    <button
                      type="button"
                      disabled={whitelistingSls}
                      onClick={async () => {
                        setWhitelistingSls(true);
                        try {
                          await onUpsertWhitelist({
                            email: SLS_OWNER_EMAIL,
                            displayName: 'SLS Owner',
                            note: 'Trusted Admin · Permanent SLS Owner VIP',
                            active: true,
                          });
                          showToast('ok', `Whitelisted ${SLS_OWNER_EMAIL}`);
                        } catch (err) {
                          showToast(
                            'err',
                            err instanceof Error ? err.message : 'Failed to whitelist account.'
                          );
                        } finally {
                          setWhitelistingSls(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {whitelistingSls ? 'Whitelisting...' : `Whitelist ${SLS_OWNER_EMAIL}`}
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      Whitelisted · Ready on join
                    </span>
                  )}
                </div>

                <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80 text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-500 dark:text-zinc-400">Welcome Gift Experience</span>
                    <span className="font-medium text-zinc-900 dark:text-zinc-100 text-right">
                      Auto-opens Gift unwrap &amp; Welcome SLS Owner modal when joining adamx
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-500 dark:text-zinc-400">SLS Username Badge</span>
                    <span className="font-medium text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5">
                      <span>Permanent · Shown next to username</span>
                      <SlsOwnerBadge size="xs" />
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-500 dark:text-zinc-400">Staff Role</span>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      Trusted Admin (Permanent standalone admin access)
                    </span>
                  </div>
                </div>
              </div>

              {/* Owner Test & Preview Mode Card */}
              <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 max-w-xl">
                    <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                      Owner Preview &amp; Test Mode
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      Test the exact SLS Owner welcome gift icon, unwrap modal, and SLS username badge on your own account. Deactivating preview only turns it off for you —{' '}
                      <span className="font-mono text-zinc-700 dark:text-zinc-300">{SLS_OWNER_EMAIL}</span>{' '}
                      keeps SLS Owner permanently.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!onToggleSlsOwnerPreview) return;
                      const next = !slsOwnerPreviewActive;
                      onToggleSlsOwnerPreview(next);
                      showToast(
                        'ok',
                        next
                          ? 'SLS Owner preview activated. Welcome gift launched.'
                          : 'SLS Owner preview deactivated for your session.'
                      );
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      slsOwnerPreviewActive
                        ? 'bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-800 dark:hover:bg-zinc-700 text-white border border-zinc-700'
                        : 'bg-red-600 hover:bg-red-500 text-white'
                    }`}
                  >
                    <Gift className="h-3.5 w-3.5" />
                    {slsOwnerPreviewActive ? 'Deactivate SLS Preview' : 'Activate SLS Preview'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-zinc-200 dark:border-zinc-800/80">
                  <div className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                    <span>Your live preview:</span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {currentUser.displayName || currentUser.email.split('@')[0]}
                    </span>
                    {slsOwnerPreviewActive && slsBadgeEquipped && <SlsOwnerBadge size="sm" />}
                    {!slsOwnerPreviewActive && (
                      <span className="text-zinc-400 dark:text-zinc-500">· Preview off</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onTestSlsWelcomeGift && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!slsOwnerPreviewActive && onToggleSlsOwnerPreview) {
                            onToggleSlsOwnerPreview(true);
                          } else {
                            onTestSlsWelcomeGift();
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-red-600/12 border border-red-500/35 text-red-700 dark:text-red-300 hover:bg-red-600/20 transition-colors whitespace-nowrap"
                      >
                        <Gift className="h-3.5 w-3.5" />
                        Test Welcome Gift
                      </button>
                    )}

                    {slsOwnerPreviewActive && onToggleSlsBadge && (
                      <button
                        type="button"
                        onClick={onToggleSlsBadge}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-red-500/40 transition-colors whitespace-nowrap"
                      >
                        <span>{slsBadgeEquipped ? 'Hide Preview Badge' : 'Show Preview Badge'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==============================================================
              SECTION 11B: CUSTOMER SUPPORT STAFF QUEUE
             ============================================================== */}
          {section === 'support' && (
            <div className="h-[680px] min-h-[540px] rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B]">
              <SupportView
                mode="admin"
                currentUserEmail={currentUser.email}
                currentUserName={
                  currentUser.displayName || currentUser.email.split('@')[0]
                }
                isVerifiedModerator
              />
            </div>
          )}

          {/* ==============================================================
              SECTION 12: LIVE POLLS & RESULTS
             ============================================================== */}
          {section === 'polls' && (
            <AdminPollsSection
              livePolls={livePolls}
              users={users}
              actorName={
                currentUser.displayName || currentUser.email.split('@')[0]
              }
              onPollMutated={onPollMutated}
              onPollDeleted={onPollDeleted}
              onToast={showToast}
            />
          )}
          {/* ==============================================================
              SECTION 13: TERMS OF COPYING STRIKES
             ============================================================== */}
          {section === 'strikes' && onIssueCopyStrike && onReviewCopyStrike && onDeleteCopyStrike && (
            <CopyStrikesAdminSection
              strikes={copyStrikes}
              users={users}
              isAdmin={isAdmin}
              isOwner={effectiveOwnerMode}
              prefillEmail={strikePrefillEmail}
              onClearPrefill={() => setStrikePrefillEmail('')}
              onIssueStrike={onIssueCopyStrike}
              onReviewStrike={onReviewCopyStrike}
              onDeleteStrike={onDeleteCopyStrike}
              onToast={showToast}
            />
          )}

          {/* ==============================================================
              SECTION 14: ADMIN-ONLY NUKE PANEL
             ============================================================== */}
          {section === 'nuke' && isAdmin && (
            <NukePanelSection
              users={users}
              whitelist={whitelist}
              isAdmin={isAdmin}
              isOwner={effectiveOwnerMode}
              sandboxPreviewMode={sandboxPreviewMode}
              onToast={showToast}
            />
          )}
        </div>
      </div>
    </div>
  );
}
