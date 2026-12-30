import type { BookmarkItem, HistoryItem, VelaSettings } from '../types';
import { DEFAULT_BOOKMARKS } from './proxy';

const KEYS = {
  SETTINGS: 'vela_settings_v2',
  BOOKMARKS: 'vela_bookmarks_v1',
  HISTORY: 'vela_history_v1',
  FAVORITE_GAMES: 'vela_fav_games_v1',
  RECENT_GAMES: 'vela_recent_games_v1',
  GAME_PLAYTIME: 'adamx_game_playtime_v1',
  QUICK_NOTES: 'adamx_quick_notes_v1',
  SETUP_COMPLETED: 'adamx_setup_completed_v2',
  TUTORIAL_COMPLETED: 'adamx_tutorial_completed_v1',
};

export interface QuickNoteItem {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
}

export type GamePlaytimeMap = Record<string, number>; // gameId -> total seconds

export const DEFAULT_SETTINGS: VelaSettings = {
  theme: 'dark',
  searchEngine: 'vela',
  proxyEngineMode: 'service-worker',
  cloakPresetId: 'vela',
  customCloakTitle: '',
  panicKey: '`',
  panicEnabled: true,
  panicDisguisePreset: 'math',
  autoPanicOnBlur: false,
  accentColor: 'emerald',
  cursorStyle: 'adaptive',
  reducedAnimations: false,
  saveBrowsingHistory: true,
  clearHistoryOnLoad: false,
  defaultStartView: 'browser',
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSettings(): VelaSettings {
  const stored = safeRead<Partial<VelaSettings>>(KEYS.SETTINGS, {});
  return { ...DEFAULT_SETTINGS, ...stored };
}

export function saveSettings(settings: VelaSettings): void {
  safeWrite(KEYS.SETTINGS, settings);
}

export function loadBookmarks(): BookmarkItem[] {
  return safeRead<BookmarkItem[]>(KEYS.BOOKMARKS, DEFAULT_BOOKMARKS);
}

export function saveBookmarks(items: BookmarkItem[]): void {
  safeWrite(KEYS.BOOKMARKS, items);
}

export function loadHistory(): HistoryItem[] {
  return safeRead<HistoryItem[]>(KEYS.HISTORY, []);
}

export function saveHistory(items: HistoryItem[]): void {
  safeWrite(KEYS.HISTORY, items.slice(0, 200));
}

export function loadFavoriteGames(): string[] {
  return safeRead<string[]>(KEYS.FAVORITE_GAMES, []);
}

export function saveFavoriteGames(ids: string[]): void {
  safeWrite(KEYS.FAVORITE_GAMES, ids);
}

export function loadRecentGames(): string[] {
  return safeRead<string[]>(KEYS.RECENT_GAMES, []);
}

export function saveRecentGames(ids: string[]): void {
  safeWrite(KEYS.RECENT_GAMES, ids.slice(0, 30));
}

export function loadGamePlaytime(): GamePlaytimeMap {
  const raw = safeRead<Record<string, unknown>>(KEYS.GAME_PLAYTIME, {});
  const out: GamePlaytimeMap = {};
  for (const [k, v] of Object.entries(raw)) {
    const sec = Number(v);
    if (typeof k === 'string' && k.length <= 120 && Number.isFinite(sec) && sec > 0) {
      out[k] = Math.min(999_999, Math.floor(sec));
    }
  }
  return out;
}

export function addGamePlaytime(gameId: string, deltaSeconds: number): GamePlaytimeMap {
  const sec = Math.floor(deltaSeconds);
  const current = loadGamePlaytime();
  if (!gameId || sec <= 0) return current;
  const next: GamePlaytimeMap = {
    ...current,
    [gameId]: Math.min(999_999, (current[gameId] ?? 0) + sec),
  };
  safeWrite(KEYS.GAME_PLAYTIME, next);
  return next;
}

export function formatPlaytimeShort(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 60) {
    return `${Math.max(1, Math.floor(totalSeconds || 0))}s`;
  }
  const mins = Math.floor(totalSeconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export function loadQuickNotes(): QuickNoteItem[] {
  const raw = safeRead<unknown[]>(KEYS.QUICK_NOTES, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((n): n is QuickNoteItem => {
      if (!n || typeof n !== 'object') return false;
      const obj = n as Record<string, unknown>;
      return typeof obj.id === 'string' && typeof obj.title === 'string' && typeof obj.content === 'string';
    })
    .slice(0, 50)
    .map((n) => ({
      id: n.id.slice(0, 48),
      title: n.title.slice(0, 80),
      content: n.content.slice(0, 20_000),
      updatedAt: Number.isFinite(Number(n.updatedAt)) ? Number(n.updatedAt) : Date.now(),
    }));
}

export function saveQuickNotes(notes: QuickNoteItem[]): void {
  safeWrite(KEYS.QUICK_NOTES, notes.slice(0, 50));
}

export interface AdamxBackupPayload {
  app: 'adamx';
  version: 1;
  exportedAt: string;
  settings: VelaSettings;
  bookmarks: BookmarkItem[];
  favoriteGames: string[];
  recentGames: string[];
  gamePlaytime: GamePlaytimeMap;
  quickNotes: QuickNoteItem[];
}

export function exportVelaBackup(): AdamxBackupPayload {
  return {
    app: 'adamx',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: loadSettings(),
    bookmarks: loadBookmarks(),
    favoriteGames: loadFavoriteGames(),
    recentGames: loadRecentGames(),
    gamePlaytime: loadGamePlaytime(),
    quickNotes: loadQuickNotes(),
  };
}

export function importVelaBackup(rawJson: string): {
  ok: boolean;
  error?: string;
  settings?: VelaSettings;
  bookmarks?: BookmarkItem[];
  favoriteGames?: string[];
  recentGames?: string[];
  gamePlaytime?: GamePlaytimeMap;
  quickNotes?: QuickNoteItem[];
} {
  try {
    if (!rawJson || rawJson.length > 500_000) {
      return { ok: false, error: 'Backup file is empty or too large (max 500 KB).' };
    }
    const parsed = JSON.parse(rawJson) as Partial<AdamxBackupPayload>;
    if (!parsed || typeof parsed !== 'object' || parsed.app !== 'adamx') {
      return { ok: false, error: 'Not a valid adamx backup file.' };
    }

    const nextSettings: VelaSettings = {
      ...DEFAULT_SETTINGS,
      ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
    };
    saveSettings(nextSettings);

    const nextBookmarks: BookmarkItem[] = Array.isArray(parsed.bookmarks)
      ? parsed.bookmarks
          .filter(
            (b): b is BookmarkItem =>
              Boolean(b && typeof b.id === 'string' && typeof b.title === 'string' && typeof b.url === 'string') &&
              /^https?:\/\//i.test(b.url)
          )
          .slice(0, 150)
      : loadBookmarks();
    saveBookmarks(nextBookmarks);

    const nextFavorites: string[] = Array.isArray(parsed.favoriteGames)
      ? parsed.favoriteGames.filter((id): id is string => typeof id === 'string').slice(0, 300)
      : loadFavoriteGames();
    saveFavoriteGames(nextFavorites);

    const nextRecent: string[] = Array.isArray(parsed.recentGames)
      ? parsed.recentGames.filter((id): id is string => typeof id === 'string').slice(0, 30)
      : loadRecentGames();
    saveRecentGames(nextRecent);

    const nextPlaytime: GamePlaytimeMap = {};
    if (parsed.gamePlaytime && typeof parsed.gamePlaytime === 'object') {
      for (const [k, v] of Object.entries(parsed.gamePlaytime)) {
        const sec = Number(v);
        if (typeof k === 'string' && k.length <= 120 && Number.isFinite(sec) && sec > 0) {
          nextPlaytime[k] = Math.min(999_999, Math.floor(sec));
        }
      }
      safeWrite(KEYS.GAME_PLAYTIME, nextPlaytime);
    }

    const nextNotes: QuickNoteItem[] = Array.isArray(parsed.quickNotes)
      ? parsed.quickNotes
          .filter(
            (n): n is QuickNoteItem =>
              Boolean(n && typeof n.id === 'string' && typeof n.title === 'string' && typeof n.content === 'string')
          )
          .slice(0, 50)
          .map((n) => ({
            id: n.id.slice(0, 48),
            title: n.title.slice(0, 80),
            content: n.content.slice(0, 20_000),
            updatedAt: Number.isFinite(Number(n.updatedAt)) ? Number(n.updatedAt) : Date.now(),
          }))
      : loadQuickNotes();
    saveQuickNotes(nextNotes);

    return {
      ok: true,
      settings: nextSettings,
      bookmarks: nextBookmarks,
      favoriteGames: nextFavorites,
      recentGames: nextRecent,
      gamePlaytime: nextPlaytime,
      quickNotes: nextNotes,
    };
  } catch {
    return { ok: false, error: 'Could not read JSON backup file.' };
  }
}

export function loadSetupCompleted(): boolean {
  return safeRead<boolean>(KEYS.SETUP_COMPLETED, false);
}

export function saveSetupCompleted(completed: boolean): void {
  safeWrite(KEYS.SETUP_COMPLETED, completed);
}

export function loadTutorialCompleted(): boolean {
  return safeRead<boolean>(KEYS.TUTORIAL_COMPLETED, false);
}

export function saveTutorialCompleted(completed: boolean): void {
  safeWrite(KEYS.TUTORIAL_COMPLETED, completed);
}

export function clearAllVelaData(): void {
  Object.values(KEYS).forEach((k) => {
    try {
      window.localStorage.removeItem(k);
    } catch {
      // Ignore
    }
  });
}
