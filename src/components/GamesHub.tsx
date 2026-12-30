import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Clock,
  Gamepad2,
  LayoutGrid,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Play,
  PlusCircle,
  RotateCw,
  Rows3,
  Search,
  Server,
  Shuffle,
  Star,
  X,
} from 'lucide-react';
import type { GameItem } from '../types';
import { buildProxyFrameUrl } from '../lib/proxy';
import { handleSpotlightMove } from '../lib/spotlightHover';
import { formatPlaytimeShort, type GamePlaytimeMap } from '../lib/storage';

const ARCADE_BANNER = '/src/assets/images/adamx_arcade_stage_1797730495801.jpg';
const PAGE_SIZE = 48;

const CATEGORIES = [
  'All',
  'Featured',
  'Favorites',
  'Recent',
  'Action',
  'Racing',
  'Puzzle',
  'Sports',
  'Rhythm',
  'Strategy',
  'Classic',
  'Arcade',
] as const;

interface GamesHubProps {
  games: GameItem[];
  loading: boolean;
  error: string | null;
  source: string;
  favoriteIds: string[];
  recentIds: string[];
  playtimeMap?: GamePlaytimeMap;
  activeGame: GameItem | null;
  theaterMode?: boolean;
  onToggleTheaterMode?: () => void;
  onRecordPlaytime?: (gameId: string, deltaSeconds: number) => void;
  onOpenGameRequests?: (initialTitle?: string) => void;
  onSelectGame: (game: GameItem | null) => void;
  onToggleFavorite: (gameId: string) => void;
  onRetryLoad: () => void;
}

const FALLBACK_GRADIENTS = [
  'from-emerald-950 via-zinc-900 to-zinc-950',
  'from-slate-800 via-zinc-900 to-zinc-950',
  'from-teal-950 via-slate-900 to-zinc-950',
  'from-zinc-800 via-neutral-900 to-zinc-950',
  'from-stone-800 via-zinc-900 to-zinc-950',
];

function formatSessionTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const GameCover = memo(function GameCover({ game }: { game: GameItem }) {
  const [failed, setFailed] = useState(false);

  const initials = game.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || '')
    .join('')
    .toUpperCase();

  const gradientClass =
    FALLBACK_GRADIENTS[
      Math.abs(
        game.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
      ) % FALLBACK_GRADIENTS.length
    ];

  if (!game.coverUrl || failed) {
    return (
      <div
        className={`relative h-full w-full flex flex-col items-center justify-center bg-gradient-to-br ${gradientClass} text-zinc-200 select-none`}
      >
        <span className="font-display text-2xl font-bold tracking-tight text-white/90">
          {initials || 'GN'}
        </span>
        <span className="mt-1 text-[11px] text-zinc-400">{game.category}</span>
      </div>
    );
  }

  return (
    <img
      src={game.coverUrl}
      alt={game.name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.05]"
    />
  );
});

interface GameCardProps {
  game: GameItem;
  isFav: boolean;
  playedSec: number;
  compact: boolean;
  onSelect: (game: GameItem) => void;
  onToggleFavorite: (gameId: string) => void;
}

const GameCard = memo(function GameCard({
  game,
  isFav,
  playedSec,
  compact,
  onSelect,
  onToggleFavorite,
}: GameCardProps) {
  return (
    <div
      onMouseMove={handleSpotlightMove}
      className="adamx-cv-card adamx-panel adamx-spotlight-card group relative flex flex-col overflow-hidden rounded-xl"
    >
      <button
        type="button"
        onClick={() => onSelect(game)}
        className="flex flex-col text-left flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
      >
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0A0D13]">
          <GameCover game={game} />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/15 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex items-center justify-center">
            <span className="scale-90 opacity-0 group-hover:scale-100 group-hover:opacity-100 transition-all duration-150 ease-out flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg shadow-emerald-950/60">
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </span>
          </div>
        </div>

        <div className={compact ? 'p-2.5 pr-9' : 'p-3.5 pr-10'}>
          <h3
            className={`${
              compact ? 'text-[13px]' : 'text-sm'
            } font-semibold text-zinc-900 dark:text-zinc-100 truncate`}
          >
            {game.name}
          </h3>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
            {game.author} · {game.category}
            {playedSec >= 60 ? ` · ${formatPlaytimeShort(playedSec)}` : ''}
          </p>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onToggleFavorite(game.id)}
        aria-label={
          isFav ? `Remove ${game.name} from favorites` : `Add ${game.name} to favorites`
        }
        className={`adamx-btn absolute ${
          compact ? 'bottom-2 right-2' : 'bottom-3 right-2.5'
        } z-10 p-1.5 rounded-lg text-zinc-400 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-white/[0.06]`}
      >
        <Star
          className={`h-3.5 w-3.5 transition-transform duration-150 ${
            isFav ? 'fill-amber-400 text-amber-400 adamx-star-pop' : ''
          }`}
        />
      </button>
    </div>
  );
});

