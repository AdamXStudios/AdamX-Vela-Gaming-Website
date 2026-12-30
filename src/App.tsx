import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  EyeOff,
  FileWarning,
  Ghost,
  Headphones,
  Menu,
  MessageSquare,
  RefreshCw,
  Search,
  Shield,
  X,
} from 'lucide-react';
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import type {
  AnnouncementData,
  AppealRecord,
  AuditLogEntry,
  BookmarkItem,
  BrowserTab,
  CopyStrikeRecord,
  CursorStyleId,
  DomainFilterConfig,
  GameItem,
  HistoryItem,
  LivePoll,
  SiteSettingsConfig,
  SpotlightConfig,
  UpdateEntry,
  UserRecord,
  UserRole,
  VelaSettings,
  WhitelistEntry,
  WorkspaceView,
} from './types';
import {
  CHEMISTRY_CLOAK_FAVICON,
  CLOAK_PRESETS,
  applyTabCloak,
  extractDisplayDomain,
  isChemistryDisguiseEmail,
} from './lib/proxy';
import {
  DEFAULT_SETTINGS,
  addGamePlaytime,
  clearAllVelaData,
  loadBookmarks,
  loadFavoriteGames,
  loadGamePlaytime,
  loadHistory,
  loadRecentGames,
  loadSettings,
  type GamePlaytimeMap,
  type importVelaBackup,
  loadSetupCompleted,
  loadTutorialCompleted,
  saveBookmarks,
  saveFavoriteGames,
  saveHistory,
  saveRecentGames,
  saveSettings,
  saveSetupCompleted,
  saveTutorialCompleted,
} from './lib/storage';
import {
  resetVelaProxySession,
  syncVelaServiceWorker,
  type ProxySwStatus,
} from './lib/proxySw';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  FIREBASE_QUOTA_LOCKED,
  auth,
  checkFirestoreQuotaPreFlight,
  db,
  googleProvider,
  isFirestoreQuotaDegraded,
  logFirestoreError,
  markFirestoreQuotaDegraded,
  OperationType,
  subscribeQuotaDegraded,
} from './lib/firebase';
import {
  DEFAULT_ANNOUNCEMENT,
  DEFAULT_BANS,
  DEFAULT_DOMAIN_FILTERS,
  DEFAULT_SITE_SETTINGS,
  DEFAULT_SPOTLIGHT,
  assignRoleByEmail,
  banUserByEmail,
  checkBuiltInSafetyFilter,
  checkContentFilter,
  clearEmailSession,
  createUpdateEntry,
  deleteAppealRecord,
  deleteCopyStrike,
  deleteUserRecord,
  deleteWhitelistEntry,
  editUpdateEntry,
  emailToKey,
  ensureEmailProfile,
  getEffectiveBans,
  isBootstrappedAdminEmail,
  isCopyStrikeOpen,
  isOwnerEmail,
  isPreWhitelistedEmail,
  isStandaloneAdminEmail,
  isStandaloneModEmail,
  issueCopyStrike,
  loadSavedEmailSession,
  normalizeEmail,
  parseAnnouncementDoc,
  parseAppealDoc,
  parseAuditDoc,
  parseCopyStrikeDoc,
  parseDomainFiltersDoc,
  parseSiteSettingsDoc,
  parseSpotlightDoc,
  parseUpdateDoc,
  parseUserDoc,
  parseWhitelistDoc,
  removeUpdateEntry,
  resolveAppeal,
  reviewCopyStrike,
  saveAnnouncement,
  saveDomainFilters,
  saveEmailSession,
  saveSiteSettings,
  saveSpotlightConfig,
  submitAppeal,
  submitCopyStrikeProof,
  syncServerClock,
  updateUserBans,
  updateUserPresence,
  updateUserRole,
  upsertWhitelistEntry,
  type SavedEmailSession,
} from './lib/adamxService';
import { Sidebar } from './components/Sidebar';
import { BrowserWorkspace } from './components/BrowserWorkspace';
import { GamesHub } from './components/GamesHub';
import { AppsDirectory } from './components/AppsDirectory';
import { HistoryView } from './components/HistoryView';
import { PanicDisguise } from './components/PanicDisguise';
import { EmailAccessGate, type GateMode } from './components/EmailAccessGate';
import { CopyStrikeScreen } from './components/CopyStrikeScreen';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { FirebaseQuotaBanner } from './components/FirebaseQuotaBanner';
import { StaffAcceptanceModal } from './components/StaffAcceptanceModal';
import { SlsOwnerWelcomeModal } from './components/SlsOwnerWelcomeModal';
import {
  hasSeenSlsWelcome,
  isPermanentSlsOwnerEmail,
  markSlsWelcomeSeen,
  readSlsBadgeEquipped,
  readSlsOwnerPreviewEnabled,
  SLS_STATE_EVENT,
  writeSlsBadgeEquipped,
  writeSlsOwnerPreviewEnabled,
} from './lib/slsOwner';
import { TesterSandboxBar } from './components/TesterSandboxBar';
import { isRainbowOwnerEmail } from './lib/ownerBadge';
import {
  isTestingSandboxEmail,
  readTesterRoleMode,
  readTesterSlsPreviewEnabled,
  TESTER_SANDBOX_EVENT,
  writeTesterRoleMode,
  writeTesterSlsPreviewEnabled,
  type TesterRoleMode,
} from './lib/testerSandbox';
import {
  OutdatedVersionBanner,
  OutdatedVersionModal,
} from './components/OutdatedVersionPrompt';
import { CLIENT_APP_VERSION } from './lib/appVersion';
import {
  RestrictedSectionView,
  UpdatesFeedView,
} from './components/UpdatesFeedView';
import type { AdminSectionId } from './components/AdminPanel';
import {
  FakeBanOverlay,
  FakeLightspeedOverlay,
  FakeSystemUpdateOverlay,
  PrankNotificationStack,
  type FakeBanConfig,
  type FakeLightspeedConfig,
  type FakeUpdateConfig,
  type PrankNotificationItem,
  type PrankNotificationStyle,
} from './components/troll/TrollOverlays';
import { FirebaseLockedView } from './components/FirebaseLockedView';
import { CustomCursor } from './components/CustomCursor';
import { CommandPalette } from './components/CommandPalette';
import {
  FOCUS_TIMER_PRESETS,
  FocusTimerModal,
  formatCountdownMmSs,
  playSoftTimerChime,
  type FocusTimerPreset,
} from './components/FocusTimerModal';

const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const AdminPanel = lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const PublicChat = lazy(() =>
  import('./components/chat/PublicChat').then((m) => ({ default: m.PublicChat }))
);
const SupportView = lazy(() =>
  import('./components/SupportView').then((m) => ({ default: m.SupportView }))
);
const PollsView = lazy(() =>
  import('./components/PollsView').then((m) => ({ default: m.PollsView }))
);
const SoundboardView = lazy(() =>
  import('./components/SoundboardView').then((m) => ({ default: m.SoundboardView }))
);
const TrollPanelView = lazy(() =>
  import('./components/troll/TrollPanelView').then((m) => ({ default: m.TrollPanelView }))
);
const GameRequestsModal = lazy(() =>
  import('./components/GameRequestsModal').then((m) => ({ default: m.GameRequestsModal }))
);
const QuickNotesModal = lazy(() =>
  import('./components/QuickNotesModal').then((m) => ({ default: m.QuickNotesModal }))
);
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal }))
);
const WorkspaceTutorial = lazy(() =>
  import('./components/WorkspaceTutorial').then((m) => ({
    default: m.WorkspaceTutorial,
  }))
);
const ProxysView = lazy(() =>
  import('./components/ProxysView').then((m) => ({
    default: m.ProxysView,
  }))
);
const LightspeedCheckerView = lazy(() =>
  import('./components/LightspeedCheckerView').then((m) => ({
    default: m.LightspeedCheckerView,
  }))
);
const ProxyIframesView = lazy(() =>
  import('./components/ProxyIframesView').then((m) => ({
    default: m.ProxyIframesView,
  }))
);
const StudyStudioView = lazy(() =>
  import('./components/StudyStudioView').then((m) => ({
    default: m.StudyStudioView,
  }))
);
import { NukeRuntimeOverlay } from './components/NukeRuntimeOverlay';
import type { TutorialStage } from './components/WorkspaceTutorial';
import { soundboardEngine } from './lib/soundboardEngine';
import { trollAudio } from './lib/trollAudio';
import {
  fetchTrollState,
  subscribePublicTrollListener,
  subscribeTrollStream,
  type TrollBroadcastEvent,
  type TrollServerState,
} from './lib/trollService';
import { StaffVerificationCard } from './components/StaffVerificationCard';
import { SetupWizard } from './components/setup/SetupWizard';
import {
  fetchLivePolls,
  subscribeLivePollsStream,
} from './lib/pollsService';
import {
  subscribeChatActivityAlerts,
  type ChatActivityAlert,
  type ChatMentionAlert,
} from './lib/chatService';
import {
  isAlertTargetingUser,
  playPingNotificationSound,
  showBrowserMentionNotification,
} from './lib/chatMentions';
import type { ChatChannelId } from './components/chat/chatTypes';
import {
  subscribeStaffSupportAlerts,
  type SupportStaffAlert,
} from './lib/supportService';
import type { SupportWorkspaceTab } from './components/chat/SupportDesk';
import {
  approveOrDenyVerifyRequest,
  autoClaimPermanentStaffSession,
  executeDelegatedAdminAction,
  fetchDelegatedAdminSnapshot,
  fetchOwnerDelegationState,
  grantStaffVerification,
  refreshOwnerLeaseAndState,
  reportLivePresence,
  revokeStaffVerification,
  setActiveDelegatedSession,
  subscribeDelegatedAdminStream,
  syncOwnerAdminMirror,
  type DelegatedAdminSnapshot,
  type DelegatedStaffSession,
  type OwnerDelegationState,
  type OwnerStaffGrantSummary,
} from './lib/staffVerifyService';

function createTab(url = '', title = 'New Tab'): BrowserTab {
  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    url,
    frameUrl: url,
    history: [url],
    historyIndex: 0,
    isLoading: Boolean(url),
    reloadNonce: 0,
  };
}

const VIEW_LABELS: Record<WorkspaceView, string> = {
  browser: 'Browser',
  proxys: 'Proxys',
  'proxy-iframes': 'Proxy Iframes',
  lightspeed: 'Lightspeed Block Checker',
  games: 'Games',
  apps: 'Apps',
  soundboard: 'Soundboard',
  'study-tools': 'Study Studio',
  troll: 'Troll Panel',
  chat: 'Public Chat',
  support: 'Support',
  polls: 'Live Polls',
  updates: 'Updates',
  history: 'History',
  settings: 'Settings',
  admin: 'Admin Panel',
};

function getVerifiedGoogleEmail(user: User | null): string {
  if (!user) return '';
  const googleProviderData = user.providerData?.find(
    (p) => p?.providerId === 'google.com' && Boolean(p?.email)
  );
  const rawEmail = user.email || googleProviderData?.email || '';
  if (!rawEmail) return '';
  if (!user.emailVerified && !googleProviderData) return '';
  return normalizeEmail(rawEmail);
}

