import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  AudioLines,
  Download,
  Gauge,
  Keyboard,
  Layers,
  Loader2,
  MessageSquareText,
  MoreHorizontal,
  Repeat,
  Search,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Square,
  Star,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  HOTKEY_SLOTS,
  buildClipUrl,
  loadSoundboardFavorites,
  loadSoundboardHotkeys,
  loadSoundboardPlayCounts,
  loadSoundboardPrefs,
  loadSoundboardRecent,
  saveSoundboardFavorites,
  saveSoundboardHotkeys,
  saveSoundboardPlayCounts,
  saveSoundboardRecent,
  soundboardEngine,
  type SoundCatalogResponse,
  type SoundCategory,
  type SoundPad,
  type SoundboardPrefs,
  type SoundboardStateSnapshot,
} from '../lib/soundboardEngine';
import { SoundboardTtsPanel } from './SoundboardTtsPanel';

type FilterTabId =
  | 'all'
  | 'favorites'
  | 'recent'
  | 'hotkeys'
  | SoundCategory;

type SortMode = 'default' | 'az' | 'most-played';

const FILTER_TABS: Array<{ id: FilterTabId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'recent', label: 'Recent' },
  { id: 'hotkeys', label: 'Hotkeys' },
  { id: 'memes', label: 'Memes' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'sfx', label: 'SFX' },
  { id: 'anime', label: 'Anime' },
  { id: 'voices', label: 'Voices' },
  { id: 'music', label: 'Music' },
];

const PAD_ROW_HEIGHT = 108; // 96px card + 12px gap
const OVERSCAN_ROWS = 4;

interface ContextMenuState {
  pad: SoundPad;
  x: number;
  y: number;
}

