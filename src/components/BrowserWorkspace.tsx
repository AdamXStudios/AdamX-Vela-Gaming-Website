import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Gamepad2,
  Globe,
  Grid2x2,
  Home,
  Lock,
  Maximize2,
  Megaphone,
  MessageSquare,
  Minimize2,
  Pin,
  Plus,
  RotateCw,
  Search,
  Shield,
  Sparkles,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  BrowserTab,
  DomainFilterConfig,
  SearchEngineId,
  SpotlightItem,
  UpdateEntry,
  WorkspaceView,
} from '../types';
import {
  SEARCH_ENGINES,
  buildProxyFrameUrl,
  extractDisplayDomain,
  resolveInputToUrl,
} from '../lib/proxy';
import { checkBuiltInSafetyFilter, checkContentFilter } from '../lib/adamxService';
import { handleSpotlightMove } from '../lib/spotlightHover';

const HERO_BACKDROP = '/src/assets/images/adamx_workspace_hero_1797730495277.jpg';
const ARCADE_IMAGE = '/src/assets/images/adamx_arcade_stage_1797730495801.jpg';
const APPS_IMAGE = '/src/assets/images/adamx_apps_surface_1797730496839.jpg';

interface BrowserWorkspaceProps {
  tabs: BrowserTab[];
  activeTabId: string;
  searchEngine: SearchEngineId;
  swReady: boolean;
  bookmarks: BookmarkItem[];
  gamesCount: number;
  searchBanned: boolean;
  searchBanReason: string;
  isAdmin: boolean;
  domainFilters: DomainFilterConfig;
  spotlightItems: SpotlightItem[];
  latestUpdates: UpdateEntry[];
  liveFilterNotice?: string | null;
  onClearLiveFilterNotice?: () => void;
  onSelectTab: (id: string) => void;
  onNewTab: (initialUrl?: string, initialTitle?: string) => void;
  onCloseTab: (id: string) => void;
  onNavigateTab: (tabId: string, url: string) => void;
  onGoBack: (tabId: string) => void;
  onGoForward: (tabId: string) => void;
  onReloadTab: (tabId: string) => void;
  onGoHome: (tabId: string) => void;
  onTabLoaded: (tabId: string) => void;
  onChangeSearchEngine: (engine: SearchEngineId) => void;
  onToggleBookmark: (url: string, title: string) => void;
  onSwitchWorkspace: (view: WorkspaceView) => void;
  isRootAdminEmail?: boolean;
  ownerNeedsGoogleSignIn?: boolean;
  ownerSigningIn?: boolean;
  ownerAuthError?: string | null;
  onOwnerGoogleSignIn?: () => void;
}