export default function App() {
  const [settings, setSettings] = useState<VelaSettings>(() => loadSettings());
  const [showSetup, setShowSetup] = useState<boolean>(() => !loadSetupCompleted());
  const [setupIsReplay, setSetupIsReplay] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState<boolean>(
    () => loadSetupCompleted() && !loadTutorialCompleted()
  );
  const [tutorialStage, setTutorialStage] = useState<TutorialStage>('intro');
  const [swStatus, setSwStatus] = useState<ProxySwStatus>('registering');
  const [swBootstrapped, setSwBootstrapped] = useState(false);
  const [activeView, setActiveView] = useState<WorkspaceView>(() => {
    const start = loadSettings().defaultStartView;
    if (
      start === 'browser' ||
      start === 'proxys' ||
      start === 'proxy-iframes' ||
      start === 'lightspeed' ||
      start === 'games' ||
      start === 'apps' ||
      start === 'soundboard' ||
      start === 'study-tools' ||
      start === 'troll' ||
      start === 'chat' ||
      start === 'support' ||
      start === 'polls'
    ) {
      return start;
    }
    return 'browser';
  });
  const [proxysCount, setProxysCount] = useState(0);
  const [adminInitialSection, setAdminInitialSection] =
    useState<AdminSectionId>('sessions');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [panicActive, setPanicActive] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [gameRequestsOpen, setGameRequestsOpen] = useState(false);
  const [gameRequestsInitialTitle, setGameRequestsInitialTitle] = useState('');
  const [quickNotesOpen, setQuickNotesOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);

  // Focus / Study Pomodoro Timer (single lightweight 1s interval only while running)
  const [focusTimerOpen, setFocusTimerOpen] = useState(false);
  const [focusPresetId, setFocusPresetId] = useState<FocusTimerPreset['id']>('focus');
  const [focusTotalSec, setFocusTotalSec] = useState(25 * 60);
  const [focusRemainingSec, setFocusRemainingSec] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);
  const [focusSoundEnabled, setFocusSoundEnabled] = useState(true);
  const [focusCompletedCount, setFocusCompletedCount] = useState(0);

  // --- Email-Only Session (works on school accounts) + Optional Google Auth (for Admin Panel) ---
  const [emailSession, setEmailSession] = useState<SavedEmailSession | null>(
    () => loadSavedEmailSession()
  );
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [whitelistQuotaBlocked, setWhitelistQuotaBlocked] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [lastCheckMsg, setLastCheckMsg] = useState<string | null>(null);

  const [ownProfile, setOwnProfile] = useState<UserRecord | null>(null);
  const [ownWhitelist, setOwnWhitelist] = useState<WhitelistEntry | null>(null);
  const [ownAdminRole, setOwnAdminRole] = useState<UserRole | null>(null);
  const [ownCopyStrike, setOwnCopyStrike] = useState<CopyStrikeRecord | null>(null);
  const [warningStrikeModalOpen, setWarningStrikeModalOpen] = useState(false);

  // Global live adamx state (subscribed immediately even before email sign-in)
  const [announcement, setAnnouncement] =
    useState<AnnouncementData>(DEFAULT_ANNOUNCEMENT);
  const [updates, setUpdates] = useState<UpdateEntry[]>([]);
  const [livePolls, setLivePolls] = useState<LivePoll[]>([]);
  const [pollsLoading, setPollsLoading] = useState(true);
  const [pollsLiveConnected, setPollsLiveConnected] = useState(false);

  // Admin-only Troll Panel server-authoritative state + global live prank receiver
  const [trollState, setTrollState] = useState<TrollServerState | null>(null);
  const [activeTrollOverlay, setActiveTrollOverlay] = useState<
    | { type: 'ban'; config: FakeBanConfig }
    | { type: 'lightspeed'; config: FakeLightspeedConfig }
    | { type: 'update'; config: FakeUpdateConfig }
    | null
  >(null);
  const [activeTrollNotifications, setActiveTrollNotifications] = useState<
    PrankNotificationItem[]
  >([]);
  const [trollCursorForcedDefault, setTrollCursorForcedDefault] = useState(false);
  const trollCursorTimerRef = useRef<number | null>(null);
  const forceDefaultCursorTemporarily = useCallback((durationMs = 10000) => {
    setTrollCursorForcedDefault(true);
    if (trollCursorTimerRef.current) {
      window.clearTimeout(trollCursorTimerRef.current);
    }
    trollCursorTimerRef.current = window.setTimeout(() => {
      setTrollCursorForcedDefault(false);
      trollCursorTimerRef.current = null;
    }, durationMs);
  }, []);
  const [chatPopupAlert, setChatPopupAlert] = useState<ChatActivityAlert | null>(
    null
  );
  const [chatMentionAlerts, setChatMentionAlerts] = useState<ChatMentionAlert[]>([]);
  const [chatUnreadPings, setChatUnreadPings] = useState<number>(0);
  const [requestedChatChannel, setRequestedChatChannel] =
    useState<ChatChannelId | null>(null);
  const [staffSupportAlerts, setStaffSupportAlerts] = useState<SupportStaffAlert[]>(
    []
  );
  const [supportUnreadAlertsCount, setSupportUnreadAlertsCount] =
    useState<number>(0);
  const [requestedSupportTab, setRequestedSupportTab] =
    useState<SupportWorkspaceTab | null>(null);
  const chatPopupTimerRef = useRef<number | null>(null);
  const activeViewRef = useRef<WorkspaceView>(activeView);
  const panicActiveRef = useRef<boolean>(panicActive);
  useEffect(() => {
    activeViewRef.current = activeView;
    if (activeView === 'chat') {
      setChatPopupAlert(null);
      setChatMentionAlerts([]);
      setChatUnreadPings(0);
      if (chatPopupTimerRef.current) {
        window.clearTimeout(chatPopupTimerRef.current);
        chatPopupTimerRef.current = null;
      }
    }
    if (activeView === 'support') {
      setSupportUnreadAlertsCount(0);
    }
  }, [activeView]);
  useEffect(() => {
    panicActiveRef.current = panicActive;
  }, [panicActive]);
  const [siteSettings, setSiteSettings] = useState<SiteSettingsConfig>(
    DEFAULT_SITE_SETTINGS
  );
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [quotaDegraded, setQuotaDegraded] = useState<boolean>(() =>
    isFirestoreQuotaDegraded()
  );
  const [staffAnnouncementOpen, setStaffAnnouncementOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('adamx_staff_acceptance_seen_v1') !== '1';
    } catch {
      return true;
    }
  });
  const handleDismissStaffAnnouncement = useCallback(() => {
    setStaffAnnouncementOpen(false);
    try {
      localStorage.setItem('adamx_staff_acceptance_seen_v1', '1');
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, []);
  const [outdatedVersion, setOutdatedVersion] = useState(false);
  const [latestAppVersion, setLatestAppVersion] = useState<string | null>(null);
  const [outdatedModalDismissed, setOutdatedModalDismissed] = useState(false);
  const initialBuildIdRef = useRef<string | null>(null);
  const lastVersionCheckAtRef = useRef<number>(0);
  const lastFirestorePresenceWriteRef = useRef<number>(0);

  useEffect(() => subscribeQuotaDegraded(setQuotaDegraded), []);

  // Clean up cache-busting query param after a refresh
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('_r')) {
        url.searchParams.delete('_r');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore history errors
    }
  }, []);

  // Watch for newer server deployments / stale client bundles and prompt outdated users to refresh
  useEffect(() => {
    let cancelled = false;
    const checkAppVersion = async (force = false) => {
      if (cancelled) return;
      const now = Date.now();
      if (!force && now - lastVersionCheckAtRef.current < 15_000) return;
      lastVersionCheckAtRef.current = now;
      try {
        const res = await fetch('/api/app-version', { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          ok?: boolean;
          version?: string;
          buildId?: string;
        };
        if (cancelled || !data.ok) return;
        const serverVersion = typeof data.version === 'string' ? data.version : '';
        const serverBuildId = typeof data.buildId === 'string' ? data.buildId : '';
        if (serverVersion) setLatestAppVersion(serverVersion);

        if (serverVersion && serverVersion !== CLIENT_APP_VERSION) {
          setOutdatedVersion(true);
          return;
        }
        if (serverBuildId) {
          if (!initialBuildIdRef.current) {
            initialBuildIdRef.current = serverBuildId;
          } else if (initialBuildIdRef.current !== serverBuildId) {
            setOutdatedVersion(true);
          }
        }
      } catch {
        // Ignore transient offline errors
      }
    };

    void checkAppVersion(true);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkAppVersion(false);
      }
    }, 60_000);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkAppVersion(false);
      }
    };

    const onVitePreloadError = () => {
      setOutdatedVersion(true);
    };

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('vite:preloadError', onVitePreloadError);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('vite:preloadError', onVitePreloadError);
    };
  }, []);

  // Re-open the outdated-version reminder modal after 3 minutes if the user clicked "Remind Me Later"
  useEffect(() => {
    if (!outdatedVersion || !outdatedModalDismissed) return;
    const timer = window.setTimeout(() => {
      setOutdatedModalDismissed(false);
    }, 3 * 60 * 1000);
    return () => window.clearTimeout(timer);
  }, [outdatedVersion, outdatedModalDismissed]);

  // Keep the Firebase quota limit notification bar in sync live (uses shared 5-min server cache; zero extra Firestore reads)
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED) return;
    let cancelled = false;
    const syncQuotaStatus = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        const res = await fetch('/api/access-check', { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { ok?: boolean; quotaDegraded?: boolean };
        if (!cancelled && data.ok && typeof data.quotaDegraded === 'boolean') {
          markFirestoreQuotaDegraded(data.quotaDegraded);
        }
      } catch {
        // Ignore transient network errors
      }
    };
    const timer = window.setInterval(() => {
      void syncQuotaStatus();
    }, 3 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
  const [domainFilters, setDomainFilters] = useState<DomainFilterConfig>(
    DEFAULT_DOMAIN_FILTERS
  );
  const [spotlight, setSpotlight] =
    useState<SpotlightConfig>(DEFAULT_SPOTLIGHT);
  const [liveFilterNotice, setLiveFilterNotice] = useState<string | null>(null);
  const [banClockMs, setBanClockMs] = useState<number>(() => Date.now());

  // Admin-only live collections
  const [allUsers, setAllUsers] = useState<UserRecord[]>([]);
  const [allWhitelist, setAllWhitelist] = useState<WhitelistEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [allAppeals, setAllAppeals] = useState<AppealRecord[]>([]);
  const [allCopyStrikes, setAllCopyStrikes] = useState<CopyStrikeRecord[]>([]);

  // Owner-delegated staff verification (held strictly in JS/React memory)
  const [delegatedSession, setDelegatedSession] =
    useState<DelegatedStaffSession | null>(null);
  const [ownerDelegation, setOwnerDelegation] = useState<OwnerDelegationState>({
    leaseActive: false,
    leaseExpiresAt: 0,
    pendingRequests: [],
    grants: [],
  });
  const sponsorPreserveEmailRef = useRef(false);
  const ownerVerifyStrictRef = useRef(false);
  const serverUpdatedAtRef = useRef({
    siteSettings: 0,
    announcement: 0,
    domainFilters: 0,
    spotlight: 0,
    ownWhitelist: 0,
    ownProfile: 0,
    ownCopyStrike: 0,
  });
  const [standaloneRetryTick, setStandaloneRetryTick] = useState(0);

  // Multi-tab browser state
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [createTab()]);
  const [activeTabId, setActiveTabId] = useState<string>(() => '');
  const currentTabId = tabs.some((t) => t.id === activeTabId)
    ? activeTabId
    : tabs[0]?.id ?? '';

  // Local user data
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() =>
    loadBookmarks()
  );
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    if (loadSettings().clearHistoryOnLoad) {
      saveHistory([]);
      return [];
    }
    return loadHistory();
  });
  const [favoriteGames, setFavoriteGames] = useState<string[]>(() =>
    loadFavoriteGames()
  );
  const [recentGames, setRecentGames] = useState<string[]>(() =>
    loadRecentGames()
  );
  const [gamePlaytime, setGamePlaytime] = useState<GamePlaytimeMap>(() =>
    loadGamePlaytime()
  );

  // Live gn-math/html catalog
  const [games, setGames] = useState<GameItem[]>([]);
  const [gamesLoading, setGamesLoading] = useState(true);
  const [gamesError, setGamesError] = useState<string | null>(null);
  const [gamesSource, setGamesSource] = useState<string>('gn-math/html');
  const [activeGame, setActiveGame] = useState<GameItem | null>(null);

  // Sync dark/light mode, accent color palette, and motion preference on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', settings.theme === 'dark');
    const accent = settings.accentColor ?? 'emerald';
    if (accent === 'emerald') {
      root.removeAttribute('data-accent');
    } else {
      root.setAttribute('data-accent', accent);
    }
    if (settings.reducedAnimations) {
      root.setAttribute('data-reduced-motion', 'true');
    } else {
      root.removeAttribute('data-reduced-motion');
    }
  }, [settings.theme, settings.accentColor, settings.reducedAnimations]);

  // Listen for Firebase Google Auth state (used for Admin / Moderator verification)
  useEffect(() => {
    const authFallbackTimer = window.setTimeout(() => {
      setAuthReady(true);
    }, 4000);
    const unsub = onAuthStateChanged(auth, async (user) => {
      window.clearTimeout(authFallbackTimer);
      setAuthUser(user);
      setAuthReady(true);
      if (user?.email) {
        const normalized = normalizeEmail(user.email);
        const name = user.displayName?.trim() || normalized.split('@')[0];
        const saved = loadSavedEmailSession();
        const preserveSponsoredEmail =
          sponsorPreserveEmailRef.current &&
          Boolean(saved?.email) &&
          normalizeEmail(saved!.email) !== normalized &&
          isBootstrappedAdminEmail(normalized);

        const preserveOwnerGateOnMismatch =
          ownerVerifyStrictRef.current && !isBootstrappedAdminEmail(normalized);

        if (!preserveSponsoredEmail && !preserveOwnerGateOnMismatch) {
          const nextSession: SavedEmailSession = {
            email: normalized,
            displayName: name,
          };
          saveEmailSession(nextSession);
          setEmailSession(nextSession);
          setDelegatedSession(null);
          setActiveDelegatedSession(null);
        }
        if (!(await checkFirestoreQuotaPreFlight())) {
          await ensureEmailProfile({
            email: normalized,
            displayName: name,
            isVerifiedRootAdmin:
              Boolean(user.emailVerified) && isBootstrappedAdminEmail(normalized),
            authUid: user.uid,
          });
        }
      }
    });
    return () => {
      window.clearTimeout(authFallbackTimer);
      unsub();
    };
  }, []);

  // Effective identity (prefers active typed email session or Google user email)
  const verifiedGoogleEmail = getVerifiedGoogleEmail(authUser);
  const effectiveEmail = normalizeEmail(
    emailSession?.email || verifiedGoogleEmail || authUser?.email || ''
  );
  const effectiveUserKey = effectiveEmail ? emailToKey(effectiveEmail) : '';

  const isGoogleVerifiedForSession = Boolean(
    verifiedGoogleEmail && verifiedGoogleEmail === effectiveEmail
  );

  const isRootAdminEmail = isBootstrappedAdminEmail(effectiveEmail);
  const isOwnerAccount = isOwnerEmail(effectiveEmail);
  const isStandaloneAdmin = isStandaloneAdminEmail(effectiveEmail);
  const isStandaloneMod = isStandaloneModEmail(effectiveEmail);
  const isStandaloneStaff = isStandaloneAdmin || isStandaloneMod;
  const isVerifiedOwner = isGoogleVerifiedForSession && isRootAdminEmail;
  const ownerNeedsGoogleSignIn =
    !FIREBASE_QUOTA_LOCKED && isRootAdminEmail && !isVerifiedOwner;
  const isGoogleVerifiedAdmin =
    isVerifiedOwner || (isGoogleVerifiedForSession && ownAdminRole === 'admin');
  const isGoogleVerifiedModerator =
    isGoogleVerifiedAdmin ||
    (isGoogleVerifiedForSession && ownAdminRole === 'moderator');

  // Owner signed in with Google on this device to sponsor a promoted staff member without replacing their session
  const isSponsorVerifiedForSession = Boolean(
    authUser &&
      authUser.emailVerified &&
      isBootstrappedAdminEmail(authUser.email || '') &&
      !isRootAdminEmail &&
      (ownProfile?.role === 'admin' || ownProfile?.role === 'moderator')
  );

  const isFirebaseStaffSession =
    isGoogleVerifiedModerator || isSponsorVerifiedForSession;

  // Remotely verified by Owner via live approval or Staff Verification Code — or permanent Standalone Admin/Mod (works with ZERO Google Auth)
  const isDelegatedForSession = Boolean(
    !isRootAdminEmail &&
      !isFirebaseStaffSession &&
      delegatedSession &&
      normalizeEmail(delegatedSession.email) === effectiveEmail &&
      Date.now() < delegatedSession.expiresAt
  );

  const demotedByOwner = !isOwnerAccount && ownProfile?.role === 'viewer';
  const demotedToModByOwner = !isOwnerAccount && ownProfile?.role === 'moderator';

  const isVerifiedAdmin =
    !demotedByOwner &&
    !demotedToModByOwner &&
    (isGoogleVerifiedAdmin ||
      (isSponsorVerifiedForSession && ownProfile?.role === 'admin') ||
      (isDelegatedForSession && (delegatedSession!.role === 'admin' || isStandaloneAdmin)));

  // Both Owners (adamfavipad@gmail.com via Google Sign-In & 516749@bsd48.org via standalone Owner session) sit above regular Admins
  const isOwnerLevel =
    isVerifiedOwner || (isOwnerAccount && !isRootAdminEmail && isVerifiedAdmin);

  const isVerifiedModerator =
    !demotedByOwner &&
    (isVerifiedAdmin ||
      isGoogleVerifiedModerator ||
      (isSponsorVerifiedForSession && ownProfile?.role === 'moderator') ||
      (isDelegatedForSession && (delegatedSession!.role === 'moderator' || isStandaloneMod)));

  const effectiveAuthUid =
    isFirebaseStaffSession && authUser
      ? authUser.uid
      : isDelegatedForSession
      ? effectiveUserKey
      : null;

  const verifiedByOwnerEmail = isDelegatedForSession
    ? delegatedSession!.verifiedBy
    : isSponsorVerifiedForSession
    ? normalizeEmail(authUser?.email || BOOTSTRAPPED_ADMIN_EMAIL)
    : null;

  // Show Admin Panel nav tab if verified Owner, active standalone staff, or has an admin/mod role
  const hasAdminOrModRole =
    !demotedByOwner &&
    (isOwnerLevel ||
      isStandaloneStaff ||
      ownAdminRole === 'admin' ||
      ownAdminRole === 'moderator' ||
      (!isRootAdminEmail &&
        (ownProfile?.role === 'admin' || ownProfile?.role === 'moderator')) ||
      isDelegatedForSession);

  const effectiveRole: UserRole = demotedByOwner
    ? 'viewer'
    : isOwnerLevel ||
        (!demotedToModByOwner &&
          (isStandaloneAdmin ||
            ownAdminRole === 'admin' ||
            (!isRootAdminEmail && ownProfile?.role === 'admin') ||
            (isDelegatedForSession && delegatedSession!.role === 'admin')))
      ? 'admin'
      : demotedToModByOwner ||
        isStandaloneMod ||
        ownAdminRole === 'moderator' ||
        (!isRootAdminEmail && ownProfile?.role === 'moderator') ||
        (isDelegatedForSession && delegatedSession!.role === 'moderator')
      ? 'moderator'
      : 'viewer';

  // Keep memory-only delegated session synchronized with active email
  useEffect(() => {
    if (
      delegatedSession &&
      (normalizeEmail(delegatedSession.email) !== effectiveEmail ||
        isFirebaseStaffSession ||
        isRootAdminEmail)
    ) {
      setDelegatedSession(null);
      setActiveDelegatedSession(null);
    }
  }, [delegatedSession, effectiveEmail, isFirebaseStaffSession, isRootAdminEmail]);

  // Permanent Owner-delegated verification: auto-unlock on load & instantly lock if Owner unverifies
  const delegatedSessionRef = useRef<DelegatedStaffSession | null>(null);
  delegatedSessionRef.current = delegatedSession;

  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED) return;
    if (!effectiveEmail || !effectiveUserKey || isRootAdminEmail || isFirebaseStaffSession) {
      return;
    }

    let cancelled = false;
    let claiming = false;
    let retryTimer: number | null = null;
    let retryCount = 0;

    const tryAutoClaim = async () => {
      if (cancelled || claiming) return;
      claiming = true;
      try {
        const claimed = await autoClaimPermanentStaffSession(effectiveEmail);
        if (cancelled) return;
        if (claimed) {
          setActiveDelegatedSession(claimed);
          setDelegatedSession(claimed);
          setAuthError(null);
        } else if (isStandaloneStaff && retryCount < 3) {
          retryCount += 1;
          retryTimer = window.setTimeout(() => {
            void tryAutoClaim();
          }, 1500);
        }
      } finally {
        claiming = false;
      }
    };

    // Immediate server-side check (handles school networks blocking Firestore WebChannel too)
    void tryAutoClaim();

    // Standalone admins & moderators are permanently authorized by the server.
    // Regular viewers do not need a permanent live Firestore staffGrants listener — only attach when
    // the user holds an active delegated session or is on the Admin verification screen.
    if (
      isStandaloneStaff ||
      !settingsLoaded ||
      quotaDegraded ||
      (!delegatedSessionRef.current && activeView !== 'admin')
    ) {
      return () => {
        cancelled = true;
        if (retryTimer !== null) window.clearTimeout(retryTimer);
      };
    }

    const unsubGrant = onSnapshot(
      doc(db, 'staffGrants', effectiveUserKey),
      (snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as Record<string, unknown>;
          const active = data.active !== false;
          const grantRole = data.role === 'admin' ? 'admin' : 'moderator';
          if (active) {
            const current = delegatedSessionRef.current;
            const needsClaim =
              !current ||
              normalizeEmail(current.email) !== effectiveEmail ||
              current.role !== grantRole ||
              Date.now() > current.expiresAt - 60_000;
            if (needsClaim) {
              void tryAutoClaim();
            }
          } else {
            setDelegatedSession(null);
            setActiveDelegatedSession(null);
          }
        } else if (!snap.metadata.fromCache) {
          // Grant was deleted (Owner clicked Unverify) — lock immediately
          if (delegatedSessionRef.current) {
            setDelegatedSession(null);
            setActiveDelegatedSession(null);
            setAuthError(
              'Your Owner verification was removed by the Owner.'
            );
          }
        }
      },
      () => {
        // Fallback already triggered via tryAutoClaim() above
      }
    );

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      unsubGrant();
    };
  }, [effectiveEmail, effectiveUserKey, isRootAdminEmail, isStandaloneStaff, isFirebaseStaffSession, standaloneRetryTick, settingsLoaded, quotaDegraded, activeView]);

  // Auto-expire temporary bans live to the exact second without page reload
  useEffect(() => {
    const exp = ownProfile?.banExpiresAt || 0;
    if (!exp || exp <= Date.now()) return;
    const remaining = exp - Date.now();
    // Cap timeout at 60s chunks to avoid 32-bit timer overflow on long durations
    const delay = Math.min(remaining + 250, 60_000);
    const id = window.setTimeout(() => {
      setBanClockMs(Date.now());
    }, delay);
    return () => window.clearTimeout(id);
  }, [ownProfile?.banExpiresAt, banClockMs]);

  const effectiveBans = useMemo(() => {
    void banClockMs;
    return effectiveRole === 'admin'
      ? { ...DEFAULT_BANS }
      : getEffectiveBans(ownProfile);
  }, [effectiveRole, ownProfile, banClockMs]);

  // Single source of truth: `/whitelist/{emailKey}` (plus Google-verified Owner, standalone staff, & verified staff)
  // Never allow unverified adamfavipad@gmail.com to bypass owner verification!
  const isWhitelisted =
    isVerifiedOwner ||
    isStandaloneStaff ||
    (!isRootAdminEmail &&
      (ownAdminRole === 'admin' ||
        ownAdminRole === 'moderator' ||
        isDelegatedForSession ||
        !siteSettings.requireWhitelist ||
        Boolean(ownWhitelist?.active) ||
        (isPreWhitelistedEmail(effectiveEmail) && !(ownWhitelist && !ownWhitelist.active))));

  // Global config hydration: use shared server-cached /api/access-check for all visitors & admins
  // (zero direct client Firestore reads or always-on onSnapshot streams; Admin saves update state immediately).
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED) {
      setSettingsLoaded(true);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const resp = await fetch('/api/access-check', { cache: 'no-store' });
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as {
          siteSettings?: Record<string, unknown> | null;
          announcement?: Record<string, unknown> | null;
          domainFilters?: Record<string, unknown> | null;
          spotlight?: Record<string, unknown> | null;
          quotaDegraded?: boolean;
        };
        if (cancelled) return;
        if (typeof data.quotaDegraded === 'boolean') {
          markFirestoreQuotaDegraded(data.quotaDegraded);
        }
        if (data.siteSettings) {
          const parsed = parseSiteSettingsDoc(data.siteSettings);
          if (parsed.updatedAt >= serverUpdatedAtRef.current.siteSettings) {
            serverUpdatedAtRef.current.siteSettings = parsed.updatedAt;
            setSiteSettings(parsed);
          }
        }
        if (data.domainFilters) {
          const parsed = parseDomainFiltersDoc(data.domainFilters);
          if (parsed.updatedAt >= serverUpdatedAtRef.current.domainFilters) {
            serverUpdatedAtRef.current.domainFilters = parsed.updatedAt;
            setDomainFilters(parsed);
          }
        }
        if (data.spotlight) {
          const parsed = parseSpotlightDoc(data.spotlight);
          if (parsed.updatedAt >= serverUpdatedAtRef.current.spotlight) {
            serverUpdatedAtRef.current.spotlight = parsed.updatedAt;
            setSpotlight(parsed);
          }
        }
        if (data.announcement) {
          const parsed = parseAnnouncementDoc(data.announcement);
          if (parsed.updatedAt >= serverUpdatedAtRef.current.announcement) {
            serverUpdatedAtRef.current.announcement = parsed.updatedAt;
            setAnnouncement(parsed);
          }
        }
      } catch {
        // Keep defaults / existing state on network failure
      } finally {
        if (!cancelled) setSettingsLoaded(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Real-time Live Polls subscription (SSE + initial snapshot)
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED || !effectiveEmail || !isWhitelisted) {
      setLivePolls([]);
      setPollsLoading(false);
      setPollsLiveConnected(false);
      return;
    }

    let cancelled = false;
    setPollsLoading(true);

    void fetchLivePolls(effectiveEmail)
      .then(({ polls }) => {
        if (cancelled) return;
        setLivePolls(polls);
        setPollsLoading(false);
      })
      .catch(() => {
        if (!cancelled) setPollsLoading(false);
      });

    const unsubscribe = subscribeLivePollsStream(effectiveEmail, {
      onSnapshot: (polls) => {
        if (cancelled) return;
        setLivePolls(polls);
        setPollsLoading(false);
      },
      onConnectionChange: (connected) => {
        if (!cancelled) setPollsLiveConnected(connected);
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [effectiveEmail, isWhitelisted]);

  const openPollsCount = useMemo(
    () => livePolls.filter((poll) => poll.effectiveStatus === 'open').length,
    [livePolls]
  );

  // Helpers to render Troll overlays & notifications (used both locally and by 516749@bsd48.org live broadcasts)
  const triggerLocalTrollOverlay = useCallback(
    (type: 'ban' | 'lightspeed' | 'update', payload: Record<string, unknown>) => {
      if (type === 'ban') {
        setActiveTrollOverlay({
          type: 'ban',
          config: {
            reason: String(payload.reason || 'Suspicious activity detected.'),
            warningMessage: String(
              payload.warningMessage ||
                'Access to workspace tools has been temporarily restricted.'
            ),
            durationSeconds: Math.max(5, Number(payload.durationSeconds) || 300),
            caseId: String(payload.caseId || 'ADX-4092'),
          },
        });
      } else if (type === 'lightspeed') {
        setActiveTrollOverlay({
          type: 'lightspeed',
          config: {
            blockedUrl: String(
              payload.blockedUrl || 'https://arcade.unblocked-portal.example'
            ),
            category: String(payload.category || 'Games & Entertainment'),
            policyNote: String(
              payload.policyNote ||
                'This website has been blocked by your classroom filter policy.'
            ),
            organizationName: String(
              payload.organizationName || 'Classroom Relay Web Filter'
            ),
          },
        });
      } else {
        setActiveTrollOverlay({
          type: 'update',
          config: {
            style: payload.style === 'windows' ? 'windows' : 'chromeos',
            headline: String(payload.headline || 'Updating your Chromebook'),
            subMessage: String(
              payload.subMessage ||
                "Please keep your device plugged in and don't close the lid."
            ),
            speedSeconds: Math.max(8, Number(payload.speedSeconds) || 35),
          },
        });
      }
    },
    []
  );

  const pushTrollNotificationItem = useCallback(
    (payload: Record<string, unknown>, burst = false) => {
      const styleRaw = String(payload.style || 'security');
      const validStyles: PrankNotificationStyle[] = [
        'system',
        'security',
        'achievement',
        'message',
        'battery',
      ];
      const style: PrankNotificationStyle = validStyles.includes(
        styleRaw as PrankNotificationStyle
      )
        ? (styleRaw as PrankNotificationStyle)
        : 'security';

      const pushOne = (item: Omit<PrankNotificationItem, 'id' | 'createdAt'>) => {
        const next: PrankNotificationItem = {
          ...item,
          id: `pn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: Date.now(),
        };
        setActiveTrollNotifications((prev) => [next, ...prev].slice(0, 5));
        trollAudio.play('notification_ping');
      };

      const base = {
        title: String(payload.title || 'System Alert'),
        description: String(payload.description || 'New notification received.'),
        appLabel: String(payload.appLabel || 'Classroom Relay'),
        style,
      };
      pushOne(base);
      if (burst) {
        window.setTimeout(() => {
          pushOne({
            title: 'Security Policy Synced',
            description: 'Automated classroom check completed on this device.',
            appLabel: base.appLabel,
            style: 'system',
          });
        }, 350);
        window.setTimeout(() => {
          pushOne({
            title: 'Session Activity Logged',
            description: 'Current browser tab activity was synced with your district dashboard.',
            appLabel: base.appLabel,
            style: 'security',
          });
        }, 700);
      }
    },
    []
  );

  // Real-time Troll receiver: verified admins get full state + events; signed-in users get read-only event delivery
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED) {
      setTrollState(null);
      return;
    }

    let cancelled = false;

    const handleIncomingEvent = (evt: TrollBroadcastEvent) => {
      if (cancelled) return;
      if (evt.action === 'reset_remote') {
        trollAudio.stopAll();
        setActiveTrollOverlay(null);
        setActiveTrollNotifications([]);
        setTrollCursorForcedDefault(false);
        if (trollCursorTimerRef.current) {
          window.clearTimeout(trollCursorTimerRef.current);
          trollCursorTimerRef.current = null;
        }
        return;
      }
      if (evt.action === 'ban' || evt.action === 'lightspeed' || evt.action === 'update') {
        triggerLocalTrollOverlay(evt.action, evt.payload);
        return;
      }
      if (evt.action === 'notification' || evt.action === 'notification_burst') {
        pushTrollNotificationItem(evt.payload, evt.action === 'notification_burst');
        return;
      }
      if (evt.action === 'sound') {
        forceDefaultCursorTemporarily(10000);
        const soundId = String(evt.payload.soundId || 'airhorn');
        // Strictly honor audio opt-in without revealing anything when muted
        trollAudio.play(soundId);
      }
    };

    if (isVerifiedAdmin) {
      void fetchTrollState()
        .then((st) => {
          if (!cancelled) setTrollState(st);
        })
        .catch(() => {
          // SSE stream will deliver state once connected
        });

      const unsub = subscribeTrollStream({
        onState: (st) => {
          if (!cancelled) setTrollState(st);
        },
        onEvent: handleIncomingEvent,
      });

      return () => {
        cancelled = true;
        unsub();
      };
    }

    setTrollState(null);
    if (!effectiveEmail) return;

    const unsubPublic = subscribePublicTrollListener({
      email: effectiveEmail,
      displayName: emailSession?.displayName || authUser?.displayName || '',
      onEvent: handleIncomingEvent,
    });

    return () => {
      cancelled = true;
      unsubPublic();
    };
  }, [
    isVerifiedAdmin,
    effectiveEmail,
    emailSession?.displayName,
    authUser?.displayName,
    triggerLocalTrollOverlay,
    pushTrollNotificationItem,
    forceDefaultCursorTemporarily,
  ]);

  // Global chat activity & real-time @ping mention notification subscription
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED || !effectiveEmail) {
      setChatPopupAlert(null);
      setChatMentionAlerts([]);
      return;
    }

    const myEmail = normalizeEmail(effectiveEmail);
    const myUserKey = emailToKey(myEmail);
    const unsub = subscribeChatActivityAlerts(
      (alert) => {
        if (panicActiveRef.current) return;
        if (activeViewRef.current === 'chat') return;
        if (alert.senderEmail && normalizeEmail(alert.senderEmail) === myEmail) {
          return;
        }
        setChatPopupAlert(alert);
        if (chatPopupTimerRef.current) {
          window.clearTimeout(chatPopupTimerRef.current);
        }
        chatPopupTimerRef.current = window.setTimeout(() => {
          setChatPopupAlert(null);
          chatPopupTimerRef.current = null;
        }, 9000);
      },
      (mentionAlert) => {
        if (panicActiveRef.current) return;
        if (
          !isAlertTargetingUser(
            mentionAlert,
            myEmail,
            myUserKey,
            isVerifiedModerator
          )
        ) {
          return;
        }
        // When user is already viewing Public Chat, PublicChat's WebSocket handles sound & cross-channel alerts
        if (activeViewRef.current === 'chat') return;

        playPingNotificationSound();
        setChatUnreadPings((prev) => Math.min(99, prev + 1));
        setChatMentionAlerts((prev) => {
          if (prev.some((a) => a.id === mentionAlert.id)) return prev;
          return [mentionAlert, ...prev].slice(0, 3);
        });
        window.setTimeout(() => {
          setChatMentionAlerts((prev) =>
            prev.filter((a) => a.id !== mentionAlert.id)
          );
        }, 11_000);

        if (typeof document !== 'undefined' && document.hidden) {
          showBrowserMentionNotification({
            title: `${mentionAlert.senderUsername} pinged you in #${mentionAlert.channelId}`,
            body: mentionAlert.preview,
            tag: mentionAlert.id,
            onClick: () => {
              setRequestedChatChannel(mentionAlert.channelId);
              setActiveView('chat');
              setActiveGame(null);
              setTheaterMode(false);
            },
          });
        }
      }
    );

    return () => {
      unsub();
      if (chatPopupTimerRef.current) {
        window.clearTimeout(chatPopupTimerRef.current);
        chatPopupTimerRef.current = null;
      }
    };
  }, [effectiveEmail, isVerifiedModerator]);

  // Global real-time live support notifications for ALL admins & moderators
  const isStaffForSupportAlerts =
    hasAdminOrModRole || isVerifiedModerator || isRootAdminEmail;

  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED || !effectiveEmail || !isStaffForSupportAlerts) {
      setStaffSupportAlerts([]);
      setSupportUnreadAlertsCount(0);
      return;
    }

    const myEmail = normalizeEmail(effectiveEmail);
    const unsub = subscribeStaffSupportAlerts({
      email: myEmail,
      isVerifiedStaff: isVerifiedModerator,
      onReady: ({ escalatedCount }) => {
        if (escalatedCount > 0 && activeViewRef.current !== 'support') {
          setSupportUnreadAlertsCount((prev) =>
            prev > 0 ? prev : Math.min(99, escalatedCount)
          );
        }
      },
      onAlert: (alert) => {
        if (panicActiveRef.current) return;
        const isSelfAlert =
          Boolean(alert.requesterEmail) &&
          normalizeEmail(alert.requesterEmail) === myEmail;
        if (isSelfAlert && activeViewRef.current === 'support') {
          return;
        }

        playPingNotificationSound();
        if (activeViewRef.current !== 'support') {
          setSupportUnreadAlertsCount((prev) => Math.min(99, prev + 1));
        }

        setStaffSupportAlerts((prev) => {
          if (prev.some((a) => a.id === alert.id)) return prev;
          return [alert, ...prev].slice(0, 3);
        });

        window.setTimeout(() => {
          setStaffSupportAlerts((prev) =>
            prev.filter((a) => a.id !== alert.id)
          );
        }, 14_000);

        if (typeof document !== 'undefined' && document.hidden) {
          const badgeTitle =
            alert.kind === 'human_escalation'
              ? `Live Support Escalation (${alert.ticketNumber})`
              : alert.kind === 'live_request'
              ? 'Live Support Needed Now'
              : alert.kind === 'member_reply'
              ? `Live Reply on ${alert.ticketNumber}`
              : `New Support Ticket (${alert.ticketNumber})`;
          showBrowserMentionNotification({
            title: `${badgeTitle} · ${alert.requesterName}`,
            body: alert.preview || alert.summary,
            tag: alert.id,
            onClick: () => {
              setRequestedSupportTab('staff-queue');
              setActiveView('support');
              setActiveGame(null);
              setTheaterMode(false);
            },
          });
        }
      },
    });

    return () => {
      unsub();
    };
  }, [effectiveEmail, isStaffForSupportAlerts, isVerifiedModerator]);

  // Ensure profile exists when returning with a saved email session (skip unverified Owner claim)
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED || !settingsLoaded || quotaDegraded) return;
    if (!effectiveEmail || (isRootAdminEmail && !isVerifiedOwner)) return;
    void ensureEmailProfile({
      email: effectiveEmail,
      displayName: emailSession?.displayName || authUser?.displayName || '',
      isVerifiedRootAdmin: isVerifiedOwner,
      authUid: authUser?.uid,
    });
  }, [effectiveEmail, isRootAdminEmail, isVerifiedOwner, authUser?.uid, settingsLoaded, quotaDegraded]);

  // Server-verified access check (bypasses school firewalls blocking firestore.googleapis.com
  // and prevents empty local-cache snapshots from falsely showing "Waiting for approval")
  const checkAccessViaServer = useCallback(
    async (
      emailToCheck: string,
      opts?: { manual?: boolean }
    ): Promise<boolean> => {
      const clean = normalizeEmail(emailToCheck);
      if (!clean) return false;
      if (opts?.manual) {
        setCheckingStatus(true);
        setLastCheckMsg(null);
      }
      try {
        const resp = await fetch(
          `/api/access-check?email=${encodeURIComponent(clean)}${opts?.manual ? '&fresh=1' : ''}`,
          { cache: 'no-store' }
        );
        if (!resp.ok) {
          if (opts?.manual) {
            setLastCheckMsg('Could not reach the server to verify whitelist.');
          }
          return false;
        }
        const data = (await resp.json()) as {
          ok?: boolean;
          email?: string;
          whitelist?: Record<string, unknown> | null;
          whitelistError?: string | null;
          user?: Record<string, unknown> | null;
          copyStrike?: Record<string, unknown> | null;
          siteSettings?: Record<string, unknown> | null;
          settingsError?: string | null;
          announcement?: Record<string, unknown> | null;
          domainFilters?: Record<string, unknown> | null;
          spotlight?: Record<string, unknown> | null;
          quotaDegraded?: boolean;
          checkedAt?: number;
        };
        if (!data.ok) return false;
        if (typeof data.quotaDegraded === 'boolean') {
          markFirestoreQuotaDegraded(data.quotaDegraded);
        }

        if (typeof data.checkedAt === 'number') {
          syncServerClock(data.checkedAt);
        }

        if (data.siteSettings) {
          const parsed = parseSiteSettingsDoc(data.siteSettings);
          serverUpdatedAtRef.current.siteSettings = Math.max(
            serverUpdatedAtRef.current.siteSettings,
            parsed.updatedAt
          );
          setSiteSettings(parsed);
          setSettingsLoaded(true);
        } else if (!data.settingsError) {
          setSiteSettings(DEFAULT_SITE_SETTINGS);
          setSettingsLoaded(true);
        } else if (data.quotaDegraded) {
          // Keep existing/default safe settings (requireWhitelist: true) instead of hanging forever on loading
          setSettingsLoaded(true);
        }

        if (data.announcement) {
          const parsed = parseAnnouncementDoc(data.announcement);
          serverUpdatedAtRef.current.announcement = Math.max(
            serverUpdatedAtRef.current.announcement,
            parsed.updatedAt
          );
          setAnnouncement(parsed);
        }
        if (data.domainFilters) {
          const parsed = parseDomainFiltersDoc(data.domainFilters);
          serverUpdatedAtRef.current.domainFilters = Math.max(
            serverUpdatedAtRef.current.domainFilters,
            parsed.updatedAt
          );
          setDomainFilters(parsed);
        }
        if (data.spotlight) {
          const parsed = parseSpotlightDoc(data.spotlight);
          serverUpdatedAtRef.current.spotlight = Math.max(
            serverUpdatedAtRef.current.spotlight,
            parsed.updatedAt
          );
          setSpotlight(parsed);
        }

        if (data.user && typeof data.user.id === 'string') {
          const parsedUser = parseUserDoc(data.user.id, data.user);
          serverUpdatedAtRef.current.ownProfile = Math.max(
            serverUpdatedAtRef.current.ownProfile,
            parsedUser.updatedAt
          );
          setOwnProfile(parsedUser);
        }

        if (data.copyStrike && typeof data.copyStrike.id === 'string') {
          const parsedStrike = parseCopyStrikeDoc(
            data.copyStrike.id,
            data.copyStrike
          );
          serverUpdatedAtRef.current.ownCopyStrike = Math.max(
            serverUpdatedAtRef.current.ownCopyStrike,
            parsedStrike.updatedAt
          );
          setOwnCopyStrike(parsedStrike);
        } else if ('copyStrike' in data && data.copyStrike === null) {
          serverUpdatedAtRef.current.ownCopyStrike = Date.now();
          setOwnCopyStrike(null);
        }

        if (!data.whitelistError) {
          setWhitelistQuotaBlocked(false);
          if (data.whitelist && typeof data.whitelist.id === 'string') {
            const parsedWl = parseWhitelistDoc(data.whitelist.id, data.whitelist);
            serverUpdatedAtRef.current.ownWhitelist = Math.max(
              serverUpdatedAtRef.current.ownWhitelist,
              parsedWl.updatedAt
            );
            setOwnWhitelist(parsedWl);
            if (opts?.manual) {
              setLastCheckMsg(
                parsedWl.active
                  ? 'Approved! Unlocking adamx...'
                  : `Whitelist entry for ${clean} is currently paused by an admin.`
              );
            }
          } else {
            serverUpdatedAtRef.current.ownWhitelist = Date.now();
            setOwnWhitelist(null);
            if (opts?.manual) {
              setLastCheckMsg(
                `Checked server just now — ${clean} is not on the whitelist yet.`
              );
            }
          }
          return true;
        }

        const isQuotaErr = Boolean(
          data.quotaDegraded || /quota|429|limit/i.test(data.whitelistError)
        );
        if (isQuotaErr) {
          setWhitelistQuotaBlocked(true);
        }
        if (opts?.manual) {
          setLastCheckMsg(
            isQuotaErr
              ? 'Firebase has reached its daily data limit right now, so new whitelist entries cannot be checked until it resets.'
              : `Unable to verify whitelist (${data.whitelistError}).`
          );
        }
        // When Firebase quota is exhausted, resolve the loading state immediately instead of hanging forever
        return isQuotaErr;
      } catch {
        if (opts?.manual) {
          setLastCheckMsg('Network error checking whitelist. Please try again.');
        }
        return false;
      } finally {
        if (opts?.manual) {
          setCheckingStatus(false);
        }
      }
    },
    []
  );

  // Per-email server-verified access check (only resets when the active email actually changes — never on quotaDegraded flips!)
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED) {
      setAccessChecked(true);
      setWhitelistQuotaBlocked(false);
      return;
    }
    setOwnProfile(null);
    setOwnWhitelist(null);
    setOwnCopyStrike(null);
    setWarningStrikeModalOpen(false);
    setWhitelistQuotaBlocked(false);
    setAccessChecked(false);
    setLastCheckMsg(null);
    serverUpdatedAtRef.current.ownWhitelist = 0;
    serverUpdatedAtRef.current.ownProfile = 0;
    serverUpdatedAtRef.current.ownCopyStrike = 0;

    if (!effectiveEmail || !effectiveUserKey) {
      setOwnAdminRole(null);
      setAccessChecked(true);
      return;
    }

    let cancelled = false;

    // Immediate server-verified check so whitelisted users, cached sessions, & standalone staff unlock right away
    void checkAccessViaServer(effectiveEmail).then((resolved) => {
      if (cancelled) return;
      if (resolved || isFirestoreQuotaDegraded()) {
        setAccessChecked(true);
      }
    });

    // Unconditional safety fallback timer so "Checking adamx whitelist..." can NEVER hang indefinitely
    const safetyTimer = window.setTimeout(() => {
      if (!cancelled) {
        setAccessChecked(true);
        setSettingsLoaded(true);
      }
    }, 6000);

    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
    };
  }, [effectiveEmail, effectiveUserKey, checkAccessViaServer]);

  // Quota-lean Firestore listener for pending whitelist approval ONLY:
  // Once whitelisted (or for Owner/staff), zero per-user onSnapshot listeners are attached —
  // server-cached /api/access-check handles profile/ban/strike checks without burning reads.
  useEffect(() => {
    if (
      FIREBASE_QUOTA_LOCKED ||
      !effectiveEmail ||
      !effectiveUserKey ||
      !settingsLoaded ||
      quotaDegraded ||
      isVerifiedOwner ||
      isStandaloneStaff ||
      isWhitelisted
    ) {
      return;
    }

    let cancelled = false;
    const unsubWhitelist = onSnapshot(
      doc(db, 'whitelist', effectiveUserKey),
      (snap) => {
        if (cancelled) return;
        setWhitelistQuotaBlocked(false);
        if (snap.exists()) {
          const parsed = parseWhitelistDoc(
            snap.id,
            snap.data() as Record<string, unknown>
          );
          if (parsed.updatedAt >= serverUpdatedAtRef.current.ownWhitelist) {
            setOwnWhitelist(parsed);
          }
        } else if (!snap.metadata.fromCache) {
          if (serverUpdatedAtRef.current.ownWhitelist === 0) {
            setOwnWhitelist(null);
          }
        }
        setAccessChecked(true);
      },
      (err) => {
        logFirestoreError(
          err,
          OperationType.GET,
          `whitelist/${effectiveUserKey}`
        );
        if (!cancelled) {
          void checkAccessViaServer(effectiveEmail).finally(() => {
            if (!cancelled) setAccessChecked(true);
          });
        }
      }
    );

    return () => {
      cancelled = true;
      unsubWhitelist();
    };
  }, [
    effectiveEmail,
    effectiveUserKey,
    checkAccessViaServer,
    settingsLoaded,
    quotaDegraded,
    isVerifiedOwner,
    isStandaloneStaff,
    isWhitelisted,
  ]);

  // Live-enforce Domain & Search Filters on ALREADY-OPEN tabs immediately
  useEffect(() => {
    if (effectiveRole === 'admin') return;
    let firstViolation: string | null = null;
    setTabs((prev) => {
      let changed = false;
      const next = prev.map((tab) => {
        if (!tab.url) return tab;
        const violation = checkContentFilter(tab.url, tab.url, domainFilters);
        if (!violation) return tab;
        changed = true;
        if (!firstViolation) firstViolation = violation;
        return {
          ...tab,
          url: '',
          frameUrl: '',
          title: 'New Tab',
          isLoading: false,
        };
      });
      return changed ? next : prev;
    });
    if (firstViolation) {
      setLiveFilterNotice(firstViolation);
    }
  }, [domainFilters, effectiveRole]);

  // Live-close active game session if Games are disabled or user is banned from Games
  useEffect(() => {
    if (
      activeGame &&
      ((effectiveRole !== 'admin' && !siteSettings.allowGames) ||
        (!isOwnerLevel && effectiveBans.games))
    ) {
      setActiveGame(null);
    }
  }, [activeGame, effectiveRole, isOwnerLevel, siteSettings.allowGames, effectiveBans.games]);

  // Listen to own `/admins/{emailKey}` doc ONLY when Google-verified non-owner
  useEffect(() => {
    if (
      FIREBASE_QUOTA_LOCKED ||
      !settingsLoaded ||
      quotaDegraded ||
      isVerifiedOwner ||
      !isGoogleVerifiedForSession ||
      !effectiveUserKey
    ) {
      setOwnAdminRole(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'admins', effectiveUserKey),
      (snap) => {
        if (snap.exists()) {
          const r = snap.data().role;
          setOwnAdminRole(r === 'admin' || r === 'moderator' ? r : null);
        } else {
          setOwnAdminRole(null);
        }
      },
      (err) =>
        logFirestoreError(err, OperationType.GET, `admins/${effectiveUserKey}`)
    );
    return () => unsub();
  }, [isVerifiedOwner, isGoogleVerifiedForSession, effectiveUserKey, settingsLoaded, quotaDegraded]);

  // Updates feed (lazy one-time cached getDocs instead of permanent onSnapshot — only fetched on Updates/Admin tabs)
  const updatesFetchedAtRef = useRef<number>(0);
  const loadUpdatesFeed = useCallback(
    async (force = false) => {
      if (FIREBASE_QUOTA_LOCKED || !settingsLoaded || quotaDegraded || !effectiveEmail) return;
      if (isDelegatedForSession) return;
      const now = Date.now();
      if (!force && updatesFetchedAtRef.current > 0 && now - updatesFetchedAtRef.current < 10 * 60_000) {
        return;
      }
      try {
        const updatesQuery = isFirebaseStaffSession
          ? query(collection(db, 'updates'), limit(40))
          : query(
              collection(db, 'updates'),
              where('published', '==', true),
              limit(30)
            );
        const snap = await getDocs(updatesQuery);
        const list = snap.docs
          .map((d) => parseUpdateDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return b.createdAt - a.createdAt;
          });
        updatesFetchedAtRef.current = Date.now();
        setUpdates(list);
      } catch (err) {
        logFirestoreError(err, OperationType.LIST, 'updates');
      }
    },
    [effectiveEmail, isFirebaseStaffSession, isDelegatedForSession, settingsLoaded, quotaDegraded]
  );

  useEffect(() => {
    if (activeView !== 'updates' && activeView !== 'admin') return;
    void loadUpdatesFeed(false);
  }, [activeView, loadUpdatesFeed]);

  // Admin / Moderator directory (lazy one-time cached getDocs — ONLY loads when Admin Panel is open!
  // Eliminates the ~1,250-read burst that previously fired immediately on Owner login.)
  type AdminCollectionKey = 'users' | 'whitelist' | 'auditLogs' | 'appeals' | 'copyStrikes';
  const adminDirectoryFetchedAtRef = useRef<number>(0);
  const adminDirectoryInFlightRef = useRef<boolean>(false);
  const [adminDirectoryLoading, setAdminDirectoryLoading] = useState(false);

  const loadAdminDirectory = useCallback(
    async (force = false, collections?: AdminCollectionKey[]) => {
      if (FIREBASE_QUOTA_LOCKED || !settingsLoaded || quotaDegraded || !isFirebaseStaffSession) {
        return;
      }
      const isFull = !collections || collections.length === 0;
      const now = Date.now();
      if (
        isFull &&
        !force &&
        adminDirectoryFetchedAtRef.current > 0 &&
        now - adminDirectoryFetchedAtRef.current < 5 * 60_000
      ) {
        return;
      }
      if (isFull && adminDirectoryInFlightRef.current) return;
      const targets = new Set<AdminCollectionKey>(
        collections && collections.length > 0
          ? collections
          : ['users', 'whitelist', 'auditLogs', 'appeals', 'copyStrikes']
      );

      if (isFull) {
        adminDirectoryInFlightRef.current = true;
        setAdminDirectoryLoading(true);
      }

      try {
        const tasks: Array<Promise<void>> = [];

        if (targets.has('users')) {
          tasks.push(
            getDocs(query(collection(db, 'users'), limit(200)))
              .then((snap) => {
                const parsed = snap.docs.map((d) =>
                  parseUserDoc(
                    d.id,
                    d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>
                  )
                );
                const byEmail = new Map<string, UserRecord>();
                for (const u of parsed) {
                  const norm = normalizeEmail(u.email);
                  if (!norm) continue;
                  const existing = byEmail.get(norm);
                  if (!existing) {
                    byEmail.set(norm, u);
                    continue;
                  }
                  const canonical = u.uid === emailToKey(norm) ? u : existing;
                  const freshest = u.lastActiveAt >= existing.lastActiveAt ? u : existing;
                  byEmail.set(norm, {
                    ...canonical,
                    online: freshest.online,
                    currentSection: freshest.currentSection || canonical.currentSection,
                    lastActivity: freshest.lastActivity || canonical.lastActivity,
                    lastActiveAt: freshest.lastActiveAt,
                  });
                }
                setAllUsers(Array.from(byEmail.values()));
              })
              .catch((err) => logFirestoreError(err, OperationType.LIST, 'users'))
          );
        }

        if (targets.has('whitelist')) {
          tasks.push(
            getDocs(query(collection(db, 'whitelist'), limit(200)))
              .then((snap) => {
                setAllWhitelist(
                  snap.docs.map((d) =>
                    parseWhitelistDoc(d.id, d.data() as Record<string, unknown>)
                  )
                );
              })
              .catch((err) => logFirestoreError(err, OperationType.LIST, 'whitelist'))
          );
        }

        if (targets.has('auditLogs')) {
          tasks.push(
            getDocs(query(collection(db, 'auditLogs'), limit(60)))
              .then((snap) => {
                setAuditLogs(
                  snap.docs
                    .map((d) =>
                      parseAuditDoc(d.id, d.data() as Record<string, unknown>)
                    )
                    .sort((a, b) => b.createdAt - a.createdAt)
                );
              })
              .catch((err) => logFirestoreError(err, OperationType.LIST, 'auditLogs'))
          );
        }

        if (targets.has('appeals')) {
          tasks.push(
            getDocs(query(collection(db, 'appeals'), limit(60)))
              .then((snap) => {
                setAllAppeals(
                  snap.docs
                    .map((d) =>
                      parseAppealDoc(d.id, d.data() as Record<string, unknown>)
                    )
                    .sort((a, b) => b.createdAt - a.createdAt)
                );
              })
              .catch((err) => logFirestoreError(err, OperationType.LIST, 'appeals'))
          );
        }

        if (targets.has('copyStrikes')) {
          tasks.push(
            getDocs(query(collection(db, 'copyStrikes'), limit(60)))
              .then((snap) => {
                setAllCopyStrikes(
                  snap.docs
                    .map((d) =>
                      parseCopyStrikeDoc(
                        d.id,
                        d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>
                      )
                    )
                    .sort((a, b) => b.updatedAt - a.updatedAt)
                );
              })
              .catch((err) => logFirestoreError(err, OperationType.LIST, 'copyStrikes'))
          );
        }

        await Promise.all(tasks);
        if (isFull) {
          adminDirectoryFetchedAtRef.current = Date.now();
        }
      } finally {
        if (isFull) {
          adminDirectoryInFlightRef.current = false;
          setAdminDirectoryLoading(false);
        }
      }
    },
    [isFirebaseStaffSession, settingsLoaded, quotaDegraded]
  );

  useEffect(() => {
    if (!isFirebaseStaffSession) {
      adminDirectoryFetchedAtRef.current = 0;
      if (!isDelegatedForSession) {
        setAllUsers([]);
        setAllWhitelist([]);
        setAuditLogs([]);
        setAllAppeals([]);
        setAllCopyStrikes([]);
      }
      return;
    }
    if (activeView !== 'admin') return;
    void loadAdminDirectory(false);
  }, [activeView, isFirebaseStaffSession, isDelegatedForSession, loadAdminDirectory]);

  // Primary Owner (Google-verified adamfavipad@gmail.com only): keep relay lease active & poll requests calmly
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED || !isVerifiedOwner) {
      setOwnerDelegation({
        leaseActive: false,
        leaseExpiresAt: 0,
        pendingRequests: [],
        grants: [],
      });
      return;
    }

    let cancelled = false;

    const syncOwner = async (refreshLease = false) => {
      try {
        const state = refreshLease
          ? await refreshOwnerLeaseAndState()
          : await fetchOwnerDelegationState();
        if (!cancelled) {
          setOwnerDelegation(state);
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    void syncOwner(true);
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncOwner(false);
      }
    }, 180_000);
    const leaseRefreshTimer = window.setInterval(() => {
      void syncOwner(true);
    }, 25 * 60 * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      window.clearInterval(leaseRefreshTimer);
    };
  }, [isVerifiedOwner]);

  // Primary Owner live mirror push: streams Owner's live Firestore state to all delegated Admin Panels
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED || !isVerifiedOwner) return;
    const hasAnyData =
      allUsers.length > 0 ||
      allWhitelist.length > 0 ||
      allAppeals.length > 0 ||
      allCopyStrikes.length > 0 ||
      auditLogs.length > 0 ||
      updates.length > 0 ||
      Boolean(announcement.updatedAt) ||
      Boolean(siteSettings.updatedAt);
    if (!hasAnyData) return;

    const timer = window.setTimeout(() => {
      void syncOwnerAdminMirror({
        users: allUsers.map((u) => ({ ...u, id: u.uid })),
        whitelist: allWhitelist.map((w) => ({ ...w, id: w.id })),
        appeals: allAppeals.map((a) => ({ ...a, id: a.id })),
        copyStrikes: allCopyStrikes.map((s) => ({ ...s, id: s.emailKey })),
        auditLogs: auditLogs.map((l) => ({ ...l, id: l.id })),
        updates: updates.map((u) => ({ ...u, id: u.id })),
        announcement: announcement as unknown as Record<string, unknown>,
        siteSettings: siteSettings as unknown as Record<string, unknown>,
        domainFilters: domainFilters as unknown as Record<string, unknown>,
        spotlight: spotlight as unknown as Record<string, unknown>,
      }).catch(() => {});
    }, 500);

    return () => window.clearTimeout(timer);
  }, [
    isVerifiedOwner,
    allUsers,
    allWhitelist,
    allAppeals,
    allCopyStrikes,
    auditLogs,
    updates,
    announcement,
    siteSettings,
    domainFilters,
    spotlight,
  ]);

  // Delegated staff (permanently verified by Owner without Google Auth): live real-time SSE + backup snapshot sync
  const applyDelegatedSnapshot = useCallback((snap: DelegatedAdminSnapshot) => {
    if (typeof snap.serverNow === 'number') {
      syncServerClock(snap.serverNow);
    }
    if (Array.isArray(snap.users)) {
      const parsedUsers = snap.users.map((u) =>
        parseUserDoc(String(u.id || u.uid || ''), u)
      );
      const byEmail = new Map<string, UserRecord>();
      for (const u of parsedUsers) {
        const norm = normalizeEmail(u.email);
        if (!norm) continue;
        const existing = byEmail.get(norm);
        if (!existing) {
          byEmail.set(norm, u);
          continue;
        }
        const canonical = u.uid === emailToKey(norm) ? u : existing;
        const freshest = u.lastActiveAt >= existing.lastActiveAt ? u : existing;
        byEmail.set(norm, {
          ...canonical,
          online: freshest.online,
          currentSection: freshest.currentSection || canonical.currentSection,
          lastActivity: freshest.lastActivity || canonical.lastActivity,
          lastActiveAt: freshest.lastActiveAt,
        });
      }
      setAllUsers(Array.from(byEmail.values()));
    }
    if (Array.isArray(snap.whitelist)) {
      setAllWhitelist(
        snap.whitelist.map((w) => parseWhitelistDoc(String(w.id || ''), w))
      );
    }
    if (Array.isArray(snap.appeals)) {
      setAllAppeals(
        snap.appeals
          .map((a) => parseAppealDoc(String(a.id || ''), a))
          .sort((a, b) => b.createdAt - a.createdAt)
      );
    }
    if (Array.isArray(snap.copyStrikes)) {
      setAllCopyStrikes(
        snap.copyStrikes
          .map((s) => parseCopyStrikeDoc(String(s.id || s.emailKey || ''), s))
          .sort((a, b) => b.updatedAt - a.updatedAt)
      );
    }
    if (Array.isArray(snap.auditLogs)) {
      setAuditLogs(
        snap.auditLogs
          .map((l) => parseAuditDoc(String(l.id || ''), l))
          .sort((a, b) => b.createdAt - a.createdAt)
      );
    }
    if (Array.isArray(snap.updates)) {
      setUpdates(
        snap.updates
          .map((u) => parseUpdateDoc(String(u.id || ''), u))
          .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return b.createdAt - a.createdAt;
          })
      );
    }
    if (snap.announcement) setAnnouncement(parseAnnouncementDoc(snap.announcement));
    if (snap.siteSettings) setSiteSettings(parseSiteSettingsDoc(snap.siteSettings));
    if (snap.domainFilters) setDomainFilters(parseDomainFiltersDoc(snap.domainFilters));
    if (snap.spotlight) setSpotlight(parseSpotlightDoc(snap.spotlight));
  }, []);

  const handleDelegatedTokenRejected = useCallback(async () => {
    if (effectiveEmail && !isRootAdminEmail) {
      const renewed = await autoClaimPermanentStaffSession(effectiveEmail);
      if (renewed) {
        setActiveDelegatedSession(renewed);
        setDelegatedSession(renewed);
        return;
      }
    }
    setDelegatedSession(null);
    setActiveDelegatedSession(null);
    setAuthError(
      'Your Owner verification was removed by the Owner. Ask the Owner to verify you again.'
    );
  }, [effectiveEmail, isRootAdminEmail]);

  const refreshDelegatedSnapshot = useCallback(async () => {
    if (!delegatedSession || !isDelegatedForSession) return;
    try {
      const snap = await fetchDelegatedAdminSnapshot(delegatedSession.token);
      applyDelegatedSnapshot(snap);
    } catch (err) {
      const status = (err as Error & { status?: number })?.status;
      if (status === 401 || status === 403) {
        void handleDelegatedTokenRejected();
      }
    }
  }, [
    delegatedSession,
    isDelegatedForSession,
    applyDelegatedSnapshot,
    handleDelegatedTokenRejected,
  ]);

  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED || !isDelegatedForSession || !delegatedSession) return;

    // Immediate snapshot fetch + live SSE stream so updates appear in sub-second real time
    void refreshDelegatedSnapshot();
    const unsubStream = subscribeDelegatedAdminStream(delegatedSession.token, {
      onSnapshot: applyDelegatedSnapshot,
      onRevoked: () => {
        void handleDelegatedTokenRejected();
      },
    });

    // Lightweight backup sync while visible in case a school proxy buffers SSE (throttled to 45s)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshDelegatedSnapshot();
      }
    }, 45_000);

    return () => {
      unsubStream();
      window.clearInterval(timer);
    };
  }, [
    isDelegatedForSession,
    delegatedSession,
    applyDelegatedSnapshot,
    refreshDelegatedSnapshot,
    handleDelegatedTokenRejected,
  ]);

  // Presence heartbeat (live on view/game/tab URL switches, visibility restore, pagehide, and 25s interval)
  const activeTabObj = tabs.find((t) => t.id === currentTabId);
  const activeTabTitle = activeTabObj?.title || '';
  const activeTabUrl = activeTabObj?.url || '';

  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED) return;
    if (!effectiveUserKey || !effectiveEmail || (!ownProfile && !accessChecked) || (isRootAdminEmail && !isVerifiedOwner)) return;
    const sectionLabel = activeView;
    const activityText =
      activeView === 'games' && activeGame
        ? `Playing ${activeGame.name}`
        : activeView === 'browser'
        ? activeTabUrl
          ? `Browsing ${activeTabTitle || extractDisplayDomain(activeTabUrl)}`
          : 'Browser Home'
        : `Viewing ${VIEW_LABELS[activeView]}`;

    const presenceDisplayName =
      ownProfile?.displayName ||
      emailSession?.displayName ||
      authUser?.displayName ||
      effectiveEmail.split('@')[0] ||
      'User';

    const sendOnline = () => {
      // Zero-cost server in-memory presence stays live every 25s; throttle Firestore writes to >= 30 minutes
      const now = Date.now();
      if (
        ownProfile &&
        !quotaDegraded &&
        now - lastFirestorePresenceWriteRef.current >= 30 * 60_000
      ) {
        lastFirestorePresenceWriteRef.current = now;
        void updateUserPresence(effectiveUserKey, {
          online: true,
          currentSection: sectionLabel,
          lastActivity: activityText,
        });
      }
      reportLivePresence({
        email: effectiveEmail,
        displayName: presenceDisplayName,
        online: true,
        currentSection: sectionLabel,
        lastActivity: activityText,
      });
    };

    sendOnline();

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendOnline();
      }
    }, 25_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendOnline();
      }
    };

    const onFocus = () => {
      sendOnline();
    };

    const onPageHide = () => {
      reportLivePresence({
        email: effectiveEmail,
        displayName: presenceDisplayName,
        online: false,
        currentSection: sectionLabel,
        lastActivity: activityText,
        keepalive: true,
      });
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [
    effectiveEmail,
    effectiveUserKey,
    ownProfile?.displayName,
    emailSession?.displayName,
    authUser?.displayName,
    Boolean(ownProfile),
    accessChecked,
    isRootAdminEmail,
    isVerifiedOwner,
    activeView,
    activeGame?.id,
    activeGame?.name,
    currentTabId,
    activeTabUrl,
    activeTabTitle,
  ]);

  const fetchGamesCatalog = useCallback(async () => {
    setGamesLoading(true);
    setGamesError(null);
    try {
      const resp = await fetch(`/api/games?v=${encodeURIComponent(CLIENT_APP_VERSION)}`, {
        cache: 'no-store',
      });
      if (!resp.ok) {
        throw new Error(`Catalog request returned status ${resp.status}`);
      }
      const payload = (await resp.json()) as {
        games?: GameItem[];
        source?: string;
      };
      setGames(Array.isArray(payload.games) ? payload.games : []);
      setGamesSource(payload.source || 'gn-math/html');
    } catch (err) {
      setGamesError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the game catalog.'
      );
    } finally {
      setGamesLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchGamesCatalog();
  }, [fetchGamesCatalog]);

  // Bootstrap and synchronize the Vela Service Worker Proxy Engine
  useEffect(() => {
    let cancelled = false;
    const useSw = settings.proxyEngineMode === 'service-worker';
    setSwStatus(useSw ? 'registering' : 'fallback');
    syncVelaServiceWorker(useSw).then((status) => {
      if (cancelled) return;
      setSwStatus(status);
      setSwBootstrapped(true);
    });
    return () => {
      cancelled = true;
    };
  }, [settings.proxyEngineMode]);

  // Automatically set 462642@bsd48.org's normal hide website to the Chemistry study disguise
  const isChemistryDisguiseUser = isChemistryDisguiseEmail(effectiveEmail);
  const effectivePanicDisguisePreset =
    isChemistryDisguiseUser &&
    (!settings.panicDisguisePreset ||
      (settings.panicDisguisePreset === 'math' &&
        (() => {
          try {
            return (
              window.localStorage.getItem('adamx_chem_disguise_migrated_462642_v1') !== '1'
            );
          } catch {
            return true;
          }
        })()))
      ? 'chemistry'
      : settings.panicDisguisePreset ?? (isChemistryDisguiseUser ? 'chemistry' : 'math');

  useEffect(() => {
    if (!isChemistryDisguiseUser) return;
    let alreadyMigrated = false;
    try {
      alreadyMigrated =
        window.localStorage.getItem('adamx_chem_disguise_migrated_462642_v1') === '1';
    } catch {
      alreadyMigrated = false;
    }
    if (!alreadyMigrated) {
      try {
        window.localStorage.setItem('adamx_chem_disguise_migrated_462642_v1', '1');
      } catch {
        // Ignore storage errors
      }
      setSettings((prev) => {
        if (prev.panicDisguisePreset === 'chemistry') return prev;
        const next: VelaSettings = { ...prev, panicDisguisePreset: 'chemistry' };
        saveSettings(next);
        return next;
      });
    }
  }, [isChemistryDisguiseUser]);

  // Sync Tab Cloak (title & favicon) & auto-silence Soundboard on panic disguise
  useEffect(() => {
    if (panicActive) {
      soundboardEngine.stopAll();
      trollAudio.stopAll();
      setActiveTrollOverlay(null);
      setActiveTrollNotifications([]);
      setCommandPaletteOpen(false);
      setGameRequestsOpen(false);
      setQuickNotesOpen(false);
      setFocusTimerOpen(false);
      setShortcutsOpen(false);
      if (effectivePanicDisguisePreset === 'chemistry') {
        applyTabCloak(
          'ChemLab Notes — Stoichiometry & Lab Report',
          CHEMISTRY_CLOAK_FAVICON
        );
      } else if (effectivePanicDisguisePreset === 'docs') {
        const docsPreset =
          CLOAK_PRESETS.find((p) => p.id === 'docs') ?? CLOAK_PRESETS[0];
        applyTabCloak(
          'Industrial Revolution — Google Docs',
          docsPreset.faviconSvg
        );
      } else if (effectivePanicDisguisePreset === 'study') {
        const classroomPreset =
          CLOAK_PRESETS.find((p) => p.id === 'classroom') ?? CLOAK_PRESETS[0];
        applyTabCloak('BioReview Notes — Unit 3', classroomPreset.faviconSvg);
      } else {
        const desmosPreset =
          CLOAK_PRESETS.find((p) => p.id === 'desmos') ?? CLOAK_PRESETS[0];
        applyTabCloak(
          'MathNotes Studio — Linear Algebra',
          desmosPreset.faviconSvg
        );
      }
      return;
    }
    const preset =
      CLOAK_PRESETS.find((p) => p.id === settings.cloakPresetId) ??
      CLOAK_PRESETS[0];
    const title = settings.customCloakTitle.trim() || preset.title;
    applyTabCloak(title, preset.faviconSvg);
  }, [
    settings.cloakPresetId,
    settings.customCloakTitle,
    panicActive,
    effectivePanicDisguisePreset,
  ]);

  // Global Panic Hotkey listener (paused while interactive SetupWizard tests panic keys)
  useEffect(() => {
    if (!settings.panicEnabled || showSetup) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== settings.panicKey) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isEditable && settings.panicKey !== 'Escape') return;
      e.preventDefault();
      setPanicActive((prev) => !prev);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.panicEnabled, settings.panicKey, showSetup]);

  // Global Quick Command Palette (Ctrl+K), Quick Notes (Ctrl+Shift+N), Shortcuts (?), & Alt+1..5 workspace switcher
  useEffect(() => {
    if (showSetup || panicActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setQuickNotesOpen((open) => !open);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const viewMap: Record<string, WorkspaceView> = {
          '1': 'browser',
          '2': 'games',
          '3': 'apps',
          '4': 'soundboard',
          '5': 'chat',
        };
        const target = viewMap[e.key];
        if (target) {
          e.preventDefault();
          setActiveView(target);
          if (target !== 'games') {
            setActiveGame(null);
            setTheaterMode(false);
          }
          return;
        }
      }
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        setShortcutsOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [panicActive, showSetup]);

  // Focus Timer 1s tick (active only while running — zero idle CPU)
  useEffect(() => {
    if (!focusRunning) return;
    const timer = window.setInterval(() => {
      setFocusRemainingSec((prev) => {
        if (prev <= 1) {
          setFocusRunning(false);
          setFocusCompletedCount((c) => c + 1);
          if (focusSoundEnabled && !panicActiveRef.current) {
            playSoftTimerChime();
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [focusRunning, focusSoundEnabled]);

  // Auto-Disguise on window/tab switch when enabled in Stealth setup
  useEffect(() => {
    if (!settings.panicEnabled || !settings.autoPanicOnBlur || showSetup) return;
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        setPanicActive(true);
      }
    };
    const onBlur = () => {
      setPanicActive(true);
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('blur', onBlur);
    };
  }, [settings.panicEnabled, settings.autoPanicOnBlur, showSetup]);

  const recordHistory = useCallback(
    (url: string, title: string) => {
      if (!url || settings.saveBrowsingHistory === false) return;
      setHistory((prev) => {
        const top = prev[0];
        if (top && top.url === url && Date.now() - top.visitedAt < 15000) {
          const updated = [
            { ...top, title: title || top.title },
            ...prev.slice(1),
          ];
          saveHistory(updated);
          return updated;
        }
        const next: HistoryItem[] = [
          {
            id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: title || extractDisplayDomain(url),
            url,
            visitedAt: Date.now(),
          },
          ...prev.slice(0, 199),
        ];
        saveHistory(next);
        return next;
      });
    },
    [settings.saveBrowsingHistory]
  );

  // Listen for live title/URL updates from proxied iframe pages
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: string;
        title?: string;
        url?: string;
      } | null;
      if (!data || data.type !== 'vela:meta' || typeof data.url !== 'string')
        return;
      const nextUrl = data.url;
      const isVelaSearch = nextUrl.startsWith('/api/search');
      if (!isVelaSearch && !/^https?:\/\//i.test(nextUrl)) return;
      if (!isVelaSearch) {
        try {
          if (new URL(nextUrl).origin === window.location.origin) return;
        } catch {
          return;
        }
      }

      const cleanTitle =
        (data.title || '').trim() || extractDisplayDomain(nextUrl);
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== currentTabId) return tab;
          const nextHistory =
            tab.history[tab.historyIndex] === nextUrl
              ? tab.history
              : [...tab.history.slice(0, tab.historyIndex + 1), nextUrl];
          return {
            ...tab,
            title: cleanTitle,
            url: nextUrl,
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
            isLoading: false,
          };
        })
      );
      if (!isVelaSearch) {
        recordHistory(nextUrl, cleanTitle);
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [currentTabId, recordHistory]);

  // --- Email-Only Entry (ZERO Google OAuth popup — works on school accounts!) ---
  // Note: Primary Owner (adamfavipad@gmail.com) must verify directly with their Google account.
  const handleContinueWithEmail = async (
    typedEmail: string,
    typedName: string
  ) => {
    const normalized = normalizeEmail(typedEmail);
    const displayName = typedName.trim() || normalized.split('@')[0];
    const nextSession: SavedEmailSession = {
      email: normalized,
      displayName,
    };

    if (isBootstrappedAdminEmail(normalized)) {
      setOwnProfile(null);
      setOwnWhitelist(null);
      setLastCheckMsg(null);
      setAccessChecked(false);
      saveEmailSession(nextSession);
      setEmailSession(nextSession);
      setAuthError(null);
      return;
    }

    setSigningIn(true);
    setAuthError(null);
    try {
      setOwnProfile(null);
      setOwnWhitelist(null);
      setLastCheckMsg(null);
      setAccessChecked(false);
      saveEmailSession(nextSession);
      setEmailSession(nextSession);
      // Profile creation/update runs via the deduplicated ensureEmailProfile effect
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Could not check your email.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  // --- Owner / Admin Google Sign-In ---
  const handleAdminGoogleSignIn = async (
    hintEmail?: string,
    opts?: { auto?: boolean }
  ) => {
    setSigningIn(true);
    setAuthError(null);
    sponsorPreserveEmailRef.current = false;
    const expectedEmail = hintEmail ? normalizeEmail(hintEmail) : '';
    ownerVerifyStrictRef.current =
      Boolean(expectedEmail) && isBootstrappedAdminEmail(expectedEmail);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({
        login_hint: expectedEmail || effectiveEmail || BOOTSTRAPPED_ADMIN_EMAIL,
        prompt: 'select_account',
      });
      const cred = await signInWithPopup(
        auth,
        provider,
        browserPopupRedirectResolver
      );
      if (cred.user?.email) {
        const normalized = normalizeEmail(cred.user.email);
        const name = cred.user.displayName?.trim() || normalized.split('@')[0];

        if (
          expectedEmail &&
          isBootstrappedAdminEmail(expectedEmail) &&
          normalized !== expectedEmail
        ) {
          await signOut(auth).catch(() => {});
          setAuthUser(null);
          setAuthError(
            `Signed in with ${normalized}. Choose ${BOOTSTRAPPED_ADMIN_EMAIL} to verify as Owner.`
          );
          return;
        }

        const nextSession: SavedEmailSession = {
          email: normalized,
          displayName: name,
        };
        setAuthUser(cred.user);
        saveEmailSession(nextSession);
        setEmailSession(nextSession);
        setDelegatedSession(null);
        setActiveDelegatedSession(null);

        const isVerifiedRoot =
          Boolean(cred.user.emailVerified) &&
          isBootstrappedAdminEmail(normalized);
        void ensureEmailProfile({
          email: normalized,
          displayName: name,
          isVerifiedRootAdmin: isVerifiedRoot,
          authUid: cred.user.uid,
        }).catch(() => {
          // Background profile sync will retry on next session load
        });

        if (expectedEmail && normalized !== expectedEmail) {
          setAuthError(
            `Signed in with ${normalized}. To unlock Admin tools for ${expectedEmail}, click Verify again and choose ${expectedEmail}.`
          );
        }
      }
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const msg =
        err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (
        opts?.auto &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/cancelled-popup-request' ||
          msg.includes('popup-blocked') ||
          msg.includes('cancelled-popup-request'))
      ) {
        return;
      }
      if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed before finishing. Click Sign in with Google to try again.');
      } else if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
        setAuthError(
          'Your browser blocked the Google Sign-In popup. Allow popups or use "Open in new tab" to sign in.'
        );
      } else if (code === 'auth/cancelled-popup-request' || msg.includes('cancelled-popup-request')) {
        setAuthError('Another Google sign-in window is already open — finish it or click again.');
      } else if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
        setAuthError(
          `Google Sign-In is not authorized on ${window.location.hostname} yet.`
        );
      } else if (
        code === 'auth/operation-not-supported-in-this-environment' ||
        msg.includes('operation-not-supported-in-this-environment')
      ) {
        setAuthError(
          'Google Sign-In cannot run inside this embedded frame. Use "Open in new tab" to sign in.'
        );
      } else {
        setAuthError(code ? `${msg} (${code})` : msg);
      }
    } finally {
      ownerVerifyStrictRef.current = false;
      setSigningIn(false);
    }
  };

  // --- Owner-on-Device Sponsor Sign-In (verifies promoted staff member WITHOUT replacing their emailSession) ---
  const handleOwnerSponsorOnDevice = async () => {
    setSigningIn(true);
    setAuthError(null);
    sponsorPreserveEmailRef.current = true;
    try {
      googleProvider.setCustomParameters({
        login_hint: BOOTSTRAPPED_ADMIN_EMAIL,
        prompt: 'select_account',
      });
      const cred = await signInWithPopup(auth, googleProvider);
      const signedEmail = normalizeEmail(cred.user?.email || '');
      if (!isBootstrappedAdminEmail(signedEmail)) {
        sponsorPreserveEmailRef.current = false;
        await signOut(auth);
        setAuthError(
          `On-device sponsor verification requires signing in with ${BOOTSTRAPPED_ADMIN_EMAIL}.`
        );
      }
    } catch (err) {
      sponsorPreserveEmailRef.current = false;
      const msg =
        err instanceof Error ? err.message : 'Unable to complete Owner verification.';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Owner verification popup was canceled.');
      } else if (msg.includes('popup-blocked')) {
        setAuthError(
          'Popup was blocked by your browser. Allow popups or use Option 1 (live request) or Option 2 (Staff Code) instead.'
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleDelegatedVerified = useCallback((session: DelegatedStaffSession) => {
    setActiveDelegatedSession(session);
    setDelegatedSession(session);
    setAuthError(null);
  }, []);

  const handleSignOut = async () => {
    if (effectiveUserKey && !ownerNeedsGoogleSignIn) {
      void updateUserPresence(effectiveUserKey, {
        online: false,
        currentSection: activeView,
        lastActivity: 'Signed out',
      }).catch(() => {});
      reportLivePresence({
        email: effectiveEmail,
        displayName: userDisplayName,
        online: false,
        currentSection: activeView,
        lastActivity: 'Signed out',
        keepalive: true,
      });
    }
    sponsorPreserveEmailRef.current = false;
    ownerVerifyStrictRef.current = false;
    setDelegatedSession(null);
    setActiveDelegatedSession(null);
    clearEmailSession();
    setEmailSession(null);
    setAuthUser(null);
    setAuthError(null);
    setAccessChecked(false);
    setActiveView('browser');
    if (auth.currentUser) {
      await signOut(auth).catch(() => {});
    }
  };

  // --- Browser & Workspace Handlers ---
  const handleUpdateSettings = (patch: Partial<VelaSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  const handleNewTab = (initialUrl = '', initialTitle?: string) => {
    if (initialUrl) {
      const violation =
        checkBuiltInSafetyFilter(initialUrl, initialUrl) ||
        (effectiveRole !== 'admin'
          ? checkContentFilter(initialUrl, initialUrl, domainFilters)
          : null);
      if (violation) {
        setActiveView('browser');
        setLiveFilterNotice(violation);
        return;
      }
    }
    const tab = createTab(
      initialUrl,
      initialTitle || (initialUrl ? extractDisplayDomain(initialUrl) : 'New Tab')
    );
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(tab.id);
    setActiveView('browser');
    if (initialUrl) {
      recordHistory(initialUrl, tab.title);
    }
  };

  const handleCloseTab = (id: string) => {
    setTabs((prev) => {
      if (prev.length <= 1) return prev;
      const idx = prev.findIndex((t) => t.id === id);
      const next = prev.filter((t) => t.id !== id);
      if (id === currentTabId) {
        const fallback = next[Math.max(0, idx - 1)] ?? next[0];
        setActiveTabId(fallback.id);
      }
      return next;
    });
  };

  const handleNavigateTab = (tabId: string, url: string) => {
    if (effectiveBans.search && !isOwnerLevel) return;
    const violation =
      checkBuiltInSafetyFilter(url, url) ||
      (effectiveRole !== 'admin'
        ? checkContentFilter(url, url, domainFilters)
        : null);
    if (violation) {
      setLiveFilterNotice(violation);
      return;
    }
    setLiveFilterNotice(null);
    const title = extractDisplayDomain(url);
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId) return tab;
        const nextHistory = [
          ...tab.history.slice(0, tab.historyIndex + 1),
          url,
        ];
        return {
          ...tab,
          url,
          frameUrl: url,
          title,
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          isLoading: true,
        };
      })
    );
    if (!url.startsWith('/api/search')) {
      recordHistory(url, title);
    }
  };

  const handleGoBack = (tabId: string) => {
    let blockedMsg: string | null = null;
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId || tab.historyIndex <= 0) return tab;
        const nextIndex = tab.historyIndex - 1;
        const nextUrl = tab.history[nextIndex] ?? '';
        if (nextUrl) {
          const violation =
            checkBuiltInSafetyFilter(nextUrl, nextUrl) ||
            (effectiveRole !== 'admin'
              ? checkContentFilter(nextUrl, nextUrl, domainFilters)
              : null);
          if (violation) {
            blockedMsg = violation;
            return {
              ...tab,
              historyIndex: nextIndex,
              url: '',
              frameUrl: '',
              title: 'New Tab',
              isLoading: false,
            };
          }
        }
        return {
          ...tab,
          historyIndex: nextIndex,
          url: nextUrl,
          frameUrl: nextUrl,
          title: nextUrl ? extractDisplayDomain(nextUrl) : 'New Tab',
          isLoading: Boolean(nextUrl),
        };
      })
    );
    if (blockedMsg) setLiveFilterNotice(blockedMsg);
  };

  const handleGoForward = (tabId: string) => {
    let blockedMsg: string | null = null;
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId || tab.historyIndex >= tab.history.length - 1)
          return tab;
        const nextIndex = tab.historyIndex + 1;
        const nextUrl = tab.history[nextIndex] ?? '';
        if (nextUrl) {
          const violation =
            checkBuiltInSafetyFilter(nextUrl, nextUrl) ||
            (effectiveRole !== 'admin'
              ? checkContentFilter(nextUrl, nextUrl, domainFilters)
              : null);
          if (violation) {
            blockedMsg = violation;
            return {
              ...tab,
              historyIndex: nextIndex,
              url: '',
              frameUrl: '',
              title: 'New Tab',
              isLoading: false,
            };
          }
        }
        return {
          ...tab,
          historyIndex: nextIndex,
          url: nextUrl,
          frameUrl: nextUrl,
          title: nextUrl ? extractDisplayDomain(nextUrl) : 'New Tab',
          isLoading: Boolean(nextUrl),
        };
      })
    );
    if (blockedMsg) setLiveFilterNotice(blockedMsg);
  };

  const handleReloadTab = (tabId: string) => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              frameUrl: tab.url,
              isLoading: true,
              reloadNonce: tab.reloadNonce + 1,
            }
          : tab
      )
    );
  };

  const handleGoHome = (tabId: string) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId) return tab;
        const nextHistory = [
          ...tab.history.slice(0, tab.historyIndex + 1),
          '',
        ];
        return {
          ...tab,
          url: '',
          frameUrl: '',
          title: 'New Tab',
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          isLoading: false,
        };
      })
    );
  };

  const handleTabLoaded = (tabId: string) => {
    setTabs((prev) =>
      prev.map((tab) => (tab.id === tabId ? { ...tab, isLoading: false } : tab))
    );
  };

  const handleOpenExternalInBrowser = (url: string, title?: string) => {
    setActiveView('browser');
    if (effectiveBans.search && !isOwnerLevel) return;
    const current = tabs.find((t) => t.id === currentTabId);
    if (current && !current.url) {
      handleNavigateTab(current.id, url);
    } else {
      handleNewTab(url, title);
    }
  };

  const handleToggleBookmark = (url: string, title: string) => {
    setBookmarks((prev) => {
      const exists = prev.some((b) => b.url === url);
      const next = exists
        ? prev.filter((b) => b.url !== url)
        : [
            {
              id: `bm-${Date.now()}`,
              title: title || extractDisplayDomain(url),
              url,
              category: 'Saved',
            },
            ...prev,
          ];
      saveBookmarks(next);
      return next;
    });
  };

  const handleAddBookmark = (item: Omit<BookmarkItem, 'id'>) => {
    setBookmarks((prev) => {
      const next = [{ ...item, id: `bm-${Date.now()}` }, ...prev];
      saveBookmarks(next);
      return next;
    });
  };

  const handleRemoveBookmark = (id: string) => {
    setBookmarks((prev) => {
      const next = prev.filter((b) => b.id !== id);
      saveBookmarks(next);
      return next;
    });
  };

  const handleSelectGame = (game: GameItem | null) => {
    setActiveGame(game);
    if (game) {
      setRecentGames((prev) => {
        const next = [game.id, ...prev.filter((id) => id !== game.id)].slice(
          0,
          30
        );
        saveRecentGames(next);
        return next;
      });
    }
  };

  const handleToggleFavoriteGame = (gameId: string) => {
    setFavoriteGames((prev) => {
      const next = prev.includes(gameId)
        ? prev.filter((id) => id !== gameId)
        : [gameId, ...prev];
      saveFavoriteGames(next);
      return next;
    });
  };

  const handleRecordGamePlaytime = useCallback((gameId: string, deltaSeconds: number) => {
    setGamePlaytime(addGamePlaytime(gameId, deltaSeconds));
  }, []);

  const handleImportBackup = useCallback((res: ReturnType<typeof importVelaBackup>) => {
    if (!res.ok) return;
    if (res.settings) setSettings(res.settings);
    if (res.bookmarks) setBookmarks(res.bookmarks);
    if (res.favoriteGames) setFavoriteGames(res.favoriteGames);
    if (res.recentGames) setRecentGames(res.recentGames);
    if (res.gamePlaytime) setGamePlaytime(res.gamePlaytime);
  }, []);

  const handleResetAllData = () => {
    clearAllVelaData();
    setSettings(DEFAULT_SETTINGS);
    setBookmarks(loadBookmarks());
    setHistory([]);
    setFavoriteGames([]);
    setRecentGames([]);
    setGamePlaytime({});
    const freshTab = createTab();
    setTabs([freshTab]);
    setActiveTabId(freshTab.id);
    setActiveGame(null);
    setTheaterMode(false);
    setSetupIsReplay(false);
    setTutorialOpen(false);
    setShowSetup(true);
  };

  const handleSetBookmarks = useCallback((items: BookmarkItem[]) => {
    setBookmarks(items);
    saveBookmarks(items);
  }, []);

  const handleCompleteSetup = useCallback((startView: WorkspaceView) => {
    saveSetupCompleted(true);
    setShowSetup(false);
    setSetupIsReplay(false);
    setActiveView(startView);
    if (!loadTutorialCompleted()) {
      setTutorialStage('intro');
      setTutorialOpen(true);
    }
  }, []);

  const handleSkipSetup = useCallback(() => {
    saveSetupCompleted(true);
    setShowSetup(false);
    setSetupIsReplay(false);
    if (!loadTutorialCompleted()) {
      setTutorialStage('intro');
      setTutorialOpen(true);
    }
  }, []);

  const handleCompleteTutorial = useCallback(() => {
    saveTutorialCompleted(true);
    setTutorialOpen(false);
  }, []);

  const handleSkipTutorial = useCallback(() => {
    saveTutorialCompleted(true);
    setTutorialOpen(false);
  }, []);

  const handleOpenTutorial = useCallback((stage: TutorialStage = 'tour') => {
    setCommandPaletteOpen(false);
    setMobileNavOpen(false);
    setTheaterMode(false);
    setTutorialStage(stage);
    setTutorialOpen(true);
  }, []);

  const handleTutorialNavigateView = useCallback((view: WorkspaceView) => {
    setActiveView(view);
    if (view !== 'games') {
      setActiveGame(null);
      setTheaterMode(false);
    }
  }, []);

  // --- Gate Evaluation ---
  const gateMode: GateMode | null = useMemo(() => {
    if (FIREBASE_QUOTA_LOCKED) return null;
    if (!authReady) return 'loading';
    if (!effectiveEmail) return 'login';
    if (ownerNeedsGoogleSignIn) return 'owner_verify';
    if (isOwnerLevel) return null;
    if (!accessChecked || !settingsLoaded) return 'loading';
    if (effectiveBans.full) return 'banned';
    if (siteSettings.maintenanceMode && effectiveRole !== 'admin') {
      return 'maintenance';
    }
    if (!isWhitelisted) {
      if (whitelistQuotaBlocked) return 'quota_unavailable';
      return 'pending';
    }
    return null;
  }, [
    authReady,
    effectiveEmail,
    ownerNeedsGoogleSignIn,
    isOwnerLevel,
    accessChecked,
    settingsLoaded,
    siteSettings.maintenanceMode,
    effectiveRole,
    effectiveBans.full,
    isWhitelisted,
    whitelistQuotaBlocked,
  ]);

  const userDisplayName =
    ownProfile?.displayName ||
    emailSession?.displayName ||
    authUser?.displayName ||
    effectiveEmail.split('@')[0] ||
    'Member';

  const activeCopyStrike = useMemo(() => {
    if (isOwnerLevel || isOwnerAccount) {
      return null;
    }
    return isCopyStrikeOpen(ownCopyStrike) ? ownCopyStrike : null;
  }, [isOwnerLevel, isOwnerAccount, ownCopyStrike]);

  const isCopyStrikeLockout =
    Boolean(activeCopyStrike && activeCopyStrike.enforcementMode === 'lockout');

  // Close active game immediately if a lockout copying strike lands live
  useEffect(() => {
    if (isCopyStrikeLockout) {
      setActiveGame(null);
    }
  }, [isCopyStrikeLockout]);

  // --- Testing Sandbox (`testing@gmail.com`: live Owner / Admin / Mod / Viewer & SLS VIP preview) ---
  const isTestingSandbox = isTestingSandboxEmail(effectiveEmail);
  const [testerRoleMode, setTesterRoleMode] = useState<TesterRoleMode>(() =>
    readTesterRoleMode()
  );
  const [testerSlsPreviewEnabled, setTesterSlsPreviewEnabled] = useState<boolean>(() =>
    readTesterSlsPreviewEnabled()
  );

  useEffect(() => {
    const syncSandbox = () => {
      setTesterRoleMode(readTesterRoleMode());
      setTesterSlsPreviewEnabled(readTesterSlsPreviewEnabled());
    };
    window.addEventListener(TESTER_SANDBOX_EVENT, syncSandbox);
    window.addEventListener('storage', syncSandbox);
    return () => {
      window.removeEventListener(TESTER_SANDBOX_EVENT, syncSandbox);
      window.removeEventListener('storage', syncSandbox);
    };
  }, []);

  const sandboxRole: TesterRoleMode | null = isTestingSandbox ? testerRoleMode : null;
  const uiIsOwner = isOwnerLevel || sandboxRole === 'owner';
  const uiEffectiveRole: UserRole =
    sandboxRole === 'owner' || sandboxRole === 'admin'
      ? 'admin'
      : sandboxRole === 'moderator'
      ? 'moderator'
      : sandboxRole === 'viewer'
      ? 'viewer'
      : effectiveRole;
  const uiCanAccessAdmin =
    hasAdminOrModRole ||
    sandboxRole === 'owner' ||
    sandboxRole === 'admin' ||
    sandboxRole === 'moderator';
  const uiCanAccessTroll =
    effectiveRole === 'admin' ||
    sandboxRole === 'owner' ||
    sandboxRole === 'admin';
  const isSandboxStaffPreview =
    isTestingSandbox &&
    (sandboxRole === 'owner' ||
      sandboxRole === 'admin' ||
      sandboxRole === 'moderator');

  const handleSelectTesterRoleMode = useCallback(
    (nextMode: TesterRoleMode) => {
      if (!isTestingSandbox) return;
      writeTesterRoleMode(nextMode);
      setTesterRoleMode(nextMode);
      if (nextMode === 'viewer' && (activeView === 'admin' || activeView === 'troll')) {
        setActiveView('browser');
      } else if (nextMode === 'moderator' && activeView === 'troll') {
        setActiveView('browser');
      }
    },
    [isTestingSandbox, activeView]
  );

  // --- SLS Owner VIP (Permanent for 500705@bsd48.org, Admin/Sandbox testable & deactivatable) ---
  const isPermanentSlsOwner = isPermanentSlsOwnerEmail(effectiveEmail);
  const [slsOwnerPreviewEnabled, setSlsOwnerPreviewEnabled] = useState<boolean>(() =>
    readSlsOwnerPreviewEnabled()
  );
  const [slsBadgeEquipped, setSlsBadgeEquipped] = useState<boolean>(() =>
    readSlsBadgeEquipped(effectiveEmail)
  );
  const [slsWelcomeOpen, setSlsWelcomeOpen] = useState(false);
  const [slsWelcomeStage, setSlsWelcomeStage] = useState<'wrapped' | 'opened'>('wrapped');

  const slsOwnerPreviewActive =
    (isVerifiedOwner && slsOwnerPreviewEnabled) ||
    (isTestingSandbox && testerSlsPreviewEnabled);
  const hasSlsOwnerExperience = isPermanentSlsOwner || slsOwnerPreviewActive;

  useEffect(() => {
    setSlsBadgeEquipped(readSlsBadgeEquipped(effectiveEmail));
  }, [effectiveEmail]);

  useEffect(() => {
    const syncSls = () => {
      setSlsOwnerPreviewEnabled(readSlsOwnerPreviewEnabled());
      setSlsBadgeEquipped(readSlsBadgeEquipped(effectiveEmail));
    };
    window.addEventListener(SLS_STATE_EVENT, syncSls);
    window.addEventListener('storage', syncSls);
    return () => {
      window.removeEventListener(SLS_STATE_EVENT, syncSls);
      window.removeEventListener('storage', syncSls);
    };
  }, [effectiveEmail]);

  // Auto-present the SLS Owner Welcome Gift on first arrival for 500705@bsd48.org (permanent) & testing@gmail.com (preview)
  useEffect(() => {
    const shouldAutoPresent =
      isPermanentSlsOwner || (isTestingSandbox && testerSlsPreviewEnabled);
    if (
      !shouldAutoPresent ||
      FIREBASE_QUOTA_LOCKED ||
      gateMode !== null ||
      isCopyStrikeLockout ||
      !effectiveEmail
    ) {
      return;
    }
    if (!hasSeenSlsWelcome(effectiveEmail)) {
      setSlsWelcomeStage('wrapped');
      setSlsWelcomeOpen(true);
    }
  }, [
    isPermanentSlsOwner,
    isTestingSandbox,
    testerSlsPreviewEnabled,
    gateMode,
    isCopyStrikeLockout,
    effectiveEmail,
  ]);

  const handleToggleSlsBadge = useCallback(() => {
    if (!effectiveEmail) return;
    setSlsBadgeEquipped((prev) => {
      const next = !prev;
      writeSlsBadgeEquipped(effectiveEmail, next);
      return next;
    });
  }, [effectiveEmail]);

  const handleCloseSlsWelcome = useCallback(() => {
    if ((isPermanentSlsOwner || isTestingSandbox) && effectiveEmail) {
      markSlsWelcomeSeen(effectiveEmail);
    }
    setSlsWelcomeOpen(false);
  }, [isPermanentSlsOwner, isTestingSandbox, effectiveEmail]);

  const handleToggleSlsOwnerPreview = useCallback(
    (enabled: boolean) => {
      if (isTestingSandbox) {
        writeTesterSlsPreviewEnabled(enabled);
        setTesterSlsPreviewEnabled(enabled);
        if (enabled) {
          writeSlsBadgeEquipped(effectiveEmail, true);
          setSlsBadgeEquipped(true);
          setSlsWelcomeStage('wrapped');
          setSlsWelcomeOpen(true);
        } else {
          setSlsWelcomeOpen(false);
        }
        return;
      }
      if (!isVerifiedOwner) return;
      writeSlsOwnerPreviewEnabled(enabled);
      setSlsOwnerPreviewEnabled(enabled);
      if (enabled) {
        writeSlsBadgeEquipped(effectiveEmail, true);
        setSlsBadgeEquipped(true);
        setSlsWelcomeStage('wrapped');
        setSlsWelcomeOpen(true);
      } else {
        setSlsWelcomeOpen(false);
      }
    },
    [isTestingSandbox, isVerifiedOwner, effectiveEmail]
  );

  const handleOpenSlsWelcome = useCallback(
    (stage: 'wrapped' | 'opened' = 'opened') => {
      if (isTestingSandbox && !testerSlsPreviewEnabled) {
        writeTesterSlsPreviewEnabled(true);
        setTesterSlsPreviewEnabled(true);
      }
      setSlsWelcomeStage(stage);
      setSlsWelcomeOpen(true);
    },
    [isTestingSandbox, testerSlsPreviewEnabled]
  );

  // Quota-efficient server-verified polling fallback (backed by server TTL cache + live staffBridge overlay):
  // - Every 15s while waiting on a gate (pending/banned/maintenance) or active copying strike lockout
  // - Every 5 min while inside adamx for non-staff so live bans/strikes/announcements arrive with minimal Firestore reads
  useEffect(() => {
    if (FIREBASE_QUOTA_LOCKED) return;
    if (!effectiveEmail || gateMode === 'login' || isOwnerLevel) return;
    const intervalMs = gateMode !== null || isCopyStrikeLockout ? 15000 : 20000;
    let lastFocusCheck = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkAccessViaServer(effectiveEmail);
      }
    }, intervalMs);
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusCheck < 30_000) return;
      lastFocusCheck = now;
      void checkAccessViaServer(effectiveEmail);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [
    effectiveEmail,
    gateMode,
    isCopyStrikeLockout,
    isOwnerLevel,
    checkAccessViaServer,
  ]);

  // Enforce Login, Owner Verification, Whitelist, Ban & Maintenance gates BEFORE SetupWizard
  if (gateMode) {
    return (
      <>
        <EmailAccessGate
          mode={gateMode}
          email={effectiveEmail}
          displayName={userDisplayName}
          userRecord={ownProfile}
          requireWhitelist={siteSettings.requireWhitelist}
          whitelistPaused={Boolean(ownWhitelist && !ownWhitelist.active)}
          checkingStatus={checkingStatus}
          lastCheckMsg={lastCheckMsg}
          announcement={announcement}
          quotaDegraded={quotaDegraded}
          outdatedVersion={outdatedVersion}
          latestAppVersion={latestAppVersion}
          maintenanceMessage={siteSettings.maintenanceMessage}
          allowAppeals={siteSettings.allowAppeals}
          authError={authError}
          signingIn={signingIn}
          onContinueWithEmail={handleContinueWithEmail}
          onAdminGoogleSignIn={handleAdminGoogleSignIn}
          onSignOut={handleSignOut}
          onCheckNow={() => {
            void checkAccessViaServer(effectiveEmail, { manual: true });
          }}
          onSubmitAppeal={async (kind, message) => {
            if (!effectiveEmail || !effectiveUserKey) return;
            await submitAppeal({
              uid: effectiveUserKey,
              email: effectiveEmail,
              displayName: userDisplayName,
              kind,
              message,
            });
          }}
        />
        <StaffAcceptanceModal
          open={staffAnnouncementOpen}
          onClose={handleDismissStaffAnnouncement}
        />
        <OutdatedVersionModal
          open={outdatedVersion && !outdatedModalDismissed}
          latestVersion={latestAppVersion}
          onLater={() => setOutdatedModalDismissed(true)}
        />
      </>
    );
  }

  // Enforce Full-Screen Terms of Copying Strike Notice (Lockout mode, or when user opens Warning checklist)
  if (activeCopyStrike && (isCopyStrikeLockout || warningStrikeModalOpen)) {
    return (
      <CopyStrikeScreen
        strike={activeCopyStrike}
        userEmail={effectiveEmail}
        checkingStatus={checkingStatus}
        onCheckStatus={() => {
          void checkAccessViaServer(effectiveEmail, { manual: true });
        }}
        onSubmitProof={async (proof) => {
          const updated = await submitCopyStrikeProof({
            email: effectiveEmail,
            ...proof,
          });
          serverUpdatedAtRef.current.ownCopyStrike = Math.max(
            serverUpdatedAtRef.current.ownCopyStrike,
            updated.updatedAt
          );
          setOwnCopyStrike(updated);
        }}
        onSignOut={handleSignOut}
        onDismissWarning={
          !isCopyStrikeLockout ? () => setWarningStrikeModalOpen(false) : undefined
        }
      />
    );
  }

  if (showSetup) {
    return (
      <SetupWizard
        settings={settings}
        bookmarks={bookmarks}
        gamesCount={games.length}
        userDisplayName={effectiveEmail ? userDisplayName : ''}
        userEmail={effectiveEmail}
        isReplay={setupIsReplay}
        onUpdateSettings={handleUpdateSettings}
        onSetBookmarks={handleSetBookmarks}
        onComplete={handleCompleteSetup}
        onSkip={handleSkipSetup}
      />
    );
  }

  // Admin notification count (pending visitors + open appeals + strike proofs awaiting review + live staff verification requests)
  const adminBadgeCount = (() => {
    if (!isVerifiedModerator) return 0;
    const wlActiveKeys = new Set(
      allWhitelist.filter((w) => w.active).map((w) => w.id)
    );
    const pendingUsers = allUsers.filter(
      (u) =>
        !isBootstrappedAdminEmail(u.email) &&
        !wlActiveKeys.has(emailToKey(u.email))
    ).length;
    const openAppeals = allAppeals.filter((a) => a.status === 'open').length;
    const pendingStrikeReviews = allCopyStrikes.filter(
      (s) => s.status === 'pending_review'
    ).length;
    const pendingStaffVerifies = isVerifiedOwner
      ? ownerDelegation.pendingRequests.length
      : 0;
    return pendingUsers + openAppeals + pendingStrikeReviews + pendingStaffVerifies;
  })();

  const publishedUpdates = updates.filter((u) => u.published);
  const currentUserProfile: UserRecord = ownProfile || {
    uid: effectiveUserKey,
    email: effectiveEmail,
    displayName: userDisplayName,
    role: effectiveRole,
    whitelisted: isWhitelisted,
    bans: effectiveBans,
    banReason: '',
    banExpiresAt: 0,
    online: true,
    currentSection: activeView,
    lastActivity: '',
    lastActiveAt: Date.now(),
    joinedAt: Date.now(),
    updatedAt: Date.now(),
  };

  const handleSectionAppeal = async (message: string) => {
    if (!effectiveEmail || !effectiveUserKey) return;
    await submitAppeal({
      uid: effectiveUserKey,
      email: effectiveEmail,
      displayName: userDisplayName,
      kind: 'ban_appeal',
      message,
    });
  };

  const hideSidebarForTheater = theaterMode && activeView === 'games' && Boolean(activeGame);

  return (
    <>
    <div id="adamx-app-shell" className="h-screen w-screen overflow-hidden flex bg-[#F6F7F9] dark:bg-[#07090D] text-zinc-900 dark:text-zinc-100">
      {!hideSidebarForTheater && (
        <Sidebar
          activeView={activeView}
          onSelectView={(view) => {
            setActiveView(view);
            if (view !== 'games') {
              setActiveGame(null);
              setTheaterMode(false);
            }
          }}
          bookmarks={bookmarks}
          onOpenBookmark={handleOpenExternalInBrowser}
          gamesCount={games.length}
          proxysCount={proxysCount}
          chatUnreadPingsCount={chatUnreadPings}
          supportAlertsCount={supportUnreadAlertsCount}
          openTabsCount={tabs.length}
          livePollsCount={openPollsCount}
          updatesCount={publishedUpdates.length}
          canAccessAdmin={uiCanAccessAdmin}
          canAccessTroll={uiCanAccessTroll}
          adminBadgeCount={adminBadgeCount}
          effectiveBans={effectiveBans}
          siteSettings={siteSettings}
          userDisplayName={userDisplayName}
          userEmail={effectiveEmail}
          userRole={uiEffectiveRole}
          isOwner={uiIsOwner}
          isRootAdminEmail={isRootAdminEmail}
          ownerNeedsGoogleSignIn={ownerNeedsGoogleSignIn}
          ownerSigningIn={signingIn}
          ownerAuthError={authError}
          onOwnerGoogleSignIn={() =>
            void handleAdminGoogleSignIn(BOOTSTRAPPED_ADMIN_EMAIL)
          }
          onSignOut={() => void handleSignOut()}
          theme={settings.theme}
          onToggleTheme={() =>
            handleUpdateSettings({
              theme: settings.theme === 'dark' ? 'light' : 'dark',
            })
          }
          panicKey={settings.panicKey}
          onTriggerPanic={() => setPanicActive(true)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onOpenQuickNotes={() => setQuickNotesOpen(true)}
          onOpenFocusTimer={() => setFocusTimerOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          focusTimerRunning={focusRunning}
          focusTimerLabel={formatCountdownMmSs(focusRemainingSec)}
          firebaseLocked={FIREBASE_QUOTA_LOCKED}
          hasSlsOwnerExperience={hasSlsOwnerExperience}
          slsBadgeEquipped={slsBadgeEquipped}
          isSlsPreviewMode={slsOwnerPreviewActive && !isPermanentSlsOwner}
          onOpenSlsWelcome={() =>
            handleOpenSlsWelcome(
              isPermanentSlsOwner && !hasSeenSlsWelcome(effectiveEmail)
                ? 'wrapped'
                : 'opened'
            )
          }
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Global Firebase Quota Lockout Notice */}
        {FIREBASE_QUOTA_LOCKED && (
          <div className="px-4 py-2 bg-amber-500/15 border-b border-amber-500/35 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <FileWarning className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="font-display font-bold tracking-tight text-amber-900 dark:text-amber-200">
                Website is temporarily closed.
              </span>
            </div>
          </div>
        )}

        {/* Live Outdated Version Top Reminder Bar */}
        <OutdatedVersionBanner
          visible={outdatedVersion}
          latestVersion={latestAppVersion}
        />

        {/* Live Firebase Daily Quota Limit Notification Bar */}
        <FirebaseQuotaBanner visible={quotaDegraded} />

        {/* Testing Sandbox Role & SLS VIP Preview Bar (testing@gmail.com only) */}
        {isTestingSandbox && (
          <TesterSandboxBar
            roleMode={testerRoleMode}
            onSelectRoleMode={handleSelectTesterRoleMode}
            slsPreviewEnabled={testerSlsPreviewEnabled}
            slsBadgeEquipped={slsBadgeEquipped}
            onToggleSlsPreview={handleToggleSlsOwnerPreview}
            onPreviewSlsGift={() => handleOpenSlsWelcome('wrapped')}
            onToggleSlsBadge={handleToggleSlsBadge}
            onPreviewTutorial={() => handleOpenTutorial('intro')}
          />
        )}

        {/* Live Top Announcement Bar */}
        <AnnouncementBanner
          announcement={announcement}
          onOpenLink={handleOpenExternalInBrowser}
        />

        {/* Warning-Mode Terms of Copying Strike Banner */}
        {activeCopyStrike && !isCopyStrikeLockout && (
          <div className="px-4 py-2.5 bg-rose-600/12 border-b border-rose-500/30 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0 text-xs">
              <FileWarning className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span className="font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                Terms of Copying Strike #{activeCopyStrike.strikeCount}
              </span>
              <span className="text-zinc-700 dark:text-zinc-300 truncate">
                {activeCopyStrike.status === 'pending_review'
                  ? 'Your takedown proof is waiting for admin verification.'
                  : activeCopyStrike.reason}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setWarningStrikeModalOpen(true)}
              className="px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 bg-rose-600 hover:bg-rose-500 text-white transition-colors"
            >
              {activeCopyStrike.status === 'pending_review'
                ? 'View Status'
                : 'Complete Takedown Steps'}
            </button>
          </div>
        )}

        {/* Owner-Only Dashboard Google Sign-In Bar */}
        {ownerNeedsGoogleSignIn && (
          <div className="px-4 py-2.5 bg-emerald-600/12 border-b border-emerald-500/30 space-y-1.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 text-xs">
                <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                  Owner Sign-In
                </span>
                <span className="text-zinc-600 dark:text-zinc-300">
                  Sign in with Google ({BOOTSTRAPPED_ADMIN_EMAIL}) to verify as Owner.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {authError && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    Open in new tab
                  </a>
                )}
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() =>
                    void handleAdminGoogleSignIn(BOOTSTRAPPED_ADMIN_EMAIL)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              </div>
            </div>
            {authError && (
              <div className="rounded-lg bg-rose-500/12 border border-rose-500/30 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300">
                {authError}
              </div>
            )}
          </div>
        )}

        {/* Compact Mobile Top Bar */}
        <header className="lg:hidden flex h-12 items-center justify-between gap-3 px-3.5 bg-[#EEF0F4] dark:bg-[#0A0D13] border-b border-zinc-200/90 dark:border-white/[0.07] shrink-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation"
            className="adamx-btn p-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06]"
          >
            <Menu className="h-4 w-4" />
          </button>

          <span className="font-display text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap truncate">
            adamx · {VIEW_LABELS[activeView]}
          </span>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Quick search"
              className="adamx-btn p-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06]"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPanicActive(true)}
              aria-label="Activate Study Disguise"
              className="adamx-btn p-2 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06]"
            >
              <EyeOff className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Active Workspace Viewport */}
        <main className="flex-1 min-h-0 relative">
          {/* Browser View (stays mounted so open tabs never reload) */}
          <div className={activeView === 'browser' ? 'h-full w-full adamx-view-enter' : 'hidden'}>
            {effectiveRole !== 'admin' && !siteSettings.allowBrowser ? (
              <RestrictedSectionView
                sectionName="Browser"
                isGlobalDisable
                allowAppeals={false}
              />
            ) : !isOwnerLevel && effectiveBans.search ? (
              <RestrictedSectionView
                sectionName="Searching & Browser"
                reason={ownProfile?.banReason}
                banExpiresAt={ownProfile?.banExpiresAt}
                allowAppeals={siteSettings.allowAppeals}
                onSubmitAppeal={handleSectionAppeal}
              />
            ) : (
              <BrowserWorkspace
                tabs={tabs}
                activeTabId={currentTabId}
                searchEngine={settings.searchEngine}
                swReady={swBootstrapped}
                bookmarks={bookmarks}
                gamesCount={games.length}
                searchBanned={
                  effectiveBans.search && !isOwnerLevel
                }
                searchBanReason={ownProfile?.banReason || ''}
                isAdmin={effectiveRole === 'admin'}
                domainFilters={domainFilters}
                spotlightItems={spotlight.items}
                latestUpdates={publishedUpdates}
                liveFilterNotice={liveFilterNotice}
                onClearLiveFilterNotice={() => setLiveFilterNotice(null)}
                onSelectTab={setActiveTabId}
                onNewTab={handleNewTab}
                onCloseTab={handleCloseTab}
                onNavigateTab={handleNavigateTab}
                onGoBack={handleGoBack}
                onGoForward={handleGoForward}
                onReloadTab={handleReloadTab}
                onGoHome={handleGoHome}
                onTabLoaded={handleTabLoaded}
                onChangeSearchEngine={(engine) =>
                  handleUpdateSettings({ searchEngine: engine })
                }
                onToggleBookmark={handleToggleBookmark}
                onSwitchWorkspace={setActiveView}
                isRootAdminEmail={isRootAdminEmail}
                ownerNeedsGoogleSignIn={ownerNeedsGoogleSignIn}
                ownerSigningIn={signingIn}
                ownerAuthError={authError}
                onOwnerGoogleSignIn={() =>
                  void handleAdminGoogleSignIn(BOOTSTRAPPED_ADMIN_EMAIL)
                }
              />
            )}
          </div>

          {activeView !== 'browser' && (
            <div key={activeView} className="h-full w-full adamx-view-enter">
              <Suspense
                fallback={
                  <div className="h-full w-full flex items-center justify-center bg-[#F6F7F9] dark:bg-[#07090D]">
                    <div className="h-5 w-5 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
                  </div>
                }
              >
          {/* Proxys View (W3Schools Copy-and-Paste Scripts) */}
          {activeView === 'proxys' && (
            <ProxysView
              canManage={uiEffectiveRole === 'admin' || uiIsOwner}
              authorName={uiIsOwner ? 'Adam' : userDisplayName}
              onOpenInBrowser={handleOpenExternalInBrowser}
              onScriptsCountChange={setProxysCount}
            />
          )}

          {/* Proxy Iframes View */}
          {activeView === 'proxy-iframes' && (
            <ProxyIframesView onOpenInBrowser={handleOpenExternalInBrowser} />
          )}

          {/* Lightspeed Block Checker View */}
          {activeView === 'lightspeed' && (
            <LightspeedCheckerView
              onOpenInBrowser={handleOpenExternalInBrowser}
            />
          )}

          {/* Games View */}
          {activeView === 'games' &&
            (effectiveRole !== 'admin' && !siteSettings.allowGames ? (
              <RestrictedSectionView
                sectionName="Games"
                isGlobalDisable
                allowAppeals={false}
              />
            ) : !isOwnerLevel && effectiveBans.games ? (
              <RestrictedSectionView
                sectionName="Games"
                reason={ownProfile?.banReason}
                banExpiresAt={ownProfile?.banExpiresAt}
                allowAppeals={siteSettings.allowAppeals}
                onSubmitAppeal={handleSectionAppeal}
              />
            ) : (
              <GamesHub
                games={games}
                loading={gamesLoading}
                error={gamesError}
                source={gamesSource}
                favoriteIds={favoriteGames}
                recentIds={recentGames}
                playtimeMap={gamePlaytime}
                activeGame={activeGame}
                theaterMode={theaterMode}
                onToggleTheaterMode={() => setTheaterMode((v) => !v)}
                onRecordPlaytime={handleRecordGamePlaytime}
                onOpenGameRequests={(initialTitle = '') => {
                  setGameRequestsInitialTitle(initialTitle);
                  setGameRequestsOpen(true);
                }}
                onSelectGame={(game) => {
                  handleSelectGame(game);
                  if (!game) setTheaterMode(false);
                }}
                onToggleFavorite={handleToggleFavoriteGame}
                onRetryLoad={fetchGamesCatalog}
              />
            ))}

          {/* Apps View */}
          {activeView === 'apps' &&
            (effectiveRole !== 'admin' && !siteSettings.allowApps ? (
              <RestrictedSectionView
                sectionName="Apps"
                isGlobalDisable
                allowAppeals={false}
              />
            ) : !isOwnerLevel && effectiveBans.apps ? (
              <RestrictedSectionView
                sectionName="Apps"
                reason={ownProfile?.banReason}
                banExpiresAt={ownProfile?.banExpiresAt}
                allowAppeals={siteSettings.allowAppeals}
                onSubmitAppeal={handleSectionAppeal}
              />
            ) : (
              <AppsDirectory
                bookmarks={bookmarks}
                onLaunchUrl={handleOpenExternalInBrowser}
                onAddBookmark={handleAddBookmark}
                onRemoveBookmark={handleRemoveBookmark}
              />
            ))}

          {/* Soundboard View */}
          {activeView === 'soundboard' &&
            (effectiveRole !== 'admin' && !siteSettings.allowApps ? (
              <RestrictedSectionView
                sectionName="Soundboard"
                isGlobalDisable
                allowAppeals={false}
              />
            ) : !isOwnerLevel && effectiveBans.apps ? (
              <RestrictedSectionView
                sectionName="Soundboard"
                reason={ownProfile?.banReason}
                banExpiresAt={ownProfile?.banExpiresAt}
                allowAppeals={siteSettings.allowAppeals}
                onSubmitAppeal={handleSectionAppeal}
              />
            ) : (
              <SoundboardView />
            ))}

          {/* Study Studio View */}
          {activeView === 'study-tools' && <StudyStudioView />}

          {/* Admin-Only Troll Panel View */}
          {activeView === 'troll' &&
            (!uiCanAccessTroll ? (
              <RestrictedSectionView
                sectionName="Troll Panel"
                reason="Troll Panel is strictly restricted to verified administrators."
                allowAppeals={false}
              />
            ) : !isTestingSandbox && (FIREBASE_QUOTA_LOCKED || quotaDegraded) ? (
              <div className="relative h-full w-full overflow-hidden bg-[#06040A] flex items-center justify-center p-6">
                {/* Ambient Troll Panel Purple Glow Orbs */}
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-purple-600/20 blur-3xl" />
                  <div className="absolute top-1/3 -right-24 h-80 w-80 rounded-full bg-fuchsia-600/15 blur-3xl" />
                  <div className="absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-violet-600/20 blur-3xl" />
                </div>

                <div className="adamx-view-enter relative z-10 w-full max-w-md rounded-2xl border border-purple-500/35 bg-[#0D0819]/90 backdrop-blur-xl p-7 text-center space-y-5 shadow-2xl shadow-purple-950/60">
                  <div className="mx-auto relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 to-fuchsia-600 text-white shadow-lg shadow-purple-900/60 border border-purple-300/35">
                    <Ghost className="h-7 w-7" />
                    <span className="absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#0D0819] border border-fuchsia-400/50 text-fuchsia-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                    </span>
                  </div>

                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10px] font-mono uppercase tracking-wider font-semibold bg-purple-500/20 border border-purple-400/35 text-purple-200">
                      Firebase Limit Reached
                    </div>
                    <h2 className="font-display text-lg font-bold tracking-tight text-white">
                      Troll Panel Unavailable
                    </h2>
                    <p className="text-sm text-purple-100/85 leading-relaxed">
                      The Troll Panel is not available when the Firebase limit is reached. Please wait for a good time to try again.
                    </p>
                    <p className="text-xs text-purple-300/70 leading-relaxed">
                      This applies to all admins until the daily Firebase quota resets at midnight PT.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        void checkAccessViaServer(effectiveEmail, { manual: true });
                      }}
                      disabled={checkingStatus}
                      className="adamx-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 disabled:opacity-60 text-white border border-purple-300/30 shadow-lg shadow-purple-950/50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                      <span>{checkingStatus ? 'Checking…' : 'Check Again'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('browser');
                        setActiveGame(null);
                      }}
                      className="adamx-btn w-full sm:w-auto inline-flex items-center justify-center px-4 py-2 rounded-xl text-xs font-semibold border border-purple-500/30 bg-white/5 hover:bg-purple-500/15 text-purple-100"
                    >
                      Back to Browser
                    </button>
                  </div>
                </div>
              </div>
            ) : !isVerifiedAdmin && !isTestingSandbox ? (
              <StaffVerificationCard
                email={effectiveEmail}
                displayName={userDisplayName}
                roleLabel="Admin"
                signingIn={signingIn}
                authError={authError}
                onGoogleVerify={() => void handleAdminGoogleSignIn(effectiveEmail)}
                onOwnerSponsorOnDevice={
                  !isRootAdminEmail
                    ? () => void handleOwnerSponsorOnDevice()
                    : undefined
                }
                onDelegatedVerified={handleDelegatedVerified}
              />
            ) : (
              <TrollPanelView
                currentUserEmail={effectiveEmail}
                trollState={trollState}
                onStateUpdate={setTrollState}
                onTriggerLocalOverlay={triggerLocalTrollOverlay}
                onTriggerLocalNotification={pushTrollNotificationItem}
                onClearLocalNotifications={() => setActiveTrollNotifications([])}
                activeNotificationsCount={activeTrollNotifications.length}
                onResetLocalAll={() => {
                  setActiveTrollOverlay(null);
                  setActiveTrollNotifications([]);
                  setTrollCursorForcedDefault(false);
                  if (trollCursorTimerRef.current) {
                    window.clearTimeout(trollCursorTimerRef.current);
                    trollCursorTimerRef.current = null;
                  }
                }}
              />
            ))}

          {/* Public Chat View */}
          {activeView === 'chat' &&
            (FIREBASE_QUOTA_LOCKED ? (
              <FirebaseLockedView
                sectionName="Public Chat"
                onSelectView={(v) => {
                  setActiveView(v);
                  if (v !== 'games') setActiveGame(null);
                }}
              />
            ) : (
              <PublicChat
                mode="public"
                currentUserEmail={effectiveEmail}
                currentUserName={userDisplayName}
                currentUserRole={
                  uiIsOwner || isRainbowOwnerEmail(effectiveEmail)
                    ? 'Owner'
                    : uiEffectiveRole === 'admin'
                    ? 'Admin'
                    : uiEffectiveRole === 'moderator'
                    ? 'Mod'
                    : 'User'
                }
                isVerifiedModerator={isVerifiedModerator}
                hasAdminOrModRole={uiCanAccessAdmin || ownerNeedsGoogleSignIn}
                onVerifyModerator={() => void handleAdminGoogleSignIn(effectiveEmail)}
                onOpenVerifyOptions={
                  !isRootAdminEmail ? () => setActiveView('admin') : undefined
                }
                signingIn={signingIn}
                authError={authError}
                authUid={effectiveAuthUid}
                registeredUsers={allUsers}
                slsOwnerPreviewActive={slsOwnerPreviewActive}
                slsBadgeEquipped={slsBadgeEquipped}
                onToggleSlsBadge={handleToggleSlsBadge}
                onOpenSlsWelcome={() => handleOpenSlsWelcome('opened')}
                requestedChannel={requestedChatChannel}
                onRequestedChannelHandled={() => setRequestedChatChannel(null)}
              />
            ))}

          {/* Dedicated Support Section */}
          {activeView === 'support' &&
            (FIREBASE_QUOTA_LOCKED ? (
              <FirebaseLockedView
                sectionName="Support Desk"
                onSelectView={(v) => {
                  setActiveView(v);
                  if (v !== 'games') setActiveGame(null);
                }}
              />
            ) : (
              <SupportView
                mode="public"
                currentUserEmail={effectiveEmail}
                currentUserName={userDisplayName}
                isVerifiedModerator={isVerifiedModerator}
                hasAdminOrModRole={hasAdminOrModRole || ownerNeedsGoogleSignIn}
                signingIn={signingIn}
                requestedTab={requestedSupportTab}
                onRequestedTabHandled={() => setRequestedSupportTab(null)}
                onVerifyModerator={() =>
                  void handleAdminGoogleSignIn(effectiveEmail)
                }
                onOpenVerifyOptions={
                  !isRootAdminEmail ? () => setActiveView('admin') : undefined
                }
                onOpenAdminSupport={() => {
                  setAdminInitialSection('support');
                  setActiveView('admin');
                }}
                onExecuteRepairAction={async (actionId) => {
                  switch (actionId) {
                    case 'reset_proxy_session':
                      await resetVelaProxySession();
                      return 'Proxy session & cookies reset cleanly. Try reloading your site now.';
                    case 'switch_proxy_direct':
                      handleUpdateSettings({ proxyEngineMode: 'server' });
                      return 'Switched proxy engine to Direct Server mode.';
                    case 'switch_proxy_sw':
                      handleUpdateSettings({ proxyEngineMode: 'service-worker' });
                      return 'Switched proxy engine to Service Worker mode.';
                    case 'clear_stale_cache': {
                      if ('caches' in window) {
                        const names = await caches.keys().catch(() => []);
                        await Promise.all(names.map((n) => caches.delete(n).catch(() => false)));
                      }
                      return 'Cleared browser caches while keeping your login and whitelist intact.';
                    }
                    case 'resync_access':
                      if (effectiveEmail) {
                        await fetch(`/api/access-check?email=${encodeURIComponent(effectiveEmail)}`, {
                          cache: 'no-store',
                        }).catch(() => null);
                      }
                      return 'Re-synced your account, whitelist, and workspace settings.';
                    case 'reset_ui_prefs':
                      handleUpdateSettings({
                        reducedAnimations: false,
                        panicKey: 'Escape',
                        panicEnabled: true,
                      });
                      return 'Restored default UI & Panic Key preferences.';
                    case 'open_browser':
                      setActiveView('browser');
                      return 'Opened Web Browser.';
                    case 'open_games':
                      setActiveView('games');
                      return 'Opened Games Arcade.';
                    case 'open_proxys':
                      setActiveView('proxys');
                      return 'Opened Proxys (W3Schools Scripts).';
                    case 'open_chat':
                      setActiveView('chat');
                      return 'Opened Public Chat.';
                    case 'open_settings':
                      setActiveView('settings');
                      return 'Opened Settings.';
                    case 'start_tutorial':
                      handleOpenTutorial('tour');
                      return 'Launched the Guided Workspace Tutorial.';
                    case 'toggle_theme': {
                      const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
                      handleUpdateSettings({ theme: nextTheme });
                      return `Switched theme to ${nextTheme} mode.`;
                    }
                    case 'reload_app':
                      window.setTimeout(() => window.location.reload(), 300);
                      return 'Reloading adamx cleanly...';
                    default:
                      return 'Action completed.';
                  }
                }}
              />
            ))}

          {/* Live Polls View */}
          {activeView === 'polls' &&
            (FIREBASE_QUOTA_LOCKED ? (
              <FirebaseLockedView
                sectionName="Live Polls"
                onSelectView={(v) => {
                  setActiveView(v);
                  if (v !== 'games') setActiveGame(null);
                }}
              />
            ) : (
              <PollsView
                polls={livePolls}
                loading={pollsLoading}
                liveConnected={pollsLiveConnected}
                currentUserEmail={effectiveEmail}
                currentUserName={userDisplayName}
                isVerifiedModerator={isVerifiedModerator}
                hasAdminOrModRole={hasAdminOrModRole || ownerNeedsGoogleSignIn}
                signingIn={signingIn}
                onVerifyModerator={() =>
                  void handleAdminGoogleSignIn(effectiveEmail)
                }
                onOpenVerifyOptions={
                  !isRootAdminEmail ? () => setActiveView('admin') : undefined
                }
                onOpenAdminPollResults={() => {
                  setAdminInitialSection('polls');
                  setActiveView('admin');
                }}
                onPollMutated={(updatedPoll) => {
                  setLivePolls((prev) => {
                    const exists = prev.some((p) => p.id === updatedPoll.id);
                    const next = exists
                      ? prev.map((p) =>
                          p.id === updatedPoll.id ? updatedPoll : p
                        )
                      : [updatedPoll, ...prev];
                    return next.sort((a, b) => {
                      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
                      if (a.effectiveStatus !== b.effectiveStatus) {
                        return a.effectiveStatus === 'open' ? -1 : 1;
                      }
                      return b.createdAt - a.createdAt;
                    });
                  });
                }}
                onPollDeleted={(pollId) => {
                  setLivePolls((prev) => prev.filter((p) => p.id !== pollId));
                }}
              />
            ))}

          {/* Center Update Log View */}
          {activeView === 'updates' &&
            (FIREBASE_QUOTA_LOCKED ? (
              <FirebaseLockedView
                sectionName="Updates"
                onSelectView={(v) => {
                  setActiveView(v);
                  if (v !== 'games') setActiveGame(null);
                }}
              />
            ) : (
              <UpdatesFeedView
                updates={publishedUpdates}
                canManage={hasAdminOrModRole}
                onOpenAdminUpdates={() => {
                  setAdminInitialSection('announcements');
                  setActiveView('admin');
                }}
              />
            ))}

          {/* History View */}
          {activeView === 'history' &&
            (effectiveRole !== 'admin' && !siteSettings.allowHistory ? (
              <RestrictedSectionView
                sectionName="History"
                isGlobalDisable
                allowAppeals={false}
              />
            ) : !isOwnerLevel && effectiveBans.history ? (
              <RestrictedSectionView
                sectionName="History"
                reason={ownProfile?.banReason}
                banExpiresAt={ownProfile?.banExpiresAt}
                allowAppeals={siteSettings.allowAppeals}
                onSubmitAppeal={handleSectionAppeal}
              />
            ) : (
              <HistoryView
                history={history}
                onOpenUrl={handleOpenExternalInBrowser}
                onDeleteItem={(id) => {
                  setHistory((prev) => {
                    const next = prev.filter((item) => item.id !== id);
                    saveHistory(next);
                    return next;
                  });
                }}
                onClearAll={() => {
                  setHistory([]);
                  saveHistory([]);
                }}
              />
            ))}

          {/* Settings View */}
          {activeView === 'settings' &&
            (effectiveRole !== 'admin' && !siteSettings.allowSettings ? (
              <RestrictedSectionView
                sectionName="Settings"
                isGlobalDisable
                allowAppeals={false}
              />
            ) : !isOwnerLevel && effectiveBans.settings ? (
              <RestrictedSectionView
                sectionName="Settings"
                reason={ownProfile?.banReason}
                banExpiresAt={ownProfile?.banExpiresAt}
                allowAppeals={siteSettings.allowAppeals}
                onSubmitAppeal={handleSectionAppeal}
              />
            ) : (
              <SettingsView
                settings={settings}
                swStatus={swStatus}
                userEmail={effectiveEmail}
                isRootAdminEmail={isRootAdminEmail}
                onUpdateSettings={handleUpdateSettings}
                onResetProxySession={resetVelaProxySession}
                onTriggerPanic={() => setPanicActive(true)}
                onResetAllData={handleResetAllData}
                onImportBackup={handleImportBackup}
                onReplaySetup={() => {
                  setSetupIsReplay(true);
                  setShowSetup(true);
                }}
                onReplayTutorial={() => handleOpenTutorial('tour')}
              />
            ))}

          {/* Admin Panel View */}
          {activeView === 'admin' && FIREBASE_QUOTA_LOCKED && (
            <FirebaseLockedView
              sectionName="Admin Panel"
              onSelectView={(v) => {
                setActiveView(v);
                if (v !== 'games') setActiveGame(null);
              }}
            />
          )}
          {activeView === 'admin' &&
            !FIREBASE_QUOTA_LOCKED &&
            quotaDegraded &&
            hasAdminOrModRole && (
              <div className="h-full flex items-center justify-center p-6 bg-[#FAFAFA] dark:bg-[#0A0C10]">
                <div className="adamx-view-enter w-full max-w-md rounded-2xl border border-amber-500/35 bg-white dark:bg-[#11141B] p-7 text-center space-y-5 shadow-xl shadow-black/10 dark:shadow-black/40">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-6 w-6" />
                  </div>
                  <div className="space-y-2">
                    <h2 className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                      Admin Panel Unavailable
                    </h2>
                    <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                      The Admin Panel is not available when the Firebase limit is reached. Please wait for a good time to try again.
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      This applies to all admins and moderators until the daily Firebase quota resets at midnight PT.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        void checkAccessViaServer(effectiveEmail, { manual: true });
                      }}
                      disabled={checkingStatus}
                      className="adamx-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                      <span>{checkingStatus ? 'Checking…' : 'Check Again'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('browser');
                        setActiveGame(null);
                      }}
                      className="adamx-btn w-full sm:w-auto inline-flex items-center justify-center px-4 py-2 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#141822] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                    >
                      Back to Browser
                    </button>
                  </div>
                </div>
              </div>
            )}
          {activeView === 'admin' &&
            !FIREBASE_QUOTA_LOCKED &&
            isSandboxStaffPreview && (
              <AdminPanel
                initialSection={adminInitialSection}
                currentUser={{ ...currentUserProfile, role: uiEffectiveRole }}
                authUid={effectiveAuthUid || effectiveUserKey}
                isAdmin={sandboxRole === 'owner' || sandboxRole === 'admin'}
                isOwnerMode={sandboxRole === 'owner'}
                sandboxPreviewMode
                users={allUsers.length > 0 ? allUsers : [currentUserProfile]}
                whitelist={allWhitelist}
                announcement={announcement}
                updates={updates}
                auditLogs={auditLogs}
                siteSettings={siteSettings}
                domainFilters={domainFilters}
                spotlight={spotlight}
                appeals={allAppeals}
                copyStrikes={allCopyStrikes}
                livePolls={livePolls}
                slsOwnerPreviewActive={slsOwnerPreviewActive}
                slsBadgeEquipped={slsBadgeEquipped}
                onToggleSlsOwnerPreview={handleToggleSlsOwnerPreview}
                onTestSlsWelcomeGift={() => handleOpenSlsWelcome('wrapped')}
                onToggleSlsBadge={handleToggleSlsBadge}
                onUpsertWhitelist={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onDeleteWhitelist={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onUpdateUserBans={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onBanByEmail={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onDeleteUser={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onUpdateUserRole={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onAssignRoleByEmail={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onSaveAnnouncement={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onCreateUpdate={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onEditUpdate={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onDeleteUpdate={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onSaveSiteSettings={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onSaveDomainFilters={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onSaveSpotlight={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onApproveAppeal={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onDismissAppeal={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
                onDeleteAppeal={async () => {
                  throw new Error('Sandbox preview mode — live database edits are disabled on testing@gmail.com.');
                }}
              />
            )}
          {activeView === 'admin' &&
            !FIREBASE_QUOTA_LOCKED &&
            !isSandboxStaffPreview &&
            !quotaDegraded &&
            hasAdminOrModRole &&
            (!isVerifiedModerator ? (
              isStandaloneStaff ? (
                <div className="h-full flex items-center justify-center p-6 bg-[#FAFAFA] dark:bg-[#0A0C10]">
                  <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11141B] p-6 text-center space-y-4">
                    <div className="mx-auto w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                      <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                    </div>
                    <div className="space-y-1">
                      <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                        Unlocking {isStandaloneAdmin ? 'Admin' : 'Moderator'} Panel
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Activating standalone {isStandaloneAdmin ? 'Admin' : 'Moderator'} session for{' '}
                        <span className="font-medium text-zinc-700 dark:text-zinc-200">
                          {effectiveEmail}
                        </span>
                        …
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStandaloneRetryTick((t) => t + 1)}
                      className="inline-flex items-center justify-center px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                    >
                      Retry Unlock
                    </button>
                  </div>
                </div>
              ) : (
                <StaffVerificationCard
                  email={effectiveEmail}
                  displayName={userDisplayName}
                  roleLabel={effectiveRole === 'admin' ? 'Admin' : 'Moderator'}
                  signingIn={signingIn}
                  authError={authError}
                  onGoogleVerify={() => void handleAdminGoogleSignIn(effectiveEmail)}
                  onOwnerSponsorOnDevice={
                    !isRootAdminEmail
                      ? () => void handleOwnerSponsorOnDevice()
                      : undefined
                  }
                  onDelegatedVerified={handleDelegatedVerified}
                />
              )
            ) : (
              <AdminPanel
                initialSection={adminInitialSection}
                currentUser={currentUserProfile}
                authUid={effectiveAuthUid || effectiveUserKey}
                isAdmin={isVerifiedAdmin}
                isOwnerMode={isOwnerLevel}
                users={allUsers}
                whitelist={allWhitelist}
                announcement={announcement}
                updates={updates}
                auditLogs={auditLogs}
                siteSettings={siteSettings}
                domainFilters={domainFilters}
                spotlight={spotlight}
                appeals={allAppeals}
                copyStrikes={allCopyStrikes}
                livePolls={livePolls}
                onRefreshData={
                  isFirebaseStaffSession
                    ? () => {
                        void loadAdminDirectory(true);
                        void loadUpdatesFeed(true);
                      }
                    : isDelegatedForSession
                    ? () => {
                        void refreshDelegatedSnapshot();
                      }
                    : undefined
                }
                refreshingData={adminDirectoryLoading}
                onIssueCopyStrike={async (params) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'issueCopyStrike',
                      params as unknown as Record<string, unknown>
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await issueCopyStrike({
                    ...params,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  void loadAdminDirectory(true, ['copyStrikes', 'auditLogs']);
                }}
                onReviewCopyStrike={async (params) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'reviewCopyStrike',
                      {
                        email: params.strike.email,
                        decision: params.decision,
                        adminFeedback: params.adminFeedback,
                      }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await reviewCopyStrike({
                    ...params,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  void loadAdminDirectory(true, ['copyStrikes', 'users', 'auditLogs']);
                }}
                onDeleteCopyStrike={async (strike) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'deleteCopyStrike',
                      { email: strike.email, emailKey: strike.emailKey }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await deleteCopyStrike({
                    strike,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  void loadAdminDirectory(true, ['copyStrikes', 'auditLogs']);
                }}
                onPollMutated={(updatedPoll) => {
                  setLivePolls((prev) => {
                    const exists = prev.some((p) => p.id === updatedPoll.id);
                    const next = exists
                      ? prev.map((p) =>
                          p.id === updatedPoll.id ? updatedPoll : p
                        )
                      : [updatedPoll, ...prev];
                    return next.sort((a, b) => {
                      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
                      if (a.effectiveStatus !== b.effectiveStatus) {
                        return a.effectiveStatus === 'open' ? -1 : 1;
                      }
                      return b.createdAt - a.createdAt;
                    });
                  });
                }}
                onPollDeleted={(pollId) => {
                  setLivePolls((prev) => prev.filter((p) => p.id !== pollId));
                }}
                canDelegateVerify={isVerifiedOwner}
                verifiedByOwnerEmail={verifiedByOwnerEmail}
                pendingVerifyRequests={ownerDelegation.pendingRequests}
                delegatedGrants={ownerDelegation.grants}
                ownerSigningIn={signingIn}
                onOwnerGoogleSignIn={
                  isRootAdminEmail
                    ? () =>
                        void handleAdminGoogleSignIn(BOOTSTRAPPED_ADMIN_EMAIL)
                    : undefined
                }
                slsOwnerPreviewActive={slsOwnerPreviewActive}
                slsBadgeEquipped={slsBadgeEquipped}
                onToggleSlsOwnerPreview={
                  isVerifiedOwner ? handleToggleSlsOwnerPreview : undefined
                }
                onTestSlsWelcomeGift={
                  isVerifiedOwner
                    ? () => handleOpenSlsWelcome('wrapped')
                    : undefined
                }
                onToggleSlsBadge={
                  isVerifiedOwner ? handleToggleSlsBadge : undefined
                }
                onGrantStaffVerify={
                  isVerifiedOwner
                    ? async (email, role) => {
                        const cleaned = normalizeEmail(email);
                        const resolvedRole: 'admin' | 'moderator' =
                          role === 'moderator' ? 'moderator' : 'admin';
                        const res = await grantStaffVerification({
                          email: cleaned,
                          role: resolvedRole,
                          generateCode: true,
                        });
                        // Belt-and-suspenders write to Firestore so target's browser auto-unlocks immediately
                        void setDoc(
                          doc(db, 'staffGrants', emailToKey(cleaned)),
                          {
                            email: cleaned,
                            role: resolvedRole,
                            active: true,
                            verifiedBy: BOOTSTRAPPED_ADMIN_EMAIL,
                            verifiedAt: serverTimestamp(),
                            updatedAt: serverTimestamp(),
                          },
                          { merge: true }
                        ).catch(() => {});
                        setOwnerDelegation((prev) => ({
                          ...prev,
                          leaseActive: true,
                          pendingRequests: res.pendingRequests,
                          grants: res.grants,
                        }));
                        return res.verificationCode;
                      }
                    : undefined
                }
                onApproveVerifyRequest={
                  isVerifiedOwner
                    ? async (requestId, approve) => {
                        const reqMatch = ownerDelegation.pendingRequests.find(
                          (r) => r.id === requestId
                        );
                        const res = await approveOrDenyVerifyRequest({
                          requestId,
                          approve,
                        });
                        if (approve && reqMatch) {
                          const cleaned = normalizeEmail(reqMatch.email);
                          void setDoc(
                            doc(db, 'staffGrants', emailToKey(cleaned)),
                            {
                              email: cleaned,
                              role: reqMatch.role,
                              active: true,
                              verifiedBy: BOOTSTRAPPED_ADMIN_EMAIL,
                              verifiedAt: serverTimestamp(),
                              updatedAt: serverTimestamp(),
                            },
                            { merge: true }
                          ).catch(() => {});
                        }
                        setOwnerDelegation((prev) => ({
                          ...prev,
                          leaseActive: true,
                          pendingRequests: res.pendingRequests,
                          grants: res.grants,
                        }));
                      }
                    : undefined
                }
                onRevokeStaffVerify={
                  isVerifiedOwner
                    ? async (email) => {
                        const cleaned = normalizeEmail(email);
                        const res = await revokeStaffVerification(cleaned);
                        void deleteDoc(
                          doc(db, 'staffGrants', emailToKey(cleaned))
                        ).catch(() => {});
                        setOwnerDelegation((prev) => ({
                          ...prev,
                          pendingRequests: res.pendingRequests,
                          grants: res.grants,
                        }));
                      }
                    : undefined
                }
                onUpsertWhitelist={async (params) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'upsertWhitelist',
                      params as unknown as Record<string, unknown>
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await upsertWhitelistEntry({
                    ...params,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  void loadAdminDirectory(true, ['whitelist', 'users']);
                }}
                onDeleteWhitelist={async (email, matchedUserUid) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'deleteWhitelist',
                      { email, matchedUserUid }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await deleteWhitelistEntry({
                    email,
                    matchedUserUid,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  void loadAdminDirectory(true, ['whitelist', 'users']);
                }}
                onUpdateUserBans={async (params) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'updateUserBans',
                      params as unknown as Record<string, unknown>
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await updateUserBans({
                    ...params,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  void loadAdminDirectory(true, ['users']);
                }}
                onBanByEmail={async (params) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'banUserByEmail',
                      params as unknown as Record<string, unknown>
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await banUserByEmail({
                    ...params,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  void loadAdminDirectory(true, ['users']);
                }}
                onDeleteUser={async (targetUser) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'deleteUser',
                      { targetUser }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await deleteUserRecord({
                    targetUser,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  if (isVerifiedOwner) {
                    const cleaned = normalizeEmail(targetUser.email);
                    void deleteDoc(
                      doc(db, 'staffGrants', emailToKey(cleaned))
                    ).catch(() => {});
                    revokeStaffVerification(cleaned)
                      .then((res) =>
                        setOwnerDelegation((prev) => ({
                          ...prev,
                          pendingRequests: res.pendingRequests,
                          grants: res.grants,
                        }))
                      )
                      .catch(() => {});
                  }
                  void loadAdminDirectory(true, ['users', 'whitelist']);
                }}
                onUpdateUserRole={async (targetUser, newRole) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'updateUserRole',
                      { targetUser, newRole }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await updateUserRole({
                    targetUser,
                    newRole,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  if (isVerifiedOwner && newRole === 'viewer') {
                    const cleaned = normalizeEmail(targetUser.email);
                    void deleteDoc(
                      doc(db, 'staffGrants', emailToKey(cleaned))
                    ).catch(() => {});
                    revokeStaffVerification(cleaned)
                      .then((res) =>
                        setOwnerDelegation((prev) => ({
                          ...prev,
                          pendingRequests: res.pendingRequests,
                          grants: res.grants,
                        }))
                      )
                      .catch(() => {});
                  }
                  void loadAdminDirectory(true, ['users']);
                }}
                onAssignRoleByEmail={async (email, displayName, newRole) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'assignRoleByEmail',
                      { email, displayName, newRole }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await assignRoleByEmail({
                    email,
                    displayName,
                    newRole,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  if (isVerifiedOwner && newRole === 'viewer') {
                    const cleaned = normalizeEmail(email);
                    void deleteDoc(
                      doc(db, 'staffGrants', emailToKey(cleaned))
                    ).catch(() => {});
                    revokeStaffVerification(cleaned)
                      .then((res) =>
                        setOwnerDelegation((prev) => ({
                          ...prev,
                          pendingRequests: res.pendingRequests,
                          grants: res.grants,
                        }))
                      )
                      .catch(() => {});
                  }
                  void loadAdminDirectory(true, ['users']);
                }}
                onSaveAnnouncement={async (params) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'saveAnnouncement',
                      params as unknown as Record<string, unknown>
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await saveAnnouncement({
                    ...params,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                    actorName: userDisplayName,
                  });
                  const now = Date.now();
                  serverUpdatedAtRef.current.announcement = now;
                  setAnnouncement({
                    ...params,
                    updatedBy: userDisplayName,
                    updatedAt: now,
                  });
                }}
                onCreateUpdate={async (params) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'createUpdate',
                      { ...params, authorName: userDisplayName }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await createUpdateEntry({
                    ...params,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                    actorName: userDisplayName,
                  });
                  void loadUpdatesFeed(true);
                }}
                onEditUpdate={async (params) => {
                  if (isDelegatedForSession && delegatedSession) {
                    const { id, ...patch } = params;
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'updateUpdateEntry',
                      { id, patch }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await editUpdateEntry({
                    ...params,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                    actorName: userDisplayName,
                  });
                  void loadUpdatesFeed(true);
                }}
                onDeleteUpdate={async (id, title) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'deleteUpdateEntry',
                      { id, title }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await removeUpdateEntry({
                    id,
                    title,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                  });
                  void loadUpdatesFeed(true);
                }}
                onSaveSiteSettings={async (config) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'saveSiteSettings',
                      { settings: config }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await saveSiteSettings({
                    config,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                    actorName: userDisplayName,
                  });
                  const now = Date.now();
                  serverUpdatedAtRef.current.siteSettings = now;
                  setSiteSettings({
                    ...config,
                    updatedBy: userDisplayName,
                    updatedAt: now,
                  });
                }}
                onSaveDomainFilters={async (next) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'saveDomainFilters',
                      { filters: next }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await saveDomainFilters({
                    ...next,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                    actorName: userDisplayName,
                  });
                  const now = Date.now();
                  serverUpdatedAtRef.current.domainFilters = now;
                  setDomainFilters({
                    ...next,
                    updatedBy: userDisplayName,
                    updatedAt: now,
                  });
                }}
                onSaveSpotlight={async (items) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'saveSpotlight',
                      { items }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await saveSpotlightConfig({
                    items,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(authUser!.email || effectiveEmail),
                    actorName: userDisplayName,
                  });
                  const now = Date.now();
                  serverUpdatedAtRef.current.spotlight = now;
                  setSpotlight({
                    items,
                    updatedBy: userDisplayName,
                    updatedAt: now,
                  });
                }}
                onApproveAppeal={async (appeal, note) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'resolveAppeal',
                      { appeal, decision: 'approved', resolutionNote: note }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  if (appeal.kind === 'whitelist_request' && isVerifiedAdmin) {
                    await upsertWhitelistEntry({
                      email: appeal.email,
                      displayName: appeal.displayName,
                      note: note || 'Approved via access request',
                      active: true,
                      matchedUserUid: appeal.uid,
                      actorUid: authUser!.uid,
                      actorEmail: normalizeEmail(
                        authUser!.email || effectiveEmail
                      ),
                    });
                  } else if (appeal.kind === 'ban_appeal') {
                    const matched = allUsers.find(
                      (u) =>
                        u.uid === appeal.uid ||
                        normalizeEmail(u.email) === normalizeEmail(appeal.email)
                    );
                    if (matched) {
                      await updateUserBans({
                        targetUser: matched,
                        bans: { ...DEFAULT_BANS },
                        banReason: '',
                        banExpiresAt: 0,
                        actorUid: authUser!.uid,
                        actorEmail: normalizeEmail(
                          authUser!.email || effectiveEmail
                        ),
                      });
                    }
                  }
                  await resolveAppeal({
                    appeal,
                    status: 'approved',
                    resolutionNote: note,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(
                      authUser!.email || effectiveEmail
                    ),
                    actorName: userDisplayName,
                  });
                  void loadAdminDirectory(true, ['appeals', 'whitelist', 'users']);
                }}
                onDismissAppeal={async (appeal, note) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'resolveAppeal',
                      { appeal, decision: 'dismissed', resolutionNote: note }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await resolveAppeal({
                    appeal,
                    status: 'dismissed',
                    resolutionNote: note,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(
                      authUser!.email || effectiveEmail
                    ),
                    actorName: userDisplayName,
                  });
                  void loadAdminDirectory(true, ['appeals']);
                }}
                onDeleteAppeal={async (appeal) => {
                  if (isDelegatedForSession && delegatedSession) {
                    await executeDelegatedAdminAction(
                      delegatedSession.token,
                      'deleteAppeal',
                      { appealId: appeal.id, email: appeal.email }
                    );
                    await refreshDelegatedSnapshot();
                    return;
                  }
                  await deleteAppealRecord({
                    appeal,
                    actorUid: authUser!.uid,
                    actorEmail: normalizeEmail(
                      authUser!.email || effectiveEmail
                    ),
                  });
                  void loadAdminDirectory(true, ['appeals']);
                }}
              />
            ))}
              </Suspense>
            </div>
          )}
        </main>
      </div>

      {/* Global Quick Command Palette (Ctrl+K) */}
      <CommandPalette
        open={commandPaletteOpen && !panicActive}
        onClose={() => setCommandPaletteOpen(false)}
        activeView={activeView}
        canAccessAdmin={uiCanAccessAdmin}
        canAccessTroll={uiCanAccessTroll}
        theme={settings.theme}
        cursorStyle={settings.cursorStyle ?? 'adaptive'}
        games={games}
        bookmarks={bookmarks}
        searchEngine={settings.searchEngine}
        onSelectView={(view) => {
          setActiveView(view);
          if (view !== 'games') setActiveGame(null);
        }}
        onLaunchGame={(game) => {
          setActiveView('games');
          handleSelectGame(game);
        }}
        onOpenUrl={handleOpenExternalInBrowser}
        onNewTab={() => {
          setActiveView('browser');
          handleNewTab();
        }}
        onToggleTheme={() =>
          handleUpdateSettings({
            theme: settings.theme === 'dark' ? 'light' : 'dark',
          })
        }
        onCycleCursorStyle={() => {
          const order: CursorStyleId[] = ['adaptive', 'precision', 'spotlight', 'system'];
          const current = settings.cursorStyle ?? 'adaptive';
          const next = order[(order.indexOf(current) + 1) % order.length];
          handleUpdateSettings({ cursorStyle: next });
        }}
        onTriggerPanic={() => setPanicActive(true)}
        onStopSoundboard={() => {
          soundboardEngine.stopAll();
          trollAudio.stopAll();
        }}
        onOpenGameRequests={() => {
          setGameRequestsInitialTitle('');
          setGameRequestsOpen(true);
        }}
        onOpenQuickNotes={() => setQuickNotesOpen(true)}
        onOpenFocusTimer={() => setFocusTimerOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onStartTutorial={() => handleOpenTutorial('tour')}
      />

      {/* Lazy-Loaded Utility Modals (only fetch chunk when opened) */}
      <Suspense fallback={null}>
        {gameRequestsOpen && !panicActive && (
          <GameRequestsModal
            open
            onClose={() => setGameRequestsOpen(false)}
            games={games}
            initialTitle={gameRequestsInitialTitle}
            userEmail={effectiveEmail}
            userName={userDisplayName}
            canModerate={hasAdminOrModRole}
            onLaunchGame={(game) => {
              setActiveView('games');
              handleSelectGame(game);
            }}
          />
        )}

        {quickNotesOpen && !panicActive && (
          <QuickNotesModal
            open
            onClose={() => setQuickNotesOpen(false)}
          />
        )}

        {shortcutsOpen && !panicActive && (
          <ShortcutsModal
            open
            onClose={() => setShortcutsOpen(false)}
            panicKey={settings.panicKey}
          />
        )}

        {tutorialOpen && !panicActive && (
          <WorkspaceTutorial
            open
            initialStage={tutorialStage}
            userDisplayName={effectiveEmail ? userDisplayName : ''}
            gamesCount={games.length}
            panicKey={settings.panicKey}
            reducedAnimations={settings.reducedAnimations}
            currentView={activeView}
            onNavigateView={handleTutorialNavigateView}
            onComplete={handleCompleteTutorial}
            onSkip={handleSkipTutorial}
          />
        )}
      </Suspense>

      {/* Focus / Study Pomodoro Timer */}
      <FocusTimerModal
        open={focusTimerOpen && !panicActive}
        onClose={() => setFocusTimerOpen(false)}
        presetId={focusPresetId}
        remainingSec={focusRemainingSec}
        totalSec={focusTotalSec}
        running={focusRunning}
        soundEnabled={focusSoundEnabled}
        completedCount={focusCompletedCount}
        onSelectPreset={(preset) => {
          setFocusRunning(false);
          setFocusPresetId(preset.id);
          setFocusTotalSec(preset.minutes * 60);
          setFocusRemainingSec(preset.minutes * 60);
        }}
        onToggleRunning={() => {
          if (focusRemainingSec === 0) {
            const p =
              FOCUS_TIMER_PRESETS.find((x) => x.id === focusPresetId) ??
              FOCUS_TIMER_PRESETS[0];
            setFocusTotalSec(p.minutes * 60);
            setFocusRemainingSec(p.minutes * 60);
            setFocusRunning(true);
          } else {
            setFocusRunning((r) => !r);
          }
        }}
        onReset={() => {
          const p =
            FOCUS_TIMER_PRESETS.find((x) => x.id === focusPresetId) ??
            FOCUS_TIMER_PRESETS[0];
          setFocusRunning(false);
          setFocusTotalSec(p.minutes * 60);
          setFocusRemainingSec(p.minutes * 60);
        }}
        onToggleSound={() => setFocusSoundEnabled((v) => !v)}
      />

      {/* Active Admin Troll Overlays & Prank Toast Stack (hidden in Study Disguise) */}
      {!panicActive && activeTrollOverlay?.type === 'ban' && (
        <FakeBanOverlay
          config={activeTrollOverlay.config}
          recipientEmail={effectiveEmail}
          onClose={() => setActiveTrollOverlay(null)}
        />
      )}
      {!panicActive && activeTrollOverlay?.type === 'lightspeed' && (
        <FakeLightspeedOverlay
          config={activeTrollOverlay.config}
          recipientEmail={effectiveEmail}
          onClose={() => setActiveTrollOverlay(null)}
        />
      )}
      {!panicActive && activeTrollOverlay?.type === 'update' && (
        <FakeSystemUpdateOverlay
          config={activeTrollOverlay.config}
          onClose={() => setActiveTrollOverlay(null)}
        />
      )}
      {!panicActive && (
        <PrankNotificationStack
          items={activeTrollNotifications}
          onDismiss={(id) =>
            setActiveTrollNotifications((prev) =>
              prev.filter((item) => item.id !== id)
            )
          }
        />
      )}

      {/* Global Real-Time Live Support (Admins & Mods) + @Ping Mention Notifications */}
      {!panicActive &&
        (staffSupportAlerts.length > 0 ||
          (chatMentionAlerts.length > 0 && activeView !== 'chat')) && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed top-4 right-4 z-[95] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-sm"
        >
          {staffSupportAlerts.map((alert) => {
            const isUrgentLive =
              alert.kind === 'human_escalation' ||
              alert.kind === 'live_request' ||
              alert.urgency === 'urgent' ||
              alert.urgency === 'high';
            const badgeText =
              alert.kind === 'human_escalation'
                ? 'Escalated'
                : alert.kind === 'live_request'
                ? 'Live Support'
                : alert.kind === 'member_reply'
                ? 'Live Reply'
                : 'New Ticket';
            const subtitle =
              alert.kind === 'live_request'
                ? 'Needs a live admin or mod right now'
                : alert.kind === 'human_escalation'
                ? 'Requested human staff assistance'
                : alert.kind === 'member_reply'
                ? 'Member replied on an active ticket'
                : 'New support ticket waiting for staff';

            return (
              <div
                key={alert.id}
                className={`adamx-view-enter rounded-xl border bg-white/95 dark:bg-[#141720]/95 backdrop-blur-md shadow-2xl shadow-black/20 dark:shadow-black/60 p-4 ring-1 ${
                  isUrgentLive
                    ? 'border-rose-500/60 ring-rose-500/35'
                    : 'border-emerald-500/50 ring-emerald-500/30'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                      isUrgentLive
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35'
                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/35'
                    }`}
                  >
                    <Headphones className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                          {alert.requesterName}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wide shrink-0 ${
                            isUrgentLive
                              ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                              : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full animate-pulse ${
                              isUrgentLive ? 'bg-rose-500' : 'bg-emerald-500'
                            }`}
                          />
                          {badgeText}
                        </span>
                        {alert.ticketNumber && alert.ticketNumber !== 'LIVE' && (
                          <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                            {alert.ticketNumber}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setStaffSupportAlerts((prev) =>
                            prev.filter((a) => a.id !== alert.id)
                          )
                        }
                        aria-label="Dismiss live support alert"
                        className="rounded-md p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-zinc-700 dark:text-zinc-200 leading-relaxed line-clamp-2 break-words">
                      {alert.preview || alert.summary}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span
                        className={`text-[11px] font-medium truncate ${
                          isUrgentLive
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {subtitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setStaffSupportAlerts((prev) =>
                            prev.filter((a) => a.id !== alert.id)
                          );
                          setSupportUnreadAlertsCount(0);
                          setRequestedSupportTab('staff-queue');
                          setActiveView('support');
                          setActiveGame(null);
                          setTheaterMode(false);
                        }}
                        className={`adamx-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-white shrink-0 ${
                          isUrgentLive
                            ? 'bg-rose-600 hover:bg-rose-500'
                            : 'bg-emerald-600 hover:bg-emerald-500'
                        }`}
                      >
                        Open Queue
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {activeView !== 'chat' &&
            chatMentionAlerts.map((ping) => (
              <div
                key={ping.id}
                className="adamx-view-enter rounded-xl border border-amber-500/50 bg-white/95 dark:bg-[#141720]/95 backdrop-blur-md shadow-2xl shadow-black/20 dark:shadow-black/60 p-4 ring-1 ring-amber-400/35"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/35">
                    <AtSign className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                          {ping.senderUsername}
                        </span>
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wide bg-amber-500/20 text-amber-700 dark:text-amber-300 shrink-0">
                          {ping.mentionsEveryone ? '@everyone' : 'Pinged you'}
                        </span>
                        <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                          #{ping.channelId}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setChatMentionAlerts((prev) =>
                            prev.filter((a) => a.id !== ping.id)
                          )
                        }
                        aria-label="Dismiss ping notification"
                        className="rounded-md p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-zinc-700 dark:text-zinc-200 leading-relaxed line-clamp-2 break-words">
                      {ping.preview}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                        New mention in chat
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setChatMentionAlerts((prev) =>
                            prev.filter((a) => a.id !== ping.id)
                          );
                          setRequestedChatChannel(ping.channelId);
                          setActiveView('chat');
                          setActiveGame(null);
                          setTheaterMode(false);
                        }}
                        className="adamx-btn inline-flex items-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-400 px-2.5 py-1 text-xs font-semibold text-zinc-950"
                      >
                        Jump to Chat
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Global Chat Activity Notification (triggers when chat wakes up after 5+ min idle) */}
      {!panicActive &&
        chatPopupAlert &&
        chatMentionAlerts.length === 0 &&
        staffSupportAlerts.length === 0 &&
        activeView !== 'chat' && (
        <div
          role="status"
          aria-live="polite"
          className="adamx-view-enter fixed top-4 right-4 z-[92] w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-[#11141C]/95 backdrop-blur-md shadow-xl shadow-black/15 dark:shadow-black/50 p-4"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                    {chatPopupAlert.username || 'Someone'}
                  </span>
                  <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                    #{chatPopupAlert.channelId === 'support' ? 'support' : 'general'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setChatPopupAlert(null);
                    if (chatPopupTimerRef.current) {
                      window.clearTimeout(chatPopupTimerRef.current);
                      chatPopupTimerRef.current = null;
                    }
                  }}
                  aria-label="Dismiss chat notification"
                  className="rounded-md p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed line-clamp-2 break-words">
                {chatPopupAlert.preview}
              </p>
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                  New message in chat
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setChatPopupAlert(null);
                    if (chatPopupTimerRef.current) {
                      window.clearTimeout(chatPopupTimerRef.current);
                      chatPopupTimerRef.current = null;
                    }
                    setActiveView('chat');
                  }}
                  className="adamx-btn inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-white"
                >
                  Open Chat
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SLS Owner Welcome Gift & Badge Modal */}
      <SlsOwnerWelcomeModal
        open={!panicActive && !tutorialOpen && hasSlsOwnerExperience && slsWelcomeOpen}
        initialStage={slsWelcomeStage}
        displayName={userDisplayName}
        email={effectiveEmail}
        isPermanentOwner={isPermanentSlsOwner}
        isAdminPreview={slsOwnerPreviewActive && !isPermanentSlsOwner}
        badgeEquipped={slsBadgeEquipped}
        onToggleBadge={handleToggleSlsBadge}
        onClose={handleCloseSlsWelcome}
        onDeactivatePreview={
          slsOwnerPreviewActive && !isPermanentSlsOwner
            ? () => handleToggleSlsOwnerPreview(false)
            : undefined
        }
      />

      {/* Centered New Admins & Moderators Acceptance Notification (shown once per visitor) */}
      <StaffAcceptanceModal
        open={!panicActive && !tutorialOpen && staffAnnouncementOpen}
        onClose={handleDismissStaffAnnouncement}
      />

      {/* Outdated Version Refresh Prompt Modal */}
      <OutdatedVersionModal
        open={!panicActive && !tutorialOpen && outdatedVersion && !outdatedModalDismissed}
        latestVersion={latestAppVersion}
        onLater={() => setOutdatedModalDismissed(true)}
      />

      {/* Full-Screen Study Disguise Overlay */}
      {panicActive && (
        <PanicDisguise
          panicKey={settings.panicKey}
          preset={effectivePanicDisguisePreset}
          onExit={() => setPanicActive(false)}
        />
      )}

      {/* 120fps GPU-Accelerated Custom Pointer (auto-disables in iframes, touch devices, Panic Disguise & active trolls) */}
      <CustomCursor
        style={settings.cursorStyle ?? 'adaptive'}
        disabled={
          panicActive ||
          Boolean(activeTrollOverlay) ||
          activeTrollNotifications.length > 0 ||
          trollCursorForcedDefault ||
          Boolean(settings.reducedAnimations)
        }
      />
    </div>
    <NukeRuntimeOverlay
      userEmail={effectiveEmail}
      userDisplayName={userDisplayName}
      isImmuneAdmin={isOwnerLevel || isOwnerAccount}
      appShellId="adamx-app-shell"
    />
    </>
  );
}
