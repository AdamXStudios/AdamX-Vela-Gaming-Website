import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUp,
  Check,
  ExternalLink,
  Gamepad2,
  Loader2,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { GameItem } from '../types';
import {
  deleteGameRequest,
  fetchGameRequests,
  submitGameRequest,
  toggleGameRequestVote,
  updateGameRequestStatus,
  type GameRequestItem,
  type GameRequestStatus,
} from '../lib/gameRequestsService';

interface GameRequestsModalProps {
  open: boolean;
  onClose: () => void;
  games: GameItem[];
  initialTitle?: string;
  userEmail?: string;
  userName?: string;
  canModerate?: boolean;
  onLaunchGame: (game: GameItem) => void;
}

const REQUEST_CATEGORIES = [
  'Action',
  'Arcade',
  'Sandbox',
  'Sports',
  'Racing',
  'Puzzle',
  'Horror',
  'Shooter',
  'Multiplayer',
  'Strategy',
  'Other',
];

const STATUS_META: Record<
  GameRequestStatus,
  { label: string; colorClass: string }
> = {
  pending: {
    label: 'Open',
    colorClass: 'text-zinc-500 dark:text-zinc-400',
  },
  planned: {
    label: 'Planned',
    colorClass: 'text-amber-600 dark:text-amber-400',
  },
  added: {
    label: 'Added',
    colorClass: 'text-emerald-600 dark:text-emerald-400',
  },
  declined: {
    label: 'Declined',
    colorClass: 'text-rose-600 dark:text-rose-400',
  },
};