export function GamesHub({
  games,
  loading,
  error,
  source,
  favoriteIds,
  recentIds,
  playtimeMap = {},
  activeGame,
  theaterMode = false,
  onToggleTheaterMode,
  onRecordPlaytime,
  onOpenGameRequests,
  onSelectGame,
  onToggleFavorite,
  onRetryLoad,
}: GamesHubProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [category, setCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'default' | 'played' | 'az' | 'za'>('default');
  const [denseGrid, setDenseGrid] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [useMirror, setUseMirror] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [showFps, setShowFps] = useState(false);
  const [fpsValue, setFpsValue] = useState<number>(60);
  const [sessionSeconds, setSessionSeconds] = useState(0);

  const playerWrapRef = useRef<HTMLDivElement>(null);
  const unflushedSecRef = useRef(0);
  const recordPlaytimeRef = useRef(onRecordPlaytime);
  recordPlaytimeRef.current = onRecordPlaytime;

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [deferredQuery, category, sortBy]);

  useEffect(() => {
    setReloadNonce(0);
    setUseMirror(false);
    setSessionSeconds(0);
    unflushedSecRef.current = 0;
  }, [activeGame?.id]);

  // Lightweight 1Hz session playtime counter; flushes to localStorage every 30s & on exit
  useEffect(() => {
    if (!activeGame) return;
    const gameId = activeGame.id;
    unflushedSecRef.current = 0;

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setSessionSeconds((s) => s + 1);
      unflushedSecRef.current += 1;
      if (unflushedSecRef.current >= 30) {
        const delta = unflushedSecRef.current;
        unflushedSecRef.current = 0;
        recordPlaytimeRef.current?.(gameId, delta);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
      if (unflushedSecRef.current > 0) {
        recordPlaytimeRef.current?.(gameId, unflushedSecRef.current);
        unflushedSecRef.current = 0;
      }
    };
  }, [activeGame?.id]);

  // Opt-in FPS monitor: zero overhead when toggled off
  useEffect(() => {
    if (!activeGame || !showFps) return;
    let rafId = 0;
    let frames = 0;
    let lastSample = performance.now();

    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - lastSample;
      if (elapsed >= 500) {
        setFpsValue(Math.round((frames * 1000) / elapsed));
        frames = 0;
        lastSample = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeGame, showFps]);

  // Theater Mode hotkey (T) when playing and not typing in an input
  useEffect(() => {
    if (!activeGame || !onToggleTheaterMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        onToggleTheaterMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeGame, onToggleTheaterMode]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const continueGames = useMemo(() => {
    if (recentIds.length === 0) return [];
    const byId = new Map(games.map((g) => [g.id, g]));
    const picked: GameItem[] = [];
    for (const id of recentIds) {
      const found = byId.get(id);
      if (found) picked.push(found);
      if (picked.length >= 4) break;
    }
    return picked;
  }, [games, recentIds]);

  const filteredGames = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    let list = games;

    if (category === 'Featured') {
      list = list.filter((g) => g.featured);
    } else if (category === 'Favorites') {
      list = list.filter((g) => favoriteSet.has(g.id));
    } else if (category === 'Recent') {
      const recentOrder = new Map(recentIds.map((id, i) => [id, i]));
      list = list
        .filter((g) => recentOrder.has(g.id))
        .sort((a, b) => (recentOrder.get(a.id) ?? 0) - (recentOrder.get(b.id) ?? 0));
    } else if (category !== 'All') {
      list = list.filter((g) => g.category === category);
    }

    if (q) {
      list = list.filter(
        (g) =>
          g.name.toLowerCase().includes(q) ||
          g.author.toLowerCase().includes(q) ||
          g.category.toLowerCase().includes(q)
      );
    }

    if (sortBy === 'played') {
      return [...list].sort(
        (a, b) => (playtimeMap[b.id] ?? 0) - (playtimeMap[a.id] ?? 0)
      );
    }
    if (sortBy === 'az') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sortBy === 'za') {
      return [...list].sort((a, b) => b.name.localeCompare(a.name));
    }
    return list;
  }, [games, deferredQuery, category, sortBy, favoriteSet, recentIds, playtimeMap]);

  const handleToggleFullscreen = async () => {
    if (!playerWrapRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await playerWrapRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if fullscreen blocked
    }
  };

  const handleLaunchRandom = () => {
    const pool = filteredGames.length > 0 ? filteredGames : games;
    if (pool.length === 0) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    onSelectGame(pick);
  };

  // Active Game Stage View
  if (activeGame) {
    const gameSrc = activeGame.filePath
      ? `/api/game-html?file=${encodeURIComponent(activeGame.filePath)}&v=28${useMirror ? '&mirror=1' : ''}&r=${reloadNonce}`
      : activeGame.externalUrl
      ? buildProxyFrameUrl(activeGame.externalUrl)
      : '';
    const isFav = favoriteIds.includes(activeGame.id);

    return (
      <div
        ref={playerWrapRef}
        className="adamx-view-enter flex flex-col h-full bg-[#07090D] text-zinc-100"
      >
        {/* Machined Game Control Bar */}
        <div className="flex items-center justify-between gap-3 px-4 h-13 bg-[#0A0D13] border-b border-white/[0.08] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onSelectGame(null)}
              className="adamx-btn group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-x-0.5" />
              <span>Library</span>
            </button>
            <div className="h-4 w-px bg-white/[0.08] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate">
                {activeGame.name}
              </div>
              <div className="text-xs text-zinc-400 truncate flex items-center gap-1.5">
                <span className="truncate">
                  {activeGame.author} · {activeGame.category}
                </span>
                <span className="hidden md:inline text-zinc-600">·</span>
                <span className="hidden md:inline-flex items-center gap-1 font-mono tabular-nums text-zinc-400">
                  <Clock className="h-3 w-3 text-emerald-500" />
                  {formatSessionTimer(sessionSeconds)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {showFps && (
              <span
                className={`hidden sm:inline-flex items-center px-2 py-1 rounded-md font-mono text-[11px] font-semibold tabular-nums border ${
                  fpsValue >= 50
                    ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                    : fpsValue >= 30
                      ? 'bg-amber-500/12 border-amber-500/30 text-amber-300'
                      : 'bg-rose-500/12 border-rose-500/30 text-rose-300'
                }`}
              >
                {fpsValue} FPS
              </span>
            )}

            <button
              type="button"
              onClick={() => setShowFps((v) => !v)}
              title="Toggle live FPS counter"
              aria-label="Toggle FPS counter"
              className={`adamx-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap ${
                showFps
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#11151E] border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/[0.16]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">FPS</span>
            </button>

            {onToggleTheaterMode && (
              <button
                type="button"
                onClick={onToggleTheaterMode}
                title={theaterMode ? 'Exit Theater Mode (T)' : 'Theater Mode — Hide sidebar (T)'}
                aria-label={theaterMode ? 'Exit theater mode' : 'Enter theater mode'}
                className={`adamx-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap ${
                  theaterMode
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#11151E] border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/[0.16]'
                }`}
              >
                <MonitorPlay className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Theater</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleFavorite(activeGame.id)}
              aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
              className={`adamx-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap ${
                isFav
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#11151E] border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/[0.16]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-amber-400 text-amber-400 adamx-star-pop' : ''}`} />
              <span className="hidden sm:inline">{isFav ? 'Favorited' : 'Favorite'}</span>
            </button>

            {activeGame.filePath && activeGame.id !== '216' && (
              <button
                type="button"
                onClick={() => setUseMirror((m) => !m)}
                aria-label={useMirror ? 'Switch back to direct CDN' : 'Switch to asset mirror'}
                title={useMirror ? 'Using asset mirror (click for direct CDN)' : 'Use mirror if game assets are blocked on your network'}
                className={`adamx-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap ${
                  useMirror
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#11151E] border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/[0.16]'
                }`}
              >
                <Server className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{useMirror ? 'Mirror On' : 'Mirror'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              aria-label="Reload game"
              className="adamx-btn group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#11151E] border border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/[0.16] whitespace-nowrap"
            >
              <RotateCw className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-90" />
              <span className="hidden sm:inline">Reload</span>
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Play fullscreen'}
              className="adamx-btn adamx-cta-shine inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap"
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              </span>
            </button>
          </div>
        </div>

        {/* Game Viewport */}
        <div className="relative flex-1 min-h-0 bg-black">
          {gameSrc ? (
            <iframe
              key={`${activeGame.id}-${useMirror ? 'm' : 'd'}-${reloadNonce}`}
              src={gameSrc}
              title={activeGame.name}
              allow="fullscreen; autoplay; gamepad; pointer-lock; clipboard-read; clipboard-write; accelerometer; gyroscope"
              sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups allow-modals allow-downloads"
              className="h-full w-full border-0 bg-black"
            />
          ) : (
            <div className="h-full flex items-center justify-center text-sm text-zinc-400">
              Game source is unavailable for this entry.
            </div>
          )}
        </div>
      </div>
    );
  }

  const displayedGames = filteredGames.slice(0, visibleCount);
  const hasMore = visibleCount < filteredGames.length;
  const showContinueStrip =
    !loading && category === 'All' && !query.trim() && continueGames.length > 0;

  return (
    <div className="h-full overflow-y-auto px-5 py-7 md:px-10 md:py-8 bg-[#F6F7F9] dark:bg-[#07090D]">
      <div className="mx-auto max-w-6xl space-y-7 pb-8">
        {/* Arcade Spotlight Banner */}
        <section
          onMouseMove={handleSpotlightMove}
          className="adamx-stagger-in relative overflow-hidden rounded-2xl border border-zinc-200/90 dark:border-white/[0.09] bg-[#090C11] shadow-xl shadow-black/15 dark:shadow-black/50"
        >
          {!bannerFailed ? (
            <img
              src={ARCADE_BANNER}
              alt="Precision matte black architectural arcade stage"
              referrerPolicy="no-referrer"
              onError={() => setBannerFailed(true)}
              className="absolute inset-0 h-full w-full object-cover opacity-70"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-[#090C11] to-emerald-950/35" />
          )}
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#07090D] via-[#07090D]/84 to-[#07090D]/32"
            aria-hidden="true"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(420px circle at var(--mx, 75%) var(--my, 35%), color-mix(in srgb, var(--color-emerald-500) 14%, transparent), transparent 65%)',
            }}
          />

          <div className="relative z-10 px-6 py-8 md:px-10 md:py-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-2xl">
              <div className="text-xs font-medium text-emerald-400 mb-2.5 tabular-nums">
                gn-math/html Arcade · {games.length} playable titles
                {source === 'fallback' ? ' · Offline Fallback' : ''}
              </div>
              <h1 className="font-display text-2xl md:text-4xl font-bold tracking-tight text-white text-balance">
                Instant HTML5 Games Library
              </h1>
              <p className="mt-2.5 text-sm text-zinc-300/90 leading-relaxed max-w-xl">
                Launch single-file browser games instantaneously with zero popups, playtime tracking, theater playback, and community requests.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {onOpenGameRequests && (
                <button
                  type="button"
                  onClick={() => onOpenGameRequests('')}
                  className="adamx-btn inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.14] text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <PlusCircle className="h-4 w-4 text-emerald-400" />
                  <span>Request a Game</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleLaunchRandom}
                disabled={games.length === 0}
                className="adamx-btn adamx-cta-shine group inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white shadow-lg shadow-emerald-950/50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <Shuffle className="h-4 w-4 transition-transform duration-150 group-hover:rotate-12" />
                <span>Play Random</span>
              </button>
            </div>
          </div>
        </section>

        {/* Continue Playing Quick-Resume Strip */}
        {showContinueStrip && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Continue Playing
              </h2>
              <button
                type="button"
                onClick={() => setCategory('Recent')}
                className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                View all recent
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {continueGames.map((game) => {
                const playedSec = playtimeMap[game.id] ?? 0;
                return (
                  <button
                    key={`resume-${game.id}`}
                    type="button"
                    onClick={() => onSelectGame(game)}
                    className="adamx-panel adamx-spotlight-card group flex items-center gap-3 p-2.5 rounded-xl text-left"
                  >
                    <div className="h-12 w-16 rounded-lg overflow-hidden bg-[#0A0D13] shrink-0">
                      <GameCover game={game} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {game.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                        {game.category}
                        {playedSec >= 60 ? ` · ${formatPlaytimeShort(playedSec)}` : ''}
                      </div>
                    </div>
                    <Play className="h-3.5 w-3.5 text-emerald-500 opacity-70 group-hover:opacity-100 shrink-0 mr-1" />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Search, Sort, Density & Category Controls */}
        <section className="space-y-3.5">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search games by title, author, or genre..."
                aria-label="Search games"
                className="w-full h-10 pl-10 pr-9 rounded-xl text-sm bg-white dark:bg-[#0E1118] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear game search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'default' | 'played' | 'az' | 'za')
                }
                aria-label="Sort games"
                className="h-10 px-3 rounded-xl text-xs font-medium bg-white dark:bg-[#0E1118] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-emerald-500"
              >
                <option value="default">Catalog Order</option>
                <option value="played">Most Played</option>
                <option value="az">Title A–Z</option>
                <option value="za">Title Z–A</option>
              </select>

              <div className="hidden sm:flex items-center p-1 rounded-xl bg-zinc-200/70 dark:bg-[#0E1118] border border-zinc-200/80 dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setDenseGrid(false)}
                  title="Standard grid"
                  aria-label="Standard grid"
                  className={`p-1.5 rounded-lg transition-colors ${
                    !denseGrid
                      ? 'bg-white dark:bg-[#19202C] text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDenseGrid(true)}
                  title="Compact high-density grid"
                  aria-label="Compact grid"
                  className={`p-1.5 rounded-lg transition-colors ${
                    denseGrid
                      ? 'bg-white dark:bg-[#19202C] text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <Rows3 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Interactive Category Filter Bar */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              const extraCount =
                cat === 'Favorites'
                  ? favoriteIds.length
                  : cat === 'Recent'
                  ? recentIds.length
                  : null;

              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`adamx-btn px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white dark:bg-[#0E1118] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:border-emerald-500/40'
                  }`}
                >
                  {cat}
                  {extraCount !== null && extraCount > 0 ? (
                    <span className="ml-1.5 font-mono tabular-nums opacity-80">
                      {extraCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>

        {/* Loading State */}
        {loading && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="adamx-panel rounded-xl overflow-hidden">
                <div className="adamx-shimmer aspect-[16/10] bg-zinc-200/80 dark:bg-white/[0.05]" />
                <div className="p-3.5 space-y-2">
                  <div className="adamx-shimmer h-4 w-3/4 rounded bg-zinc-200/80 dark:bg-white/[0.06]" />
                  <div className="adamx-shimmer h-3 w-1/2 rounded bg-zinc-200/80 dark:bg-white/[0.05]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Error State */}
        {!loading && error && games.length === 0 && (
          <div className="adamx-panel rounded-2xl p-10 text-center">
            <Gamepad2 className="h-8 w-8 mx-auto text-zinc-400 mb-3" />
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Could not reach the game catalog
            </h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{error}</p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="mt-4 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
            >
              Retry Catalog
            </button>
          </div>
        )}

        {/* Empty Filtered State */}
        {!loading && games.length > 0 && displayedGames.length === 0 && (
          <div className="adamx-panel rounded-2xl p-10 text-center">
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
              No games match your filter
            </h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              {category === 'Favorites'
                ? 'Star any game card to save it to your Favorites list.'
                : category === 'Recent'
                ? 'Games you launch will automatically appear here for quick access.'
                : 'Try adjusting your search keywords, or request this game for the library.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('All');
                }}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 transition-opacity"
              >
                Reset Filters
              </button>
              {onOpenGameRequests && (
                <button
                  type="button"
                  onClick={() => onOpenGameRequests(query.trim())}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  <span>
                    {query.trim() ? `Request “${query.trim()}”` : 'Request a Game'}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Populated Game Grid */}
        {!loading && displayedGames.length > 0 && (
          <>
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
              <span>
                Showing {displayedGames.length} of {filteredGames.length} games
              </span>
              <span className="font-mono">gn-math/html</span>
            </div>

            <div
              className={`grid ${
                denseGrid
                  ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3'
                  : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4'
              }`}
            >
              {displayedGames.map((game) => (
                <GameCard
                  key={game.id}
                  game={game}
                  isFav={favoriteSet.has(game.id)}
                  playedSec={playtimeMap[game.id] ?? 0}
                  compact={denseGrid}
                  onSelect={onSelectGame}
                  onToggleFavorite={onToggleFavorite}
                />
              ))}
            </div>

            {hasMore && (
              <div className="flex justify-center pt-2 pb-4">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="adamx-btn adamx-panel px-5 py-2.5 rounded-xl text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:border-emerald-500/50"
                >
                  Load More Games ({filteredGames.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
