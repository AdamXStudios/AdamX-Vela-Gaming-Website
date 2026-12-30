import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Bookmark,
  Clock,
  Code2,
  Compass,
  CornerDownLeft,
  EyeOff,
  Gamepad2,
  Ghost,
  Globe,
  GraduationCap,
  Grid2x2,
  Keyboard,
  Layers,
  LifeBuoy,
  Megaphone,
  MessageSquare,
  Moon,
  MousePointer2,
  Plus,
  PlusCircle,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  StickyNote,
  Sun,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  CursorStyleId,
  GameItem,
  WorkspaceView,
} from '../types';
import { resolveInputToUrl } from '../lib/proxy';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  activeView: WorkspaceView;
  canAccessAdmin: boolean;
  canAccessTroll?: boolean;
  theme: 'dark' | 'light';
  cursorStyle: CursorStyleId;
  games: GameItem[];
  bookmarks: BookmarkItem[];
  searchEngine: 'vela' | 'bing' | 'wikipedia' | 'google' | 'duckduckgo' | 'brave';
  onSelectView: (view: WorkspaceView) => void;
  onLaunchGame: (game: GameItem) => void;
  onOpenUrl: (url: string, title?: string) => void;
  onNewTab: () => void;
  onToggleTheme: () => void;
  onCycleCursorStyle: () => void;
  onTriggerPanic: () => void;
  onStopSoundboard: () => void;
  onOpenGameRequests?: () => void;
  onOpenQuickNotes?: () => void;
  onOpenFocusTimer?: () => void;
  onOpenShortcuts?: () => void;
  onStartTutorial?: () => void;
}

interface PaletteItem {
  id: string;
  group: 'Workspaces' | 'Quick Actions' | 'Games' | 'Bookmarks' | 'Web';
  label: string;
  subtitle?: string;
  icon: typeof Compass;
  keywords: string;
  run: () => void;
}

const CURSOR_LABELS: Record<CursorStyleId, string> = {
  adaptive: 'Adaptive',
  precision: 'Precision Reticle',
  spotlight: 'Velvet Halo',
  system: 'System Default',
};

