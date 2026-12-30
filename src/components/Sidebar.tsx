import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Bookmark,
  Clock,
  Code2,
  Compass,
  EyeOff,
  Gamepad2,
  Ghost,
  Gift,
  Grid2x2,
  Keyboard,
  Layers,
  LifeBuoy,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  StickyNote,
  Sun,
  Timer,
  Volume2,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  SiteSettingsConfig,
  UserBans,
  UserRole,
  WorkspaceView,
} from '../types';
import { SlsOwnerBadge } from './SlsOwnerBadge';
import { RainbowOwnerBadge } from './RainbowOwnerBadge';
import { isRainbowOwnerEmail } from '../lib/ownerBadge';

interface SidebarProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  bookmarks: BookmarkItem[];
  onOpenBookmark: (url: string, title?: string) => void;
  gamesCount: number;
  proxysCount?: number;
  openTabsCount: number;
  livePollsCount?: number;
  chatUnreadPingsCount?: number;
  supportAlertsCount?: number;
  updatesCount: number;
  canAccessAdmin: boolean;
  canAccessTroll?: boolean;
  adminBadgeCount: number;
  effectiveBans: UserBans;
  siteSettings: SiteSettingsConfig;
  userDisplayName: string;
  userEmail: string;
  userRole: UserRole;
  isOwner?: boolean;
  isRootAdminEmail?: boolean;
  ownerNeedsGoogleSignIn?: boolean;
  ownerSigningIn?: boolean;
  ownerAuthError?: string | null;
  onOwnerGoogleSignIn?: () => void;
  onSignOut: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  panicKey: string;
  onTriggerPanic: () => void;
  onOpenCommandPalette?: () => void;
  onOpenQuickNotes?: () => void;
  onOpenFocusTimer?: () => void;
  onOpenShortcuts?: () => void;
  focusTimerRunning?: boolean;
  focusTimerLabel?: string;
  firebaseLocked?: boolean;
  hasSlsOwnerExperience?: boolean;
  slsBadgeEquipped?: boolean;
  isSlsPreviewMode?: boolean;
  onOpenSlsWelcome?: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavGroup {
  label: string;
  items: Array<{
    id: WorkspaceView;
    label: string;
    icon: typeof Compass;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'browser', label: 'Browser', icon: Compass },
      { id: 'proxys', label: 'Proxys', icon: Code2 },
      { id: 'proxy-iframes', label: 'Proxy Iframes', icon: Layers },
      { id: 'lightspeed', label: 'Lightspeed Checker', icon: ShieldAlert },
      { id: 'games', label: 'Games', icon: Gamepad2 },
      { id: 'apps', label: 'Apps', icon: Grid2x2 },
      { id: 'soundboard', label: 'Soundboard', icon: Volume2 },
      { id: 'study-tools', label: 'Study Studio', icon: BookOpen },
    ],
  },
  {
    label: 'Community',
    items: [
      { id: 'chat', label: 'Public Chat', icon: MessageSquare },
      { id: 'polls', label: 'Live Polls', icon: BarChart3 },
      { id: 'support', label: 'Support', icon: LifeBuoy },
      { id: 'updates', label: 'Updates', icon: Megaphone },
    ],
  },
  {
    label: 'Library',
    items: [
      { id: 'history', label: 'History', icon: Clock },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const SIDEBAR_COLLAPSED_KEY = 'adamx_sidebar_collapsed_v1';

function readCollapsedPref(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

export const Sidebar = memo(function Sidebar({
  activeView,
  onSelectView,
  bookmarks,
  onOpenBookmark,
  gamesCount,
  proxysCount = 0,
  openTabsCount,
  livePollsCount = 0,
  chatUnreadPingsCount = 0,
  supportAlertsCount = 0,
  updatesCount,
  canAccessAdmin,
  canAccessTroll = false,
  adminBadgeCount,
  effectiveBans,
  siteSettings,
  userDisplayName,
  userEmail,
  userRole,
  isOwner = false,
  isRootAdminEmail = false,
  ownerNeedsGoogleSignIn = false,
  ownerSigningIn = false,
  ownerAuthError = null,
  onOwnerGoogleSignIn,
  onSignOut,
  theme,
  onToggleTheme,
  panicKey,
  onTriggerPanic,
  onOpenCommandPalette,
  onOpenQuickNotes,
  onOpenFocusTimer,
  onOpenShortcuts,
  focusTimerRunning = false,
  focusTimerLabel,
  firebaseLocked = false,
  hasSlsOwnerExperience = false,
  slsBadgeEquipped = false,
  isSlsPreviewMode = false,
  onOpenSlsWelcome,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState<boolean>(() => readCollapsedPref());
  const navContainerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Partial<Record<WorkspaceView, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{
    top: number;
    height: number;
    visible: boolean;
    animate: boolean;
  }>({ top: 0, height: 0, visible: false, animate: false });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const syncIndicator = (allowAnimate: boolean) => {
    const container = navContainerRef.current;
    const btn = itemRefs.current[activeView];
    if (!container || !btn) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const nextTop = btnRect.top - containerRect.top + container.scrollTop;
    const nextHeight = btnRect.height;
    setIndicator((prev) => ({
      top: nextTop,
      height: nextHeight,
      visible: nextHeight > 0,
      animate: allowAnimate && prev.visible,
    }));
  };

  useLayoutEffect(() => {
    syncIndicator(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, mobileOpen, collapsed]);

  useEffect(() => {
    const onResize = () => syncIndicator(false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, collapsed]);

  const isFirebaseSection = (id: WorkspaceView): boolean =>
    id === 'chat' ||
    id === 'support' ||
    id === 'polls' ||
    id === 'updates' ||
    id === 'admin';

  const isSectionLocked = (id: WorkspaceView): boolean => {
    if (firebaseLocked && isFirebaseSection(id)) return true;
    if (userRole === 'admin') return false;
    if (id === 'browser') return effectiveBans.search || !siteSettings.allowBrowser;
    if (id === 'games') return effectiveBans.games || !siteSettings.allowGames;
    if (id === 'apps' || id === 'soundboard') return effectiveBans.apps || !siteSettings.allowApps;
    if (id === 'history') return effectiveBans.history || !siteSettings.allowHistory;
    if (id === 'settings') return effectiveBans.settings || !siteSettings.allowSettings;
    return false;
  };

  const displayName = firebaseLocked
    ? 'Local Access'
    : userDisplayName || userEmail.split('@')[0] || 'Member';
  const avatarInitials = displayName
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'A';

  const renderSidebarBody = (isDesktop: boolean) => {
    const isCompact = isDesktop && collapsed;

    return (
      <div className="flex h-full flex-col bg-[#EEF0F4] dark:bg-[#0A0D13] border-r border-zinc-200/90 dark:border-white/[0.07]">
        {/* Brand Header */}
        <div
          className={`flex h-14 items-center border-b border-zinc-200/80 dark:border-white/[0.06] shrink-0 ${
            isCompact ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!isCompact ? (
            <button
              type="button"
              onClick={() => {
                onSelectView('browser');
                onCloseMobile();
              }}
              className="group flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg py-1"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 dark:bg-emerald-600 text-white font-display font-extrabold text-sm tracking-tight transition-transform duration-150 group-hover:scale-105">
                a
              </span>
              <span className="font-display text-[15px] font-bold tracking-tight text-zinc-900 dark:text-zinc-50 whitespace-nowrap">
                adamx
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="adamx-btn flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06]"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}

          {isDesktop && !isCompact && (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="adamx-btn p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}

          {!isDesktop && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Quick Command Launcher */}
        {onOpenCommandPalette && (
          <div className={`${isCompact ? 'px-2.5' : 'px-3'} pt-3 pb-1 shrink-0`}>
            <button
              type="button"
              data-tour="command-palette"
              onClick={() => {
                onCloseMobile();
                onOpenCommandPalette();
              }}
              title="Quick Command Palette (Ctrl+K)"
              aria-label="Open command palette"
              className={`adamx-btn adamx-panel group w-full flex items-center rounded-xl text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:border-emerald-500/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                isCompact ? 'justify-center h-9 px-0' : 'justify-between gap-2 px-3 py-2'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Search className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500 group-hover:text-emerald-500 transition-colors shrink-0" />
                {!isCompact && <span className="truncate">Search or jump...</span>}
              </span>
              {!isCompact && (
                <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.05] border border-zinc-200/80 dark:border-white/[0.08] text-zinc-500 dark:text-zinc-400 shrink-0">
                  ⌘K
                </kbd>
              )}
            </button>
          </div>
        )}

        {/* Scrollable Primary Navigation + Bookmarks */}
        <div
          ref={isDesktop ? navContainerRef : undefined}
          className={`relative flex-1 overflow-y-auto ${isCompact ? 'px-2.5' : 'px-3'} py-2 space-y-4`}
        >
          {/* Smooth Sliding Active Indicator Plate */}
          {isDesktop && indicator.visible && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 right-2.5 rounded-lg bg-white dark:bg-[#141A24] ring-1 ring-zinc-200/90 dark:ring-white/[0.09] shadow-xs"
              style={{
                top: 0,
                height: `${indicator.height}px`,
                transform: `translate3d(0, ${indicator.top}px, 0)`,
                transition: indicator.animate
                  ? 'transform 190ms cubic-bezier(0.16, 1, 0.3, 1), height 160ms ease'
                  : 'none',
              }}
            />
          )}

          <nav aria-label="Workspace navigation" className="space-y-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="space-y-0.5">
                {!isCompact && (
                  <div className="px-2.5 pb-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500 select-none">
                    {group.label}
                  </div>
                )}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeView === item.id;
                  const locked = isSectionLocked(item.id);
                  const count =
                    item.id === 'games' && gamesCount > 0
                      ? gamesCount
                      : item.id === 'proxys' && proxysCount > 0
                      ? proxysCount
                      : item.id === 'browser' && openTabsCount > 1
                      ? openTabsCount
                      : item.id === 'polls' && livePollsCount > 0
                      ? livePollsCount
                      : item.id === 'updates' && updatesCount > 0
                      ? updatesCount
                      : null;

                  return (
                    <button
                      key={item.id}
                      ref={
                        isDesktop
                          ? (el) => {
                              itemRefs.current[item.id] = el;
                            }
                          : undefined
                      }
                      type="button"
                      data-tour={`nav-${item.id}`}
                      title={isCompact ? item.label : undefined}
                      onClick={() => {
                        onSelectView(item.id);
                        onCloseMobile();
                      }}
                      className={`adamx-btn group relative z-10 w-full flex items-center rounded-lg text-[13px] font-medium whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        isCompact
                          ? 'justify-center h-9 px-0'
                          : 'justify-between px-2.5 py-2'
                      } ${
                        isActive
                          ? isDesktop
                            ? 'text-zinc-950 dark:text-white font-semibold'
                            : 'bg-white dark:bg-[#141A24] ring-1 ring-zinc-200/90 dark:ring-white/[0.09] text-zinc-950 dark:text-white font-semibold'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/50 dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <span className={`relative flex items-center ${isCompact ? '' : 'gap-2.5 min-w-0'}`}>
                        <Icon
                          className={`h-4 w-4 shrink-0 transition-colors ${
                            isActive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.id === 'chat' && chatUnreadPingsCount > 0 && !locked
                              ? 'text-amber-500 dark:text-amber-400'
                              : item.id === 'support' && supportAlertsCount > 0 && !locked
                              ? 'text-rose-500 dark:text-rose-400'
                              : 'text-zinc-500 dark:text-zinc-500 group-hover:text-zinc-800 dark:group-hover:text-zinc-200'
                          }`}
                        />
                        {isCompact &&
                          ((item.id === 'chat' && chatUnreadPingsCount > 0) ||
                            (item.id === 'support' && supportAlertsCount > 0)) &&
                          !locked && (
                            <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-[#EEF0F4] dark:ring-[#0A0D13]" />
                          )}
                        {!isCompact && <span className="truncate">{item.label}</span>}
                      </span>
                      {!isCompact &&
                        (locked ? (
                          <Lock className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                        ) : item.id === 'chat' && chatUnreadPingsCount > 0 ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold tabular-nums bg-rose-600 text-white shadow-xs shrink-0">
                            @{chatUnreadPingsCount > 9 ? '9+' : chatUnreadPingsCount}
                          </span>
                        ) : item.id === 'support' && supportAlertsCount > 0 ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold tabular-nums bg-rose-600 text-white shadow-xs shrink-0">
                            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                            {supportAlertsCount > 9 ? '9+' : supportAlertsCount}
                          </span>
                        ) : count !== null ? (
                          <span
                            className={`font-mono text-[11px] tabular-nums ${
                              isActive
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'text-zinc-400 dark:text-zinc-500'
                            }`}
                          >
                            {count}
                          </span>
                        ) : null)}
                    </button>
                  );
                })}
              </div>
            ))}

            {/* Staff Controls */}
            {(canAccessAdmin || canAccessTroll || firebaseLocked) && (
              <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.06] space-y-1">
                {!isCompact && (
                  <div className="px-2.5 pb-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500 select-none">
                    Staff
                  </div>
                )}
                {(canAccessAdmin || firebaseLocked) && (
                  <button
                    type="button"
                    title={isCompact ? 'Admin Panel' : undefined}
                    onClick={() => {
                      onSelectView('admin');
                      onCloseMobile();
                    }}
                    className={`adamx-btn group w-full flex items-center rounded-lg text-[13px] font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      isCompact ? 'justify-center h-9 px-0' : 'justify-between px-2.5 py-2'
                    } ${
                      activeView === 'admin'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : firebaseLocked
                        ? 'text-zinc-500 hover:bg-zinc-200/60 dark:hover:bg-white/[0.04]'
                        : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'
                    }`}
                  >
                    <span className={`flex items-center ${isCompact ? '' : 'gap-2.5 min-w-0'}`}>
                      <Shield className="h-4 w-4 shrink-0" />
                      {!isCompact && <span className="truncate">Admin Panel</span>}
                    </span>
                    {!isCompact &&
                      (firebaseLocked ? (
                        <Lock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                      ) : adminBadgeCount > 0 ? (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            activeView === 'admin'
                              ? 'text-emerald-100'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {adminBadgeCount}
                        </span>
                      ) : null)}
                  </button>
                )}

                {canAccessTroll && (
                  <button
                    type="button"
                    title={isCompact ? 'Troll Panel' : undefined}
                    onClick={() => {
                      onSelectView('troll');
                      onCloseMobile();
                    }}
                    className={`adamx-btn group w-full flex items-center rounded-lg text-[13px] font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 ${
                      isCompact ? 'justify-center h-9 px-0' : 'justify-between px-2.5 py-2'
                    } ${
                      activeView === 'troll'
                        ? 'bg-purple-600 text-white shadow-xs'
                        : 'text-purple-700 dark:text-purple-300 hover:bg-purple-500/12'
                    }`}
                  >
                    <span className={`flex items-center ${isCompact ? '' : 'gap-2.5 min-w-0'}`}>
                      <Ghost className="h-4 w-4 shrink-0" />
                      {!isCompact && <span className="truncate">Troll Panel</span>}
                    </span>
                    {!isCompact && (
                      <span
                        className={`text-[10px] font-mono ${
                          activeView === 'troll'
                            ? 'text-purple-100'
                            : 'text-purple-500 dark:text-purple-400/80'
                        }`}
                      >
                        Admin
                      </span>
                    )}
                  </button>
                )}
              </div>
            )}

            {/* Owner Google Sign-In / Verified Indicator */}
            {!isCompact && !firebaseLocked && ownerNeedsGoogleSignIn && onOwnerGoogleSignIn && (
              <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.06] space-y-1.5">
                <button
                  type="button"
                  disabled={ownerSigningIn}
                  onClick={() => {
                    onOwnerGoogleSignIn();
                    onCloseMobile();
                  }}
                  className="adamx-btn adamx-cta-shine w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap disabled:opacity-60"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Shield className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {ownerSigningIn ? 'Signing in...' : 'Sign in with Google'}
                    </span>
                  </span>
                  <span className="text-[10px] font-mono text-emerald-100 shrink-0">Owner</span>
                </button>
                {ownerAuthError && (
                  <p className="px-1 text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                    {ownerAuthError}
                  </p>
                )}
              </div>
            )}

            {!isCompact && isRootAdminEmail && isOwner && !ownerNeedsGoogleSignIn && (
              <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.06]">
                <div className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                  <span className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Owner Verified</span>
                  </span>
                  <span className="text-[10px] font-mono opacity-80 shrink-0">Google</span>
                </div>
              </div>
            )}
          </nav>

          {/* Pinned Bookmarks (Expanded only) */}
          {!isCompact && (
            <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.06]">
              <div className="flex items-center justify-between px-2.5 pb-1">
                <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                  Bookmarks
                </span>
                {bookmarks.length > 0 && (
                  <span className="font-mono text-[10px] tabular-nums text-zinc-400 dark:text-zinc-500">
                    {bookmarks.length}
                  </span>
                )}
              </div>
              {bookmarks.length === 0 ? (
                <p className="px-2.5 py-1.5 text-xs text-zinc-500 dark:text-zinc-500 leading-relaxed">
                  Star any page in the address bar to pin it here.
                </p>
              ) : (
                <div className="space-y-0.5">
                  {bookmarks.slice(0, 6).map((bm) => (
                    <button
                      key={bm.id}
                      type="button"
                      onClick={() => {
                        onOpenBookmark(bm.url, bm.title);
                        onCloseMobile();
                      }}
                      className="adamx-btn group w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/50 dark:hover:bg-white/[0.04] text-left"
                    >
                      <Bookmark className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500 group-hover:text-emerald-500 transition-colors" />
                      <span className="truncate">{bm.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div
          className={`${
            isCompact ? 'p-2 space-y-2' : 'p-3 space-y-2'
          } border-t border-zinc-200/80 dark:border-white/[0.06] shrink-0`}
        >
          {/* Compact Quick Utilities Row: Notes, Focus Timer, Shortcuts */}
          {!isCompact && (onOpenQuickNotes || onOpenFocusTimer || onOpenShortcuts) && (
            <div data-tour="quick-tools" className="grid grid-cols-3 gap-1.5">
              {onOpenQuickNotes && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenQuickNotes();
                    onCloseMobile();
                  }}
                  title="Quick Notes (Ctrl+Shift+N)"
                  className="adamx-btn adamx-panel flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:border-emerald-500/45 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap"
                >
                  <StickyNote className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span>Notes</span>
                </button>
              )}
              {onOpenFocusTimer && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenFocusTimer();
                    onCloseMobile();
                  }}
                  title="Focus Timer"
                  className={`adamx-btn flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-medium border whitespace-nowrap tabular-nums ${
                    focusTimerRunning
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-mono'
                      : 'adamx-panel text-zinc-600 dark:text-zinc-300 hover:border-emerald-500/45 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <Timer className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span>{focusTimerRunning && focusTimerLabel ? focusTimerLabel : 'Focus'}</span>
                </button>
              )}
              {onOpenShortcuts && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenShortcuts();
                    onCloseMobile();
                  }}
                  title="Keyboard Shortcuts (?)"
                  className="adamx-btn adamx-panel flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:border-emerald-500/45 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap"
                >
                  <Keyboard className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span>Keys</span>
                </button>
              )}
            </div>
          )}

          {/* Disguise + Theme Row */}
          {isCompact ? (
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                data-tour="panic-disguise"
                onClick={onTriggerPanic}
                title={`Study Disguise (${panicKey})`}
                aria-label="Study Disguise"
                className="adamx-btn adamx-panel flex h-9 w-9 items-center justify-center rounded-lg text-emerald-600 dark:text-emerald-400 hover:border-emerald-500/45"
              >
                <EyeOff className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onToggleTheme}
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-label="Toggle theme"
                className="adamx-btn flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06]"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-tour="panic-disguise"
                onClick={onTriggerPanic}
                className="adamx-btn adamx-panel group flex-1 flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/45 hover:text-zinc-900 dark:hover:text-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <span className="flex items-center gap-2 whitespace-nowrap">
                  <EyeOff className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Disguise</span>
                </span>
                <kbd className="font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
                  {panicKey === '`' ? '`' : panicKey}
                </kbd>
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                title={theme === 'dark' ? 'Light Appearance' : 'Dark Appearance'}
                aria-label={theme === 'dark' ? 'Switch to Light Appearance' : 'Switch to Dark Appearance'}
                className="adamx-btn adamx-panel flex h-[34px] w-[34px] items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:border-emerald-500/45 shrink-0"
              >
                {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>
            </div>
          )}

          {/* SLS Owner Welcome Gift Trigger */}
          {!firebaseLocked && hasSlsOwnerExperience && onOpenSlsWelcome && (
            isCompact ? (
              <button
                type="button"
                onClick={() => {
                  onOpenSlsWelcome();
                  onCloseMobile();
                }}
                title={isSlsPreviewMode ? 'SLS Owner Welcome Gift (Preview)' : 'SLS Owner Welcome Gift'}
                aria-label="Open SLS Owner Welcome Gift"
                className="adamx-btn mx-auto flex h-9 w-9 items-center justify-center rounded-lg bg-red-600/15 border border-red-500/35 text-red-500 dark:text-red-400 hover:bg-red-600/25"
              >
                <Gift className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onOpenSlsWelcome();
                  onCloseMobile();
                }}
                className="adamx-btn w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold bg-red-600/12 border border-red-500/35 text-red-700 dark:text-red-300 hover:bg-red-600/20"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Gift className="h-3.5 w-3.5 text-red-500 dark:text-red-400 shrink-0" />
                  <span className="truncate">
                    {isSlsPreviewMode ? 'SLS Gift · Preview' : 'SLS Owner Gift'}
                  </span>
                </span>
                <SlsOwnerBadge size="xs" />
              </button>
            )
          )}

          {/* Signed-in Account Summary */}
          {isCompact ? (
            !firebaseLocked && (
              <button
                type="button"
                onClick={onSignOut}
                title={`Sign out (${userEmail})`}
                aria-label="Sign out"
                className="adamx-btn mx-auto flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:text-rose-500 hover:bg-rose-500/10"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )
          ) : (
            <div className="adamx-panel px-2.5 py-2 rounded-xl flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900/90 dark:bg-white/[0.08] text-[11px] font-display font-bold text-white dark:text-zinc-200 shrink-0 select-none">
                  {avatarInitials}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {displayName}
                    </span>
                    {!firebaseLocked && hasSlsOwnerExperience && slsBadgeEquipped && (
                      <SlsOwnerBadge size="xs" />
                    )}
                    {!firebaseLocked && (isOwner || isRainbowOwnerEmail(userEmail)) ? (
                      <RainbowOwnerBadge size="xs" />
                    ) : !firebaseLocked && userRole === 'admin' ? (
                      <span className="text-[10px] font-mono font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                        · Admin
                      </span>
                    ) : !firebaseLocked && userRole === 'moderator' ? (
                      <span className="text-[10px] font-mono font-medium text-sky-600 dark:text-sky-400 shrink-0">
                        · Mod
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-500 truncate">
                    {firebaseLocked ? 'Firebase locked' : userEmail}
                  </div>
                </div>
              </div>
              {!firebaseLocked && (
                <button
                  type="button"
                  onClick={onSignOut}
                  aria-label="Sign out"
                  title="Sign out"
                  className="adamx-btn p-1.5 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Collapsible Rail */}
      <aside
        className={`hidden lg:block shrink-0 h-full transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[68px]' : 'w-[252px]'
        }`}
      >
        {renderSidebarBody(true)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="adamx-backdrop-in fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="adamx-drawer-in relative z-10 w-68 max-w-[84vw] h-full shadow-2xl">
            {renderSidebarBody(false)}
          </aside>
        </div>
      )}
    </>
  );
});