export function SoundboardView() {
  const [catalog, setCatalog] = useState<SoundPad[]>([]);
  const [customPads, setCustomPads] = useState<SoundPad[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState<string>('');
  const [activeTab, setActiveTab] = useState<FilterTabId>('all');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [showTts, setShowTts] = useState<boolean>(false);
  const [showEffectsRow, setShowEffectsRow] = useState<boolean>(false);

  const [favorites, setFavorites] = useState<string[]>(() => loadSoundboardFavorites());
  const [hotkeys, setHotkeys] = useState<Record<string, string>>(() => loadSoundboardHotkeys());
  const [playCounts, setPlayCounts] = useState<Record<string, number>>(() =>
    loadSoundboardPlayCounts()
  );
  const [recentIds, setRecentIds] = useState<string[]>(() => loadSoundboardRecent());
  const [prefs, setPrefs] = useState<SoundboardPrefs>(() => loadSoundboardPrefs());

  const [engineState, setEngineState] = useState<SoundboardStateSnapshot>(() =>
    soundboardEngine.getSnapshot()
  );
  const [meterBars, setMeterBars] = useState<number[]>(() => [0, 0, 0, 0, 0, 0, 0, 0]);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [bindingHotkeyFor, setBindingHotkeyFor] = useState<SoundPad | null>(null);

  // Virtualized scroll viewport measurements
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scrollTop, setScrollTop] = useState<number>(0);
  const [viewportWidth, setViewportWidth] = useState<number>(1024);
  const [viewportHeight, setViewportHeight] = useState<number>(640);

  // Subscribe to Web Audio engine state
  useEffect(() => {
    return soundboardEngine.subscribe(setEngineState);
  }, []);

  // Real-time audio level meter — strictly runs only while audio is actively playing (0% CPU idle)
  useEffect(() => {
    if (engineState.activeVoiceCount === 0) {
      setMeterBars([0, 0, 0, 0, 0, 0, 0, 0]);
      return;
    }

    let rafId = 0;
    const tick = () => {
      setMeterBars(soundboardEngine.readVisualizerBars(8));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [engineState.activeVoiceCount]);

  // Fetch sound catalog from same-origin server cache
  const fetchCatalog = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setLoadError(null);
    try {
      const url = forceRefresh
        ? '/api/audio-kit/catalog?refresh=1'
        : '/api/audio-kit/catalog';
      const resp = await fetch(url, { cache: 'default' });
      if (!resp.ok) {
        throw new Error(`Catalog returned HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as SoundCatalogResponse;
      const mapped: SoundPad[] = (data.sounds || []).map((s) => ({
        id: s.id,
        name: s.name,
        mp3: s.mp3,
        color: s.color || '#10b981',
        category: s.category || 'other',
        searchKey: `${s.name.toLowerCase()} ${s.mp3
          .replace(/^\/media\/sounds\//i, '')
          .replace(/\.mp3$/i, '')
          .replace(/[-_]+/g, ' ')
          .toLowerCase()}`,
      }));
      setCatalog(mapped);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load sound catalog');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchCatalog(false);
  }, [fetchCatalog]);

  // Observe grid scroll container dimensions for true row virtualization
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const updateSize = () => {
      setViewportWidth(el.clientWidth || 1024);
      setViewportHeight(el.clientHeight || 640);
    };
    updateSize();

    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Combined pads & fast O(1) lookups
  const allPads = useMemo(
    () => (customPads.length > 0 ? [...customPads, ...catalog] : catalog),
    [customPads, catalog]
  );

  const padById = useMemo(() => {
    const map = new Map<string, SoundPad>();
    for (const p of allPads) map.set(p.id, p);
    return map;
  }, [allPads]);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  // Reverse lookup: soundId -> bound hotkey key
  const hotkeyBySoundId = useMemo(() => {
    const map = new Map<string, string>();
    for (const [key, soundId] of Object.entries(hotkeys)) {
      if (!map.has(soundId)) map.set(soundId, key.toUpperCase());
    }
    return map;
  }, [hotkeys]);

  const boundHotkeyPads = useMemo(() => {
    const list: Array<{ key: string; pad: SoundPad }> = [];
    for (const slot of HOTKEY_SLOTS) {
      const soundId = hotkeys[slot];
      if (!soundId) continue;
      const pad = padById.get(soundId);
      if (pad) list.push({ key: slot, pad });
    }
    return list;
  }, [hotkeys, padById]);

  const updatePrefs = useCallback((patch: Partial<SoundboardPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      soundboardEngine.updatePrefs(next);
      return next;
    });
  }, []);

  const recordPlay = useCallback((soundId: string) => {
    setPlayCounts((prev) => {
      const next = { ...prev, [soundId]: (prev[soundId] || 0) + 1 };
      saveSoundboardPlayCounts(next);
      return next;
    });
    setRecentIds((prev) => {
      const next = [soundId, ...prev.filter((id) => id !== soundId)].slice(0, 48);
      saveSoundboardRecent(next);
      return next;
    });
  }, []);

  const handleTriggerPad = useCallback(
    (pad: SoundPad, options?: { loop?: boolean }) => {
      void soundboardEngine.play(pad, options);
      recordPlay(pad.id);
    },
    [recordPlay]
  );

  const handleToggleFavorite = useCallback((soundId: string) => {
    setFavorites((prev) => {
      const exists = prev.includes(soundId);
      const next = exists ? prev.filter((id) => id !== soundId) : [soundId, ...prev];
      saveSoundboardFavorites(next);
      return next;
    });
  }, []);

  const handleAssignHotkey = useCallback((slotKey: string, soundId: string | null) => {
    const normalized = slotKey.toLowerCase();
    setHotkeys((prev) => {
      const next = { ...prev };
      // Remove any prior slot pointing to this same sound if assigning
      if (soundId) {
        for (const [k, v] of Object.entries(next)) {
          if (v === soundId) delete next[k];
        }
        next[normalized] = soundId;
      } else {
        delete next[normalized];
      }
      saveSoundboardHotkeys(next);
      return next;
    });
  }, []);

  const handleClearHotkeyForSound = useCallback((soundId: string) => {
    setHotkeys((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(next)) {
        if (v === soundId) delete next[k];
      }
      saveSoundboardHotkeys(next);
      return next;
    });
  }, []);

  const handleDownloadPad = useCallback((pad: SoundPad) => {
    const a = document.createElement('a');
    a.href = pad.isCustom && pad.customUrl ? pad.customUrl : buildClipUrl(pad.mp3, true, pad.name);
    a.download = `${pad.name.replace(/[^a-zA-Z0-9._\-\s]/g, '').trim() || 'sound'}.mp3`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  const handleUploadCustomFiles = useCallback(async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: SoundPad[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a|webm)$/i.test(file.name)) {
        continue;
      }
      const pad = await soundboardEngine.registerCustomFile(file);
      added.push(pad);
    }
    if (added.length > 0) {
      setCustomPads((prev) => [...added, ...prev]);
      setActiveTab('all');
      setQuery('');
      scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Filtered & sorted list (runs in <2ms on 1,800 items)
  const filteredPads = useMemo(() => {
    let base: SoundPad[];
    if (activeTab === 'favorites') {
      base = favorites.map((id) => padById.get(id)).filter((p): p is SoundPad => Boolean(p));
    } else if (activeTab === 'recent') {
      base = recentIds.map((id) => padById.get(id)).filter((p): p is SoundPad => Boolean(p));
    } else if (activeTab === 'hotkeys') {
      base = boundHotkeyPads.map((b) => b.pad);
    } else if (activeTab === 'all') {
      base = allPads;
    } else {
      base = allPads.filter((p) => p.category === activeTab);
    }

    const q = query.trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean);
      base = base.filter((p) => {
        for (const t of tokens) {
          if (!p.searchKey.includes(t)) return false;
        }
        return true;
      });
    }

    if (sortMode === 'az') {
      return [...base].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sortMode === 'most-played') {
      return [...base].sort((a, b) => (playCounts[b.id] || 0) - (playCounts[a.id] || 0));
    }
    return base;
  }, [activeTab, allPads, boundHotkeyPads, favorites, padById, playCounts, query, recentIds, sortMode]);

  const handlePlayRandom = useCallback(() => {
    const pool = filteredPads.length > 0 ? filteredPads : allPads;
    if (pool.length === 0) return;
    const randomPad = pool[Math.floor(Math.random() * pool.length)];
    handleTriggerPad(randomPad);
  }, [allPads, filteredPads, handleTriggerPad]);

  // Reset scroll to top when filter/search changes
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      setScrollTop(0);
    }
  }, [activeTab, query, sortMode]);

  // Close context menu on outside click or scroll
  useEffect(() => {
    if (!contextMenu) return;
    const dismiss = () => setContextMenu(null);
    window.addEventListener('click', dismiss);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('click', dismiss);
      window.removeEventListener('resize', dismiss);
    };
  }, [contextMenu]);

  // Global keyboard shortcuts inside Soundboard (1-9, 0 hotkeys, / search, Esc stop, Shift+R random)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // If actively assigning a hotkey slot, capture 0-9 directly
      if (bindingHotkeyFor) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setBindingHotkeyFor(null);
          return;
        }
        if (/^[0-9]$/.test(e.key)) {
          e.preventDefault();
          handleAssignHotkey(e.key, bindingHotkeyFor.id);
          setBindingHotkeyFor(null);
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (!isEditable && engineState.activeVoiceCount > 0) {
          e.preventDefault();
          soundboardEngine.stopAll();
        }
        return;
      }

      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.shiftKey && (e.key === 'R' || e.key === 'r')) {
        e.preventDefault();
        handlePlayRandom();
        return;
      }

      if (/^[0-9]$/.test(e.key)) {
        const boundId = hotkeys[e.key];
        if (boundId) {
          const pad = padById.get(boundId);
          if (pad) {
            e.preventDefault();
            handleTriggerPad(pad);
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    bindingHotkeyFor,
    contextMenu,
    engineState.activeVoiceCount,
    handleAssignHotkey,
    handlePlayRandom,
    handleTriggerPad,
    hotkeys,
    padById,
  ]);

  // Compute responsive column count & virtualized visible slice
  const columnCount = useMemo(() => {
    const innerWidth = Math.max(280, viewportWidth - 48);
    if (innerWidth < 460) return 2;
    if (innerWidth < 680) return 3;
    if (innerWidth < 940) return 4;
    if (innerWidth < 1220) return 5;
    return 6;
  }, [viewportWidth]);

  const totalRows = Math.ceil(filteredPads.length / columnCount);
  const totalHeight = totalRows * PAD_ROW_HEIGHT;
  const startRow = Math.max(0, Math.floor(scrollTop / PAD_ROW_HEIGHT) - OVERSCAN_ROWS);
  const endRow = Math.min(
    totalRows,
    Math.ceil((scrollTop + viewportHeight) / PAD_ROW_HEIGHT) + OVERSCAN_ROWS
  );

  const visibleRows = useMemo(() => {
    const rows: Array<{ rowIndex: number; pads: SoundPad[] }> = [];
    for (let r = startRow; r < endRow; r++) {
      const slice = filteredPads.slice(r * columnCount, (r + 1) * columnCount);
      if (slice.length > 0) {
        rows.push({ rowIndex: r, pads: slice });
      }
    }
    return rows;
  }, [columnCount, endRow, filteredPads, startRow]);

  const openPadMenu = useCallback((e: ReactMouseEvent, pad: SoundPad) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 220;
    const menuHeight = 250;
    const x = Math.min(window.innerWidth - menuWidth - 12, Math.max(12, e.clientX));
    const y = Math.min(window.innerHeight - menuHeight - 12, Math.max(12, e.clientY));
    setContextMenu({ pad, x, y });
  }, []);

  return (
    <div className="h-full w-full flex flex-col bg-[#F8F9FB] dark:bg-[#0A0D12] text-zinc-900 dark:text-zinc-100 overflow-hidden">
      {/* Top Studio Control Header */}
      <header className="shrink-0 border-b border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#0D1017] px-4 sm:px-6 py-3.5">
        <div className="max-w-7xl mx-auto space-y-3">
          {/* Row 1: Title, Search, Primary Actions & Live Audio Meter */}
          <div className="flex flex-wrap items-center gap-2.5 justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2.5">
                  <h1 className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50 whitespace-nowrap">
                    Soundboard
                  </h1>
                  {!loading && (
                    <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                      {filteredPads.length.toLocaleString()}
                      {filteredPads.length !== allPads.length
                        ? ` / ${allPads.length.toLocaleString()}`
                        : ''}{' '}
                      sounds
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Instant Search Input */}
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search 1,800+ sounds... (Press /)"
                aria-label="Search sounds"
                className="w-full pl-9 pr-8 py-1.5 rounded-lg bg-[#F4F5F7] dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500/60 transition-colors"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Right Action Cluster */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Real-time Web Audio Output Meter */}
              <div
                aria-hidden="true"
                title={
                  engineState.activeVoiceCount > 0
                    ? `${engineState.activeVoiceCount} sound${engineState.activeVoiceCount > 1 ? 's' : ''} playing`
                    : 'Audio idle'
                }
                className="hidden sm:flex items-end gap-[2px] h-7 px-2 rounded-lg bg-[#F4F5F7] dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800"
              >
                {meterBars.map((level, i) => (
                  <span
                    key={i}
                    className={`w-[3px] rounded-xs transition-all duration-75 ${
                      level > 0.72
                        ? 'bg-amber-500'
                        : level > 0.05
                        ? 'bg-emerald-500'
                        : 'bg-zinc-300 dark:bg-zinc-700'
                    }`}
                    style={{ height: `${Math.max(3, Math.round(level * 18))}px` }}
                  />
                ))}
              </div>

              {/* Overlap Toggle */}
              <button
                type="button"
                onClick={() => updatePrefs({ allowOverlap: !prefs.allowOverlap })}
                title={
                  prefs.allowOverlap
                    ? 'Overlap ON: sounds layer together'
                    : 'Overlap OFF: new sound stops previous sound'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  prefs.allowOverlap
                    ? 'bg-emerald-600/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white dark:bg-[#141821] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Overlap</span>
              </button>

              {/* Surprise Me Random Sound */}
              <button
                type="button"
                onClick={handlePlayRandom}
                disabled={allPads.length === 0}
                title="Play a random sound (Shift+R)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/50 hover:text-zinc-900 dark:hover:text-zinc-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Random</span>
              </button>

              {/* Audio FX / Speed Drawer Toggle */}
              <button
                type="button"
                onClick={() => setShowEffectsRow((v) => !v)}
                title="Volume, Speed & Bass controls"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  showEffectsRow || prefs.playbackRate !== 1 || prefs.bassBoost
                    ? 'bg-emerald-600/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white dark:bg-[#141821] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">Mixer</span>
              </button>

              {/* Text-to-Speech Studio Toggle */}
              <button
                type="button"
                onClick={() => setShowTts((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  showTts
                    ? 'bg-emerald-600/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white dark:bg-[#141821] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">TTS</span>
              </button>

              {/* Stop All Sounds */}
              <button
                type="button"
                onClick={() => soundboardEngine.stopAll()}
                title="Stop all playing sounds (Esc)"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  engineState.activeVoiceCount > 0
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-zinc-100 dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
                {engineState.activeVoiceCount > 0 && (
                  <span className="font-mono tabular-nums">({engineState.activeVoiceCount})</span>
                )}
              </button>
            </div>
          </div>

          {/* Optional Audio Mixer Bar (Volume, Speed/Pitch, Bass Boost, Limiter, Upload Custom) */}
          {showEffectsRow && (
            <div className="pt-2.5 border-t border-zinc-200/80 dark:border-zinc-800/80 flex flex-wrap items-center gap-4 text-xs">
              {/* Master Volume */}
              <div className="flex items-center gap-2 min-w-[165px]">
                <button
                  type="button"
                  onClick={() => updatePrefs({ muted: !prefs.muted })}
                  aria-label={prefs.muted ? 'Unmute audio' : 'Mute audio'}
                  className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  {prefs.muted || prefs.volume === 0 ? (
                    <VolumeX className="h-4 w-4 text-rose-500" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1.25}
                  step={0.05}
                  value={prefs.muted ? 0 : prefs.volume}
                  onChange={(e) =>
                    updatePrefs({ volume: Number(e.target.value), muted: false })
                  }
                  aria-label="Master volume"
                  className="w-24 accent-emerald-600 h-1.5 cursor-pointer"
                />
                <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400 w-9 text-right">
                  {prefs.muted ? '0%' : `${Math.round(prefs.volume * 100)}%`}
                </span>
              </div>

              {/* Speed / Pitch */}
              <div className="flex items-center gap-2 min-w-[180px]">
                <Gauge className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <span className="text-zinc-500 dark:text-zinc-400 whitespace-nowrap">Speed</span>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={prefs.playbackRate}
                  onChange={(e) => updatePrefs({ playbackRate: Number(e.target.value) })}
                  aria-label="Playback speed"
                  className="w-24 accent-emerald-600 h-1.5 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => updatePrefs({ playbackRate: 1.0 })}
                  title="Reset speed to 1.0x"
                  className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 w-10 text-right"
                >
                  {prefs.playbackRate.toFixed(2)}x
                </button>
              </div>

              {/* Bass Boost */}
              <button
                type="button"
                onClick={() => updatePrefs({ bassBoost: !prefs.bassBoost })}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-medium transition-colors whitespace-nowrap shrink-0 ${
                  prefs.bassBoost
                    ? 'bg-emerald-600/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-transparent border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <AudioLines className="h-3.5 w-3.5" />
                <span>Bass Boost</span>
              </button>

              {/* Ear-Safe Limiter */}
              <button
                type="button"
                onClick={() => updatePrefs({ limiterEnabled: !prefs.limiterEnabled })}
                title="Prevents clipping distortion when overlapping multiple sounds"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-medium transition-colors whitespace-nowrap shrink-0 ${
                  prefs.limiterEnabled
                    ? 'bg-emerald-600/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-transparent border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Anti-Clip Limiter</span>
              </button>

              {/* Upload Local Custom Sound */}
              <div className="ml-auto">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.m4a"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadCustomFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/50 transition-colors font-medium whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import Audio</span>
                </button>
              </div>
            </div>
          )}

          {/* Row 2: Category Tabs & Sort */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar min-w-0">
              {FILTER_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                const badgeCount =
                  tab.id === 'favorites'
                    ? favorites.length
                    : tab.id === 'hotkeys'
                    ? boundHotkeyPads.length
                    : tab.id === 'recent'
                    ? recentIds.length
                    : null;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`adamx-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {badgeCount !== null && badgeCount > 0 && (
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          isActive ? 'text-emerald-100' : 'text-zinc-400 dark:text-zinc-500'
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label className="sr-only" htmlFor="soundboard-sort">
                Sort sounds
              </label>
              <select
                id="soundboard-sort"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="rounded-lg bg-[#F4F5F7] dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
              >
                <option value="default">Trending</option>
                <option value="most-played">Most Played</option>
                <option value="az">A – Z</option>
              </select>
            </div>
          </div>
        </div>
      </header>

      {/* Collapsible Text-to-Speech Studio */}
      {showTts && <SoundboardTtsPanel onClose={() => setShowTts(false)} />}

      {/* Hotkey Quick-Trigger Bar (shows whenever at least 1 hotkey is bound) */}
      {boundHotkeyPads.length > 0 && (
        <div className="shrink-0 border-b border-zinc-200 dark:border-zinc-800/80 bg-[#F4F5F7]/80 dark:bg-[#0D1017]/90 px-4 sm:px-6 py-2">
          <div className="max-w-7xl mx-auto flex items-center gap-2 overflow-x-auto no-scrollbar">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0 pr-1">
              <Keyboard className="h-3.5 w-3.5" />
              <span>Deck</span>
            </span>
            {boundHotkeyPads.map(({ key, pad }) => {
              const isPlaying = engineState.activeSoundIds.has(pad.id);
              return (
                <button
                  key={key}
                  type="button"
                  onPointerEnter={() => soundboardEngine.prefetch(pad)}
                  onClick={() => handleTriggerPad(pad)}
                  className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-md text-xs font-medium border transition-transform duration-100 active:scale-[0.97] whitespace-nowrap shrink-0 ${
                    isPlaying
                      ? 'bg-emerald-600/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                      : 'bg-white dark:bg-[#141821] border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <kbd className="font-mono text-[10px] font-semibold px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                    {key}
                  </kbd>
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: pad.color }}
                  />
                  <span className="max-w-[120px] truncate">{pad.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Hotkey Binding Prompt Banner */}
      {bindingHotkeyFor && (
        <div className="shrink-0 bg-emerald-600 text-white px-4 sm:px-6 py-2">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Keyboard className="h-4 w-4 shrink-0" />
              <span className="truncate">
                Press any number key <strong className="font-mono">0–9</strong> to bind{' '}
                <strong>“{bindingHotkeyFor.name}”</strong>, or click a slot:
              </span>
              <div className="hidden md:flex items-center gap-1 ml-1">
                {HOTKEY_SLOTS.map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => {
                      handleAssignHotkey(slot, bindingHotkeyFor.id);
                      setBindingHotkeyFor(null);
                    }}
                    className="w-6 h-6 rounded bg-white/15 hover:bg-white/30 font-mono font-semibold text-center transition-colors"
                  >
                    {slot}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBindingHotkeyFor(null)}
              className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 font-medium whitespace-nowrap shrink-0"
            >
              Cancel (Esc)
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking playback error notice */}
      {engineState.lastError && (
        <div className="shrink-0 bg-rose-500/10 border-b border-rose-500/20 px-4 sm:px-6 py-1.5 text-xs text-rose-700 dark:text-rose-300">
          <div className="max-w-7xl mx-auto">{engineState.lastError}</div>
        </div>
      )}

      {/* Main Virtualized Sound Pad Grid */}
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 pt-4 pb-8"
      >
        <div className="max-w-7xl mx-auto">
          {loading ? (
            /* Skeleton Loading Grid matching exact 96px pad geometry */
            <div
              className="grid gap-3"
              style={{
                gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: columnCount * 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-24 rounded-xl bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800/80 p-3 flex flex-col justify-between"
                >
                  <div className="h-1 w-10 rounded bg-zinc-200 dark:bg-zinc-800" />
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-4/5 rounded bg-zinc-200 dark:bg-zinc-800" />
                    <div className="h-2.5 w-1/3 rounded bg-zinc-100 dark:bg-zinc-800/60" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="py-16 text-center space-y-3">
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Couldn’t load the sound library
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => void fetchCatalog(true)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                Retry Loading Sounds
              </button>
            </div>
          ) : filteredPads.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                {activeTab === 'favorites'
                  ? 'No favorite sounds yet'
                  : activeTab === 'recent'
                  ? 'No recently played sounds'
                  : activeTab === 'hotkeys'
                  ? 'No keyboard hotkeys assigned yet'
                  : 'No sounds matched your search'}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto">
                {activeTab === 'favorites'
                  ? 'Click the star icon on any sound pad to pin it here for instant access.'
                  : activeTab === 'hotkeys'
                  ? 'Right-click any sound pad (or open its menu) to bind keys 0–9 for one-tap triggers.'
                  : 'Try another keyword or clear your active filter.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setActiveTab('all');
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                Browse All Sounds
              </button>
            </div>
          ) : (
            /* True Virtualized Window Container */
            <div
              className="relative w-full"
              style={{ height: `${totalHeight}px` }}
            >
              {visibleRows.map(({ rowIndex, pads }) => (
                <div
                  key={rowIndex}
                  className="absolute left-0 right-0 grid gap-3"
                  style={{
                    top: `${rowIndex * PAD_ROW_HEIGHT}px`,
                    height: '96px',
                    gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                  }}
                >
                  {pads.map((pad) => {
                    const isPlaying = engineState.activeSoundIds.has(pad.id);
                    const isLoadingClip = engineState.loadingSoundIds.has(pad.id);
                    const isLooping = engineState.loopingSoundIds.has(pad.id);
                    const isFav = favoriteSet.has(pad.id);
                    const boundKey = hotkeyBySoundId.get(pad.id);
                    const plays = playCounts[pad.id] || 0;

                    return (
                      <div
                        key={pad.id}
                        onPointerEnter={() => soundboardEngine.prefetch(pad)}
                        onContextMenu={(e) => openPadMenu(e, pad)}
                        className={`group relative h-24 rounded-xl bg-white dark:bg-[#141821] border transition-[border-color,transform] duration-150 overflow-hidden select-none ${
                          isPlaying
                            ? 'border-emerald-500 dark:border-emerald-400 ring-1 ring-emerald-500/30'
                            : 'border-zinc-200 dark:border-zinc-800/90 hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        {/* Clean 3px top accent strip in the sound's signature color */}
                        <div
                          className="h-[3px] w-full opacity-90"
                          style={{ backgroundColor: pad.color }}
                        />

                        {/* Main Tactile Trigger Area */}
                        <button
                          type="button"
                          onFocus={() => soundboardEngine.prefetch(pad)}
                          onClick={() => handleTriggerPad(pad)}
                          className="w-full h-[calc(100%-3px)] px-3 pt-2.5 pb-2.5 flex flex-col justify-between text-left active:scale-[0.98] transition-transform duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
                        >
                          {/* Top metadata row: Hotkey / Loading / Playing state */}
                          <div className="flex items-center justify-between gap-2 w-full pr-12">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {boundKey && (
                                <kbd className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 shrink-0">
                                  {boundKey}
                                </kbd>
                              )}
                              {isLoadingClip ? (
                                <Loader2 className="h-3 w-3 animate-spin text-emerald-500 shrink-0" />
                              ) : isPlaying ? (
                                <Volume2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : null}
                              {isLooping && (
                                <Repeat className="h-3 w-3 text-amber-500 shrink-0" />
                              )}
                            </div>
                          </div>

                          {/* Sound Name & Subtle Metadata */}
                          <div className="min-w-0 w-full space-y-0.5">
                            <div className="text-[13px] font-semibold leading-snug text-zinc-900 dark:text-zinc-100 line-clamp-2">
                              {pad.name}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-500">
                              <span className="capitalize truncate">
                                {pad.isCustom ? 'Custom' : pad.category}
                              </span>
                              {plays > 0 && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono tabular-nums">{plays}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>

                        {/* Quick Corner Controls (Favorite + Context Menu) */}
                        <div className="absolute top-2 right-1.5 flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleFavorite(pad.id);
                            }}
                            aria-label={isFav ? `Unfavorite ${pad.name}` : `Favorite ${pad.name}`}
                            title={isFav ? 'Remove from favorites' : 'Add to favorites'}
                            className={`p-1 rounded-md transition-opacity ${
                              isFav
                                ? 'text-amber-500 opacity-100'
                                : 'text-zinc-400 hover:text-amber-500 opacity-0 group-hover:opacity-100 focus:opacity-100'
                            }`}
                          >
                            <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => openPadMenu(e, pad)}
                            aria-label={`More options for ${pad.name}`}
                            title="More actions (Right-click)"
                            className="p-1 rounded-md text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right-Click / More Actions Context Menu */}
      {contextMenu && (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-50 w-56 rounded-xl bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-700/90 shadow-xl py-1.5 text-xs"
        >
          <div className="px-3 py-1.5 border-b border-zinc-200 dark:border-zinc-800 font-semibold text-zinc-900 dark:text-zinc-100 truncate">
            {contextMenu.pad.name}
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              handleTriggerPad(contextMenu.pad, { loop: true });
              setContextMenu(null);
            }}
            className="w-full flex items-center justify-between px-3 py-2 text-left text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Repeat className="h-3.5 w-3.5 text-amber-500" />
              <span>
                {engineState.loopingSoundIds.has(contextMenu.pad.id)
                  ? 'Stop Looping'
                  : 'Loop Sound'}
              </span>
            </span>
          </button>

          {engineState.activeSoundIds.has(contextMenu.pad.id) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                soundboardEngine.stopSound(contextMenu.pad.id);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Stop This Sound</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              handleToggleFavorite(contextMenu.pad.id);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-left text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
          >
            <Star
              className={`h-3.5 w-3.5 ${
                favoriteSet.has(contextMenu.pad.id)
                  ? 'text-amber-500 fill-current'
                  : 'text-zinc-400'
              }`}
            />
            <span>
              {favoriteSet.has(contextMenu.pad.id)
                ? 'Remove from Favorites'
                : 'Add to Favorites'}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setBindingHotkeyFor(contextMenu.pad);
              setContextMenu(null);
            }}
            className="w-full flex items-center justify-between px-3 py-2 text-left text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Keyboard className="h-3.5 w-3.5 text-emerald-500" />
              <span>Bind Hotkey (0–9)</span>
            </span>
            {hotkeyBySoundId.has(contextMenu.pad.id) && (
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800">
                {hotkeyBySoundId.get(contextMenu.pad.id)}
              </kbd>
            )}
          </button>

          {hotkeyBySoundId.has(contextMenu.pad.id) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                handleClearHotkeyForSound(contextMenu.pad.id);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-left text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
              <span>Unbind Hotkey</span>
            </button>
          )}

          <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              handleDownloadPad(contextMenu.pad);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-left text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-zinc-400" />
            <span>Download MP3</span>
          </button>
        </div>
      )}
    </div>
  );
}