export function CommandPalette({
  open,
  onClose,
  activeView,
  canAccessAdmin,
  canAccessTroll = false,
  theme,
  cursorStyle,
  games,
  bookmarks,
  searchEngine,
  onSelectView,
  onLaunchGame,
  onOpenUrl,
  onNewTab,
  onToggleTheme,
  onCycleCursorStyle,
  onTriggerPanic,
  onStopSoundboard,
  onOpenGameRequests,
  onOpenQuickNotes,
  onOpenFocusTimer,
  onOpenShortcuts,
  onStartTutorial,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const baseWorkspaces: PaletteItem[] = [
      {
        id: 'ws-browser',
        group: 'Workspaces',
        label: 'Browser',
        subtitle: activeView === 'browser' ? 'Current view' : 'Proxied multi-tab web browser',
        icon: Compass,
        keywords: 'browser web proxy search tabs internet',
        run: () => onSelectView('browser'),
      },
      {
        id: 'ws-proxys',
        group: 'Workspaces',
        label: 'Proxys',
        subtitle: activeView === 'proxys' ? 'Current view' : 'W3Schools copy-and-paste proxy scripts',
        icon: Code2,
        keywords: 'proxys proxies proxy scripts w3schools tryit html embed copy paste',
        run: () => onSelectView('proxys'),
      },
      {
        id: 'ws-proxy-iframes',
        group: 'Workspaces',
        label: 'Proxy Iframes',
        subtitle:
          activeView === 'proxy-iframes'
            ? 'Current view'
            : 'Embedded launchers & custom iframe frames with about:blank support',
        icon: Layers,
        keywords: 'proxy iframes embed vus multilauncher about blank launcher custom frame',
        run: () => onSelectView('proxy-iframes'),
      },
      {
        id: 'ws-games',
        group: 'Workspaces',
        label: 'Games',
        subtitle: `${games.length} unblocked titles`,
        icon: Gamepad2,
        keywords: 'games arcade play minecraft slope',
        run: () => onSelectView('games'),
      },
      {
        id: 'ws-apps',
        group: 'Workspaces',
        label: 'Apps & Bookmarks',
        subtitle: 'Web apps and saved shortcuts',
        icon: Grid2x2,
        keywords: 'apps bookmarks shortcuts directory',
        run: () => onSelectView('apps'),
      },
      {
        id: 'ws-lightspeed',
        group: 'Workspaces',
        label: 'Lightspeed Block Checker',
        subtitle:
          activeView === 'lightspeed'
            ? 'Current view'
            : 'Check if Lightspeed blocked a website',
        icon: ShieldAlert,
        keywords: 'lightspeed block checker filter test website domain blocked school',
        run: () => onSelectView('lightspeed'),
      },
      {
        id: 'ws-soundboard',
        group: 'Workspaces',
        label: 'Soundboard',
        subtitle: 'Instant audio pads & Text-to-Speech',
        icon: Volume2,
        keywords: 'soundboard audio sfx memes tts sound',
        run: () => onSelectView('soundboard'),
      },
      {
        id: 'ws-study-tools',
        group: 'Workspaces',
        label: 'Study Studio',
        subtitle: 'Calculator, unit converter, flashcards, GPA & notes',
        icon: BookOpen,
        keywords: 'study studio flashcards calculator gpa exam grade converter scratchpad school',
        run: () => onSelectView('study-tools'),
      },
      {
        id: 'ws-chat',
        group: 'Workspaces',
        label: 'Public Chat',
        subtitle: 'Live community chat room',
        icon: MessageSquare,
        keywords: 'chat messages talk community',
        run: () => onSelectView('chat'),
      },
      {
        id: 'ws-support',
        group: 'Workspaces',
        label: 'Support Desk',
        subtitle: 'Get help or submit a ticket',
        icon: LifeBuoy,
        keywords: 'support help ticket bug report',
        run: () => onSelectView('support'),
      },
      {
        id: 'ws-polls',
        group: 'Workspaces',
        label: 'Live Polls',
        subtitle: 'Vote on active community polls',
        icon: BarChart3,
        keywords: 'polls vote survey',
        run: () => onSelectView('polls'),
      },
      {
        id: 'ws-updates',
        group: 'Workspaces',
        label: 'Updates',
        subtitle: 'Latest announcements & changelog',
        icon: Megaphone,
        keywords: 'updates news changelog announcements',
        run: () => onSelectView('updates'),
      },
      {
        id: 'ws-history',
        group: 'Workspaces',
        label: 'History',
        subtitle: 'Recently visited pages',
        icon: Clock,
        keywords: 'history recent visited',
        run: () => onSelectView('history'),
      },
      {
        id: 'ws-settings',
        group: 'Workspaces',
        label: 'Settings',
        subtitle: 'Cursor, theme, tab cloak & proxy engine',
        icon: Settings,
        keywords: 'settings preferences theme cursor cloak panic',
        run: () => onSelectView('settings'),
      },
    ];

    if (canAccessAdmin) {
      baseWorkspaces.push({
        id: 'ws-admin',
        group: 'Workspaces',
        label: 'Admin Panel',
        subtitle: 'Governance, whitelist, strikes & users',
        icon: Shield,
        keywords: 'admin panel moderation whitelist strikes',
        run: () => onSelectView('admin'),
      });
    }

    if (canAccessTroll) {
      baseWorkspaces.push({
        id: 'ws-troll',
        group: 'Workspaces',
        label: 'Troll Panel',
        subtitle: 'Admin-only prank studio & live controls',
        icon: Ghost,
        keywords: 'troll prank fake ban lightspeed update hacker terminal notifications admin',
        run: () => onSelectView('troll'),
      });
    }

    const actions: PaletteItem[] = [
      {
        id: 'act-new-tab',
        group: 'Quick Actions',
        label: 'Open New Browser Tab',
        subtitle: 'Start a fresh proxied tab',
        icon: Plus,
        keywords: 'new tab browser open',
        run: onNewTab,
      },
      {
        id: 'act-theme',
        group: 'Quick Actions',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Toggle light and dark surfaces',
        icon: theme === 'dark' ? Sun : Moon,
        keywords: 'theme dark light appearance mode',
        run: onToggleTheme,
      },
      {
        id: 'act-cursor',
        group: 'Quick Actions',
        label: 'Switch Custom Cursor Style',
        subtitle: `Current: ${CURSOR_LABELS[cursorStyle]}`,
        icon: MousePointer2,
        keywords: 'cursor mouse pointer adaptive precision spotlight system',
        run: onCycleCursorStyle,
      },
      {
        id: 'act-silence',
        group: 'Quick Actions',
        label: 'Stop All Soundboard Audio',
        subtitle: 'Immediately mute active sound pads & TTS',
        icon: VolumeX,
        keywords: 'stop mute silence soundboard audio quiet',
        run: onStopSoundboard,
      },
      {
        id: 'act-panic',
        group: 'Quick Actions',
        label: 'Activate Study Disguise',
        subtitle: 'Instantly switch to calculator & notes',
        icon: EyeOff,
        keywords: 'panic disguise cloak hide math notes',
        run: onTriggerPanic,
      },
      ...(onOpenGameRequests
        ? [
            {
              id: 'act-request-game',
              group: 'Quick Actions' as const,
              label: 'Request a Game',
              subtitle: 'Suggest or upvote new games for the library',
              icon: PlusCircle,
              keywords: 'request game suggest vote add game',
              run: onOpenGameRequests,
            },
          ]
        : []),
      ...(onOpenQuickNotes
        ? [
            {
              id: 'act-quick-notes',
              group: 'Quick Actions' as const,
              label: 'Open Quick Notes',
              subtitle: 'Local scratchpad (Ctrl+Shift+N)',
              icon: StickyNote,
              keywords: 'notes scratchpad memo homework write',
              run: onOpenQuickNotes,
            },
          ]
        : []),
      ...(onOpenFocusTimer
        ? [
            {
              id: 'act-focus-timer',
              group: 'Quick Actions' as const,
              label: 'Open Focus Timer',
              subtitle: 'Pomodoro study & break countdown',
              icon: Timer,
              keywords: 'timer focus pomodoro countdown clock study break',
              run: onOpenFocusTimer,
            },
          ]
        : []),
      ...(onOpenShortcuts
        ? [
            {
              id: 'act-shortcuts',
              group: 'Quick Actions' as const,
              label: 'Keyboard Shortcuts',
              subtitle: 'View all adamx hotkeys (?)',
              icon: Keyboard,
              keywords: 'shortcuts hotkeys keys help controls',
              run: onOpenShortcuts,
            },
          ]
        : []),
      ...(onStartTutorial
        ? [
            {
              id: 'act-tutorial',
              group: 'Quick Actions' as const,
              label: 'Start Interactive Tutorial',
              subtitle: 'Take a guided tour of adamx features',
              icon: GraduationCap,
              keywords: 'tutorial tour walkthrough guide onboarding help learn',
              run: onStartTutorial,
            },
          ]
        : []),
    ];

    const q = query.trim().toLowerCase();
    const result: PaletteItem[] = [];

    if (!q) {
      result.push(...baseWorkspaces.slice(0, 6), ...actions);
      return result;
    }

    const tokens = q.split(/\s+/).filter(Boolean);
    const matches = (haystack: string) => tokens.every((t) => haystack.includes(t));

    for (const item of baseWorkspaces) {
      if (matches(`${item.label.toLowerCase()} ${item.keywords}`)) result.push(item);
    }
    for (const item of actions) {
      if (matches(`${item.label.toLowerCase()} ${item.keywords}`)) result.push(item);
    }

    // Match top 8 games from catalog
    let matchedGames = 0;
    for (const g of games) {
      if (matchedGames >= 8) break;
      const hay = `${g.name.toLowerCase()} ${g.category.toLowerCase()} ${g.author.toLowerCase()}`;
      if (matches(hay)) {
        matchedGames += 1;
        result.push({
          id: `game-${g.id}`,
          group: 'Games',
          label: g.name,
          subtitle: `${g.category}${g.author ? ` · ${g.author}` : ''}`,
          icon: Gamepad2,
          keywords: hay,
          run: () => onLaunchGame(g),
        });
      }
    }

    // Match top 5 bookmarks
    let matchedBm = 0;
    for (const bm of bookmarks) {
      if (matchedBm >= 5) break;
      const hay = `${bm.title.toLowerCase()} ${bm.url.toLowerCase()} ${bm.category.toLowerCase()}`;
      if (matches(hay)) {
        matchedBm += 1;
        result.push({
          id: `bm-${bm.id}`,
          group: 'Bookmarks',
          label: bm.title,
          subtitle: bm.url,
          icon: Bookmark,
          keywords: hay,
          run: () => onOpenUrl(bm.url, bm.title),
        });
      }
    }

    // Always offer direct web search / URL launch at bottom when typing
    const resolvedUrl = resolveInputToUrl(query.trim(), searchEngine);
    result.push({
      id: 'web-go',
      group: 'Web',
      label: `Open “${query.trim()}” in Browser`,
      subtitle: resolvedUrl,
      icon: Globe,
      keywords: q,
      run: () => onOpenUrl(resolvedUrl, query.trim()),
    });

    return result;
  }, [
    activeView,
    bookmarks,
    canAccessAdmin,
    canAccessTroll,
    cursorStyle,
    games,
    onCycleCursorStyle,
    onLaunchGame,
    onNewTab,
    onOpenFocusTimer,
    onOpenGameRequests,
    onOpenQuickNotes,
    onOpenShortcuts,
    onStartTutorial,
    onOpenUrl,
    onSelectView,
    onStopSoundboard,
    onToggleTheme,
    onTriggerPanic,
    query,
    searchEngine,
    theme,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          items.length === 0 ? 0 : (prev - 1 + items.length) % items.length
        );
        return;
      }
      if (e.key === 'Enter' && items[selectedIndex]) {
        e.preventDefault();
        const chosen = items[selectedIndex];
        onClose();
        chosen.run();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [items, onClose, open, selectedIndex]);

  // Keep highlighted row scrolled into view
  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(`[data-idx="${selectedIndex}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!open) return null;

  return (
    <div
      className="adamx-backdrop-in fixed inset-0 z-[120] flex items-start justify-center pt-[11vh] px-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Command Palette"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="adamx-glass w-full max-w-xl rounded-2xl overflow-hidden adamx-modal-in"
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-zinc-200/80 dark:border-white/[0.08]">
          <Search className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a workspace, game, URL, or action..."
            className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-zinc-50 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 rounded-md text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden sm:inline-block font-mono text-[10px] px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200/80 dark:border-white/[0.08] text-zinc-500 dark:text-zinc-400">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div ref={listRef} className="max-h-[56vh] overflow-y-auto p-2 space-y-0.5">
          {items.map((item, idx) => {
            const Icon = item.icon;
            const active = idx === selectedIndex;
            const prevGroup = idx > 0 ? items[idx - 1].group : null;
            const showGroupHeader = item.group !== prevGroup;

            return (
              <div key={item.id}>
                {showGroupHeader && (
                  <div className="px-2.5 pt-2.5 pb-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500 select-none">
                    {item.group}
                  </div>
                )}
                <button
                  type="button"
                  data-idx={idx}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    onClose();
                    item.run();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                    active
                      ? 'bg-emerald-600/12 dark:bg-emerald-500/15 text-zinc-950 dark:text-white'
                      : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-lg shrink-0 transition-colors ${
                        active
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-zinc-100 dark:bg-white/[0.05] text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold truncate">
                        {item.label}
                      </span>
                      {item.subtitle && (
                        <span className="block text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          {item.subtitle}
                        </span>
                      )}
                    </span>
                  </span>
                  {active && (
                    <CornerDownLeft className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {/* Footer Hint */}
        <div className="flex items-center justify-between gap-3 px-4 py-2 border-t border-zinc-200/80 dark:border-white/[0.07] bg-[#F6F7F9]/90 dark:bg-[#0A0D13]/90 text-[11px] text-zinc-500 dark:text-zinc-400">
          <span className="flex items-center gap-2.5">
            <span>↑↓ Navigate</span>
            <span aria-hidden="true">·</span>
            <span>Enter Open</span>
          </span>
          <span className="font-mono">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