function formatTimeAgo(ts: number): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function GameRequestsModal({
  open,
  onClose,
  games,
  initialTitle = '',
  userEmail,
  userName,
  canModerate = false,
  onLaunchGame,
}: GameRequestsModalProps) {
  const [requests, setRequests] = useState<GameRequestItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Submit form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Action');
  const [sourceUrl, setSourceUrl] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'info' | 'error'; text: string } | null>(null);

  // Queue filter state
  const [statusFilter, setStatusFilter] = useState<'all' | GameRequestStatus>('all');
  const [sortMode, setSortMode] = useState<'votes' | 'newest'>('votes');
  const [queueSearch, setQueueSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await fetchGameRequests(userEmail);
      setRequests(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load requests.');
    } finally {
      setLoading(false);
    }
  }, [userEmail]);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    if (initialTitle.trim()) {
      setTitle(initialTitle.trim());
    }
    void loadList();
  }, [open, initialTitle, loadList]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Check if typed game title already exists in the playable catalog
  const existingCatalogMatches = useMemo(() => {
    const q = title.trim().toLowerCase();
    if (q.length < 3) return [];
    return games
      .filter((g) => g.name.toLowerCase().includes(q))
      .slice(0, 3);
  }, [games, title]);

  const filteredRequests = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return [...requests]
      .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter))
      .filter((r) => {
        if (!q) return true;
        return (
          r.title.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q) ||
          r.note.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortMode === 'newest') return b.createdAt - a.createdAt;
        return b.voteCount - a.voteCount || b.createdAt - a.createdAt;
      });
  }, [requests, statusFilter, queueSearch, sortMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (trimmed.length < 2) {
      setFeedback({ kind: 'error', text: 'Enter a game name (at least 2 characters).' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await submitGameRequest({
        title: trimmed,
        category,
        sourceUrl: sourceUrl.trim(),
        note: note.trim(),
        email: userEmail,
        displayName: userName,
      });

      setRequests((prev) => {
        const idx = prev.findIndex((item) => item.id === res.request.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = res.request;
          return next;
        }
        return [res.request, ...prev];
      });

      setTitle('');
      setSourceUrl('');
      setNote('');
      setFeedback({
        kind: res.duplicate ? 'info' : 'success',
        text: res.duplicate
          ? `“${res.request.title}” was already requested — your upvote was added automatically.`
          : `Request submitted for “${res.request.title}”. Community members can now upvote it!`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not submit request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVote = async (item: GameRequestItem) => {
    setBusyId(item.id);
    try {
      const updated = await toggleGameRequestVote(item.id, userEmail);
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch {
      // Ignore transient vote failure
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (item: GameRequestItem, status: GameRequestStatus) => {
    setBusyId(item.id);
    try {
      const updated = await updateGameRequestStatus(item.id, status);
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not update status.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: GameRequestItem) => {
    setBusyId(item.id);
    try {
      await deleteGameRequest(item.id);
      setRequests((prev) => prev.filter((r) => r.id !== item.id));
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not delete request.',
      });
    } finally {
      setBusyId(null);
    }
  };

  if (!open) return null;

  return (
    <div
      className="adamx-backdrop-in fixed inset-0 z-[125] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Request a Game"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="adamx-modal-in w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
              <Gamepad2 className="h-5 w-5 text-emerald-500 shrink-0" />
              <span>Request a Game</span>
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Suggest new games for the library or upvote community picks so admins prioritize them first.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close game requests"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Two-column responsive body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left: Submit form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 p-5 border-b lg:border-b-0 lg:border-r border-zinc-200 dark:border-zinc-800 overflow-y-auto space-y-4 bg-[#FAFAFA] dark:bg-[#0C0F15]"
          >
            <div>
              <label
                htmlFor="gr-title"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                Game Title
              </label>
              <input
                id="gr-title"
                type="text"
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Geometry Dash, Snow Rider 3D..."
                className="w-full h-10 px-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
              />
            </div>

            {/* Instant catalog match helper */}
            {existingCatalogMatches.length > 0 && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3 space-y-2">
                <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  Already playable in the catalog:
                </div>
                <div className="space-y-1.5">
                  {existingCatalogMatches.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate font-medium text-zinc-800 dark:text-zinc-100">
                        {g.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onLaunchGame(g);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3 w-3" />
                        <span>Play</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
              <div>
                <label
                  htmlFor="gr-category"
                  className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  Genre
                </label>
                <select
                  id="gr-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                >
                  {REQUEST_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="gr-url"
                  className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  Game Link / Source (optional)
                </label>
                <input
                  id="gr-url"
                  type="text"
                  maxLength={300}
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://poki.com/... or itch.io link"
                  className="w-full h-10 px-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="gr-note"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                Notes (optional)
              </label>
              <textarea
                id="gr-note"
                rows={3}
                maxLength={280}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Version, multiplayer support, or why it should be added..."
                className="w-full px-3 py-2 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500 resize-none"
              />
            </div>

            {feedback && (
              <div
                className={`rounded-lg px-3 py-2 text-xs leading-relaxed border ${
                  feedback.kind === 'error'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
                    : feedback.kind === 'info'
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || title.trim().length < 2}
              className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>{submitting ? 'Submitting...' : 'Submit Game Request'}</span>
            </button>
          </form>

          {/* Right: Community queue */}
          <div className="lg:col-span-7 flex flex-col min-h-0">
            {/* Toolbar */}
            <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 space-y-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[160px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={queueSearch}
                    onChange={(e) => setQueueSearch(e.target.value)}
                    placeholder="Filter requests..."
                    className="w-full h-9 pl-8 pr-3 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <select
                  aria-label="Sort game requests"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as 'votes' | 'newest')}
                  className="h-9 px-2.5 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="votes">Top Voted</option>
                  <option value="newest">Newest</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto">
                {(['all', 'pending', 'planned', 'added'] as const).map((st) => {
                  const active = statusFilter === st;
                  const label =
                    st === 'all'
                      ? `All (${requests.length})`
                      : st === 'pending'
                        ? 'Open'
                        : st === 'planned'
                          ? 'Planned'
                          : 'Added';
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-emerald-600 text-white'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800/80">
              {loading && requests.length === 0 ? (
                <div className="p-8 text-center text-sm text-zinc-500 dark:text-zinc-400 flex items-center justify-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                  <span>Loading requests...</span>
                </div>
              ) : error ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
                  <button
                    type="button"
                    onClick={() => void loadList()}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 dark:bg-zinc-800 text-white"
                  >
                    Retry
                  </button>
                </div>
              ) : filteredRequests.length === 0 ? (
                <div className="p-10 text-center space-y-1.5">
                  <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
                    No game requests yet
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Use the form on the left to request the first game for the community queue.
                  </p>
                </div>
              ) : (
                filteredRequests.map((req) => {
                  const meta = STATUS_META[req.status] ?? STATUS_META.pending;
                  const isBusy = busyId === req.id;
                  return (
                    <div
                      key={req.id}
                      className="px-4 py-3.5 flex items-start gap-3.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                    >
                      {/* Upvote column */}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleVote(req)}
                        title={req.hasVoted ? 'Remove upvote' : 'Upvote this request'}
                        className={`w-12 py-1.5 rounded-lg border flex flex-col items-center justify-center shrink-0 transition-colors ${
                          req.hasVoted
                            ? 'bg-emerald-600/12 border-emerald-500 text-emerald-600 dark:text-emerald-400'
                            : 'bg-[#FAFAFA] dark:bg-[#0A0C10] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:border-emerald-500/60'
                        }`}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                        <span className="text-xs font-semibold tabular-nums">
                          {req.voteCount}
                        </span>
                      </button>

                      {/* Main details */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {req.title}
                          </h3>
                          <span className={`text-xs font-medium shrink-0 ${meta.colorClass}`}>
                            {meta.label}
                          </span>
                        </div>

                        <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center gap-x-1.5">
                          <span>{req.category}</span>
                          <span>·</span>
                          <span>by {req.requestedByName}</span>
                          <span>·</span>
                          <span className="tabular-nums">{formatTimeAgo(req.createdAt)}</span>
                          {req.sourceUrl && /^https?:\/\//i.test(req.sourceUrl) && (
                            <>
                              <span>·</span>
                              <a
                                href={req.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 hover:underline"
                              >
                                <span>Source</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </>
                          )}
                        </div>

                        {req.note && (
                          <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed break-words">
                            {req.note}
                          </p>
                        )}

                        {canModerate && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            {(['planned', 'added', 'declined'] as const).map((nextSt) => {
                              const active = req.status === nextSt;
                              return (
                                <button
                                  key={nextSt}
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleStatusChange(req, nextSt)}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                                    active
                                      ? 'bg-emerald-600/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                                  }`}
                                >
                                  {active && <Check className="h-2.5 w-2.5" />}
                                  <span className="capitalize">{nextSt}</span>
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(req)}
                              title="Delete request"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors whitespace-nowrap ml-auto"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                              <span>Remove</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