export function BrowserWorkspace({
  tabs,
  activeTabId,
  searchEngine,
  swReady,
  bookmarks,
  gamesCount,
  searchBanned,
  searchBanReason,
  isAdmin,
  domainFilters,
  spotlightItems,
  latestUpdates,
  liveFilterNotice,
  onClearLiveFilterNotice,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onNavigateTab,
  onGoBack,
  onGoForward,
  onReloadTab,
  onGoHome,
  onTabLoaded,
  onChangeSearchEngine,
  onToggleBookmark,
  onSwitchWorkspace,
  ownerNeedsGoogleSignIn = false,
  ownerSigningIn = false,
  ownerAuthError = null,
  onOwnerGoogleSignIn,
}: BrowserWorkspaceProps) {
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const [addressValue, setAddressValue] = useState(activeTab?.url || '');
  const [homeQuery, setHomeQuery] = useState('');
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [arcadeImgFailed, setArcadeImgFailed] = useState(false);
  const [appsImgFailed, setAppsImgFailed] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (liveFilterNotice) {
      setBlockedNotice(liveFilterNotice);
    }
  }, [liveFilterNotice]);

  useEffect(() => {
    const raw = activeTab?.url || '';
    if (raw.startsWith('/api/search')) {
      try {
        const q = new URL(raw, 'https://vela.local').searchParams.get('q') || '';
        setAddressValue(q);
        return;
      } catch {
        // Fall back to raw
      }
    }
    if (raw.startsWith('/api/yt')) {
      try {
        const parsed = new URL(raw, 'https://vela.local');
        const v = parsed.searchParams.get('v');
        const q = parsed.searchParams.get('q');
        if (v) {
          setAddressValue(`https://www.youtube.com/watch?v=${v}`);
        } else if (q) {
          setAddressValue(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`);
        } else {
          setAddressValue('https://www.youtube.com/');
        }
        return;
      } catch {
        setAddressValue('https://www.youtube.com/');
        return;
      }
    }
    setAddressValue(raw);
  }, [activeTab?.id, activeTab?.url]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const attemptNavigate = (rawInput: string, tabId: string): boolean => {
    if (searchBanned) {
      setBlockedNotice(
        searchBanReason ||
          'Your account is restricted from searching and browsing in adamx.'
      );
      return false;
    }
    const resolved = resolveInputToUrl(rawInput, searchEngine);
    if (!resolved) return false;
    const builtInViolation = checkBuiltInSafetyFilter(rawInput, resolved);
    if (builtInViolation) {
      setBlockedNotice(builtInViolation);
      return false;
    }
    if (!isAdmin) {
      const violation = checkContentFilter(rawInput, resolved, domainFilters);
      if (violation) {
        setBlockedNotice(violation);
        return false;
      }
    }
    setBlockedNotice(null);
    onClearLiveFilterNotice?.();
    onNavigateTab(tabId, resolved);
    return true;
  };

  const handleOmniboxSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeTab) return;
    attemptNavigate(addressValue, activeTab.id);
  };

  const handleHomeSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeTab) return;
    if (attemptNavigate(homeQuery, activeTab.id)) {
      setHomeQuery('');
    }
  };

  const handleToggleFullscreen = async () => {
    if (!stageRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await stageRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen unavailable in restricted environments
    }
  };

  const isBookmarked = Boolean(
    activeTab?.url && bookmarks.some((b) => b.url === activeTab.url)
  );
  const canBack = Boolean(activeTab && activeTab.historyIndex > 0);
  const canForward = Boolean(
    activeTab && activeTab.historyIndex < activeTab.history.length - 1
  );

  const quickDockItems: Array<{
    view: WorkspaceView;
    title: string;
    subtitle: string;
    icon: typeof Gamepad2;
  }> = [
    {
      view: 'games',
      title: 'Games Arcade',
      subtitle: gamesCount > 0 ? `${gamesCount} instant titles` : 'HTML5 arcade',
      icon: Gamepad2,
    },
    {
      view: 'soundboard',
      title: 'Soundboard',
      subtitle: 'Zero-latency pads & TTS',
      icon: Volume2,
    },
    {
      view: 'apps',
      title: 'Web Apps',
      subtitle: `${bookmarks.length} pinned shortcuts`,
      icon: Grid2x2,
    },
    {
      view: 'chat',
      title: 'Public Chat',
      subtitle: 'Live community lounge',
      icon: MessageSquare,
    },
  ];

  return (
    <div ref={stageRef} className="flex flex-col h-full bg-[#F6F7F9] dark:bg-[#07090D]">
      {/* Machined Multi-Tab Strip */}
      <div className="no-scrollbar flex items-center gap-1 px-2.5 pt-2 bg-[#EEF0F4] dark:bg-[#0A0D13] border-b border-zinc-200/90 dark:border-white/[0.07] overflow-x-auto shrink-0">
        {tabs.map((tab) => {
          const isCurrent = tab.id === activeTab?.id;
          return (
            <div
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              role="tab"
              aria-selected={isCurrent}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectTab(tab.id);
                }
              }}
              className={`adamx-tab-in group relative flex items-center gap-2 min-w-[136px] max-w-[224px] h-9 px-3 rounded-t-lg text-xs font-medium cursor-pointer transition-[background-color,color,border-color] duration-150 shrink-0 border-t border-x ${
                isCurrent
                  ? 'bg-[#F6F7F9] dark:bg-[#07090D] text-zinc-950 dark:text-zinc-50 border-zinc-200/90 dark:border-white/[0.08] -mb-px'
                  : 'bg-transparent text-zinc-500 dark:text-zinc-400 border-transparent hover:bg-zinc-200/55 dark:hover:bg-white/[0.04] hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {isCurrent && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-3 right-3 h-[2px] rounded-full bg-emerald-500"
                />
              )}
              {tab.isLoading ? (
                <RotateCw className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-500" />
              ) : (
                <Globe
                  className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                    isCurrent
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-zinc-400 dark:text-zinc-500'
                  }`}
                />
              )}
              <span className="truncate flex-1">{tab.title || 'New Tab'}</span>
              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label={`Close ${tab.title || 'tab'}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  className="p-0.5 rounded hover:bg-zinc-300/80 dark:hover:bg-white/[0.1] text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => onNewTab()}
          aria-label="Open new tab"
          className="adamx-btn group flex items-center justify-center h-8 w-8 mb-1 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06] shrink-0"
        >
          <Plus className="h-4 w-4 transition-transform duration-150 group-hover:rotate-90" />
        </button>
      </div>

      {/* Precision Browser Address Toolbar */}
      <div className="flex items-center gap-2 px-3 py-2 bg-[#F6F7F9] dark:bg-[#07090D] border-b border-zinc-200/80 dark:border-white/[0.06] shrink-0">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={!canBack}
            onClick={() => activeTab && onGoBack(activeTab.id)}
            aria-label="Back"
            className="adamx-btn p-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!canForward}
            onClick={() => activeTab && onGoForward(activeTab.id)}
            aria-label="Forward"
            className="adamx-btn p-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none"
          >
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!activeTab?.url}
            onClick={() => activeTab && onReloadTab(activeTab.id)}
            aria-label="Reload page"
            className="adamx-btn group p-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none"
          >
            <RotateCw
              className={`h-4 w-4 transition-transform duration-200 ${
                activeTab?.isLoading ? 'animate-spin text-emerald-500' : 'group-hover:rotate-90'
              }`}
            />
          </button>
          <button
            type="button"
            onClick={() => activeTab && onGoHome(activeTab.id)}
            aria-label="Tab home"
            className="adamx-btn p-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06]"
          >
            <Home className="h-4 w-4" />
          </button>
        </div>

        {/* Omnibox */}
        <form onSubmit={handleOmniboxSubmit} className="flex-1 min-w-0">
          <div className="relative flex items-center">
            <span className="pointer-events-none absolute left-3 text-zinc-400 dark:text-zinc-500">
              {activeTab?.url ? (
                <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
            </span>
            <input
              type="text"
              value={addressValue}
              onChange={(e) => setAddressValue(e.target.value)}
              disabled={searchBanned}
              placeholder={
                searchBanned
                  ? 'Searching is restricted for your account'
                  : 'Search or enter website URL (e.g. wikipedia.org, github.com)'
              }
              aria-label="Address bar"
              className="w-full h-9 pl-9 pr-10 rounded-xl text-[13px] font-mono bg-white dark:bg-[#0E1118] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:font-sans placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60 transition-[border-color,box-shadow] duration-150"
            />
            {activeTab?.url && (
              <button
                type="button"
                onClick={() =>
                  onToggleBookmark(
                    activeTab.url,
                    activeTab.title || extractDisplayDomain(activeTab.url)
                  )
                }
                aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
                className="adamx-btn absolute right-2 p-1 rounded-md text-zinc-400 hover:text-amber-500"
              >
                <Star
                  className={`h-4 w-4 transition-transform duration-150 ${
                    isBookmarked ? 'fill-amber-400 text-amber-400 adamx-star-pop' : 'hover:scale-110'
                  }`}
                />
              </button>
            )}
          </div>
        </form>

        <button
          type="button"
          onClick={handleToggleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen browser'}
          className="adamx-btn p-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] shrink-0"
        >
          {isFullscreen ? (
            <Minimize2 className="h-4 w-4" />
          ) : (
            <Maximize2 className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Inline Filter / Search Ban Notice */}
      {blockedNotice && (
        <div className="adamx-view-enter px-4 py-2 bg-rose-500/10 border-b border-rose-500/25 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{blockedNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setBlockedNotice(null);
              onClearLiveFilterNotice?.();
            }}
            aria-label="Dismiss filter warning"
            className="p-0.5 rounded hover:bg-rose-500/15"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Viewport Stage */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        {tabs.map((tab) => {
          const isCurrent = tab.id === activeTab?.id;

          if (!tab.url) {
            if (!isCurrent) return null;
            return (
              <div
                key={tab.id}
                className="h-full overflow-y-auto px-5 py-7 md:px-10 md:py-9"
              >
                <div className="mx-auto max-w-6xl space-y-9 pb-8">
                  {/* Obsidian Studio Hero Omnibox Stage */}
                  <section
                    onMouseMove={handleSpotlightMove}
                    className="adamx-stagger-in relative overflow-hidden rounded-2xl border border-zinc-200/90 dark:border-white/[0.09] bg-[#090C11] shadow-xl shadow-black/15 dark:shadow-black/50"
                    style={{ '--stagger-i': 0 } as CSSProperties}
                  >
                    {!heroImgFailed ? (
                      <img
                        src={HERO_BACKDROP}
                        alt="Architectural obsidian glass studio monolith"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgFailed(true)}
                        className="absolute inset-0 h-full w-full object-cover object-right opacity-75"
                      />
                    ) : (
                      <div className="absolute inset-0 bg-gradient-to-br from-[#0F172A] via-[#090C11] to-emerald-950/35" />
                    )}
                    <div
                      className="absolute inset-0 bg-gradient-to-r from-[#07090D] via-[#07090D]/86 to-[#07090D]/28"
                      aria-hidden="true"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'radial-gradient(460px circle at var(--mx, 72%) var(--my, 30%), color-mix(in srgb, var(--color-emerald-500) 13%, transparent), transparent 65%)',
                      }}
                    />

                    <div className="relative z-10 px-6 py-9 md:px-11 md:py-12 max-w-3xl">
                      {ownerNeedsGoogleSignIn && onOwnerGoogleSignIn && (
                        <div className="mb-6 rounded-xl bg-emerald-500/12 border border-emerald-400/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <Shield className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white">
                                Owner Verification Required
                              </div>
                              <div className="text-xs text-emerald-100/80">
                                Sign in with Google to unlock your Owner badge and Admin Panel.
                              </div>
                              {ownerAuthError && (
                                <div className="mt-1 text-xs text-rose-300 font-medium">
                                  {ownerAuthError}
                                </div>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={ownerSigningIn}
                            onClick={onOwnerGoogleSignIn}
                            className="adamx-btn adamx-cta-shine inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 whitespace-nowrap shrink-0"
                          >
                            <Shield className="h-3.5 w-3.5" />
                            <span>
                              {ownerSigningIn ? 'Signing in...' : 'Sign in with Google'}
                            </span>
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-emerald-400 mb-3 tabular-nums">
                        <span>adamx Workspace</span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span>Multi-Tab Proxy</span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span>{gamesCount > 0 ? `${gamesCount} Instant Games` : 'HTML5 Arcade'}</span>
                      </div>

                      <h1 className="font-display text-3xl md:text-[2.6rem] font-bold tracking-tight text-white text-balance leading-[1.12]">
                        Private browsing and instant arcade, built for speed.
                      </h1>
                      <p className="mt-3.5 text-sm md:text-[15px] text-zinc-300/90 leading-relaxed max-w-xl">
                        Browse any site through the built-in proxy engine with zero clutter, instant tab cloaking, and direct access to hundreds of HTML5 titles.
                      </p>

                      {/* Primary Hero Search Form */}
                      <form onSubmit={handleHomeSubmit} className="mt-7 flex flex-col sm:flex-row gap-2.5">
                        <div className="relative flex-1 group">
                          <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400 group-focus-within:text-emerald-400 transition-colors" />
                          <input
                            type="text"
                            value={homeQuery}
                            onChange={(e) => setHomeQuery(e.target.value)}
                            disabled={searchBanned}
                            placeholder={
                              searchBanned
                                ? 'Searching is restricted for your account'
                                : 'Search the web or enter any URL...'
                            }
                            className="w-full h-12 pl-11 pr-4 rounded-xl text-sm bg-[#0E1118]/92 border border-white/[0.12] text-white placeholder:text-zinc-400 focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/30 disabled:opacity-60 transition-[border-color,box-shadow] duration-150"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={searchBanned}
                          className="adamx-btn adamx-cta-shine h-12 px-6 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white shadow-lg shadow-emerald-950/50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                        >
                          Launch Proxy
                        </button>
                      </form>

                      {/* Search Engine Segmented Switcher */}
                      <div className="mt-4 flex flex-wrap items-center gap-1">
                        <span className="text-xs text-zinc-400 mr-1.5">Engine</span>
                        {SEARCH_ENGINES.map((eng) => {
                          const active = searchEngine === eng.id;
                          return (
                            <button
                              key={eng.id}
                              type="button"
                              onClick={() => onChangeSearchEngine(eng.id)}
                              className={`adamx-btn px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                                active
                                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/35'
                                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
                              }`}
                            >
                              {eng.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>

                  {/* Quick Workspace Dock */}
                  <section aria-label="Workspace shortcuts" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {quickDockItems.map((item, idx) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.view}
                          type="button"
                          onMouseMove={handleSpotlightMove}
                          onClick={() => onSwitchWorkspace(item.view)}
                          style={{ '--stagger-i': idx + 1 } as CSSProperties}
                          className="adamx-stagger-in adamx-panel adamx-spotlight-card group flex items-center gap-3.5 p-4 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-100 dark:bg-white/[0.05] text-zinc-700 dark:text-zinc-200 group-hover:bg-emerald-500/15 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors shrink-0">
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {item.title}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                              {item.subtitle}
                            </div>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 text-zinc-400 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-hover:text-emerald-500 transition-all duration-150 shrink-0" />
                        </button>
                      );
                    })}
                  </section>

                  {/* Quick Bookmarks Strip */}
                  {bookmarks.length > 0 && (
                    <section aria-labelledby="quick-bookmarks-heading">
                      <div className="flex items-center justify-between mb-3.5">
                        <h2
                          id="quick-bookmarks-heading"
                          className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100"
                        >
                          Quick Launch
                        </h2>
                        <button
                          type="button"
                          onClick={() => onSwitchWorkspace('apps')}
                          className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                        >
                          Browse all apps
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                        {bookmarks.slice(0, 6).map((bm, idx) => (
                          <button
                            key={bm.id}
                            type="button"
                            onMouseMove={handleSpotlightMove}
                            onClick={() => attemptNavigate(bm.url, tab.id)}
                            style={{ '--stagger-i': idx + 2 } as CSSProperties}
                            className="adamx-stagger-in adamx-panel adamx-spotlight-card group flex flex-col items-start p-3.5 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                          >
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-100 dark:bg-white/[0.05] text-zinc-700 dark:text-zinc-300 group-hover:bg-emerald-500/15 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors mb-2.5">
                              <Bookmark className="h-3.5 w-3.5" />
                            </div>
                            <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 truncate w-full">
                              {bm.title}
                            </span>
                            <span className="mt-0.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-500 truncate w-full">
                              {extractDisplayDomain(bm.url)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Center Update Log Preview */}
                  {latestUpdates.length > 0 && (
                    <section aria-labelledby="center-updates-heading">
                      <div className="flex items-center justify-between mb-3.5">
                        <h2
                          id="center-updates-heading"
                          className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2"
                        >
                          <Megaphone className="h-3.5 w-3.5 text-emerald-500" />
                          <span>Latest Updates</span>
                        </h2>
                        <button
                          type="button"
                          onClick={() => onSwitchWorkspace('updates')}
                          className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                        >
                          View all updates
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {latestUpdates.slice(0, 2).map((entry, idx) => (
                          <button
                            key={entry.id}
                            type="button"
                            onMouseMove={handleSpotlightMove}
                            onClick={() => onSwitchWorkspace('updates')}
                            style={{ '--stagger-i': idx + 2 } as CSSProperties}
                            className="adamx-stagger-in adamx-panel adamx-spotlight-card rounded-xl p-5 text-left space-y-2"
                          >
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                              {entry.pinned && (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                                  <Pin className="h-3 w-3" /> Pinned ·
                                </span>
                              )}
                              <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                                {entry.version}
                              </span>
                              <span>·</span>
                              <span className="capitalize">{entry.category}</span>
                              <span>·</span>
                              <span>{entry.dateLabel}</span>
                            </div>
                            <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                              {entry.title}
                            </h3>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                              {entry.description}
                            </p>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Admin Spotlight Featured Links */}
                  {spotlightItems.length > 0 && (
                    <section aria-labelledby="spotlight-heading">
                      <div className="flex items-center justify-between mb-3.5">
                        <h2
                          id="spotlight-heading"
                          className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                          <span>Featured by Admin</span>
                        </h2>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        {spotlightItems.map((item, idx) => (
                          <button
                            key={item.id}
                            type="button"
                            onMouseMove={handleSpotlightMove}
                            onClick={() => attemptNavigate(item.url, tab.id)}
                            style={{ '--stagger-i': idx + 2 } as CSSProperties}
                            className="adamx-stagger-in adamx-panel adamx-spotlight-card group flex flex-col items-start p-4 rounded-xl text-left"
                          >
                            <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                              {item.category}
                            </div>
                            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mt-1 truncate w-full">
                              {item.title}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate w-full">
                              {item.description || extractDisplayDomain(item.url)}
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* 2-Column Studio Highlights */}
                  <section className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
                    <button
                      type="button"
                      onMouseMove={handleSpotlightMove}
                      onClick={() => onSwitchWorkspace('games')}
                      className="adamx-panel adamx-spotlight-card group flex flex-col overflow-hidden rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      <div className="relative h-44 w-full overflow-hidden bg-[#0A0D13]">
                        {!arcadeImgFailed ? (
                          <img
                            src={ARCADE_IMAGE}
                            alt="Precision matte anodized arcade stage"
                            referrerPolicy="no-referrer"
                            onError={() => setArcadeImgFailed(true)}
                            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                          />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center bg-zinc-900 text-emerald-400">
                            <Gamepad2 className="h-10 w-10" />
                          </div>
                        )}
                      </div>
                      <div className="p-5 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1.5 tabular-nums">
                            HTML5 Arcade · {gamesCount > 0 ? `${gamesCount} titles` : 'Live catalog'}
                          </div>
                          <h3 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                            Play the full instant games library
                          </h3>
                          <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                            Search instantaneously, track playtime, toggle theater mode, and request new games directly from the community queue.
                          </p>
                        </div>
                        <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          <span>Open Games Library</span>
                          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-1" />
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onMouseMove={handleSpotlightMove}
                      onClick={() => onSwitchWorkspace('settings')}
                      className="adamx-panel adamx-spotlight-card group flex flex-col overflow-hidden rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      <div className="relative h-44 w-full overflow-hidden bg-[#0A0D13]">
                        {!appsImgFailed ? (
                          <img
                            src={APPS_IMAGE}
                            alt="Frosted smoked glass and brushed titanium layers"
                            referrerPolicy="no-referrer"
                            onError={() => setAppsImgFailed(true)}
                            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                          />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center bg-zinc-900 text-emerald-400">
                            <Shield className="h-10 w-10" />
                          </div>
                        )}
                      </div>
                      <div className="p-5 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                            Tab Cloaker · Instant Study Disguise
                          </div>
                          <h3 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                            Customize cloaking, accents &amp; hotkeys
                          </h3>
                          <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                            Disguise your tab as Classroom, Drive, or Desmos, pick your accent palette, and swap screens instantaneously with one key.
                          </p>
                        </div>
                        <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          <span>Configure Settings</span>
                          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-1" />
                        </span>
                      </div>
                    </button>
                  </section>
                </div>
              </div>
            );
          }

          return (
            <div
              key={tab.id}
              className={`absolute inset-0 bg-white ${isCurrent ? 'block' : 'hidden'}`}
            >
              {tab.isLoading && (
                <div
                  className="absolute top-0 left-0 right-0 z-20 h-[2.5px] bg-emerald-500/15 overflow-hidden"
                  aria-label="Loading page"
                >
                  <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-emerald-500 to-transparent adamx-progress-bar" />
                </div>
              )}
              {!swReady ? (
                <div className="flex h-full w-full items-center justify-center bg-[#07090D] text-zinc-400 text-sm">
                  <div className="flex items-center gap-2.5">
                    <RotateCw className="h-4 w-4 animate-spin text-emerald-500" />
                    <span>Starting proxy engine...</span>
                  </div>
                </div>
              ) : (
                <iframe
                  key={`${tab.id}-${tab.reloadNonce}-${tab.frameUrl}`}
                  src={buildProxyFrameUrl(tab.frameUrl)}
                  title={tab.title || 'Proxied webpage'}
                  onLoad={() => onTabLoaded(tab.id)}
                  allow="fullscreen; autoplay; gamepad; pointer-lock; clipboard-read; clipboard-write; accelerometer; gyroscope; xr-spatial-tracking; midi; web-share; keyboard-map; screen-wake-lock; publickey-credentials-get; microphone; camera; display-capture; encrypted-media; speaker-selection; cross-origin-isolated"
                  sandbox="allow-scripts allow-forms allow-same-origin allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-storage-access-by-user-activation"
                  className="h-full w-full border-0 bg-white"
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
