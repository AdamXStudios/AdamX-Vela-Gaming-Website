import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Ban,
  Megaphone,
  Pin,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { UpdateCategory, UpdateEntry } from '../types';
import { formatRemainingDuration, formatRelativeTime } from '../lib/adamxService';

const CATEGORY_LABELS: Record<UpdateCategory | 'all', string> = {
  all: 'All Updates',
  feature: 'Feature',
  fix: 'Fix',
  security: 'Security',
  announcement: 'Announcement',
  games: 'Games',
};

const CATEGORY_ACCENT: Record<UpdateCategory, string> = {
  feature: 'text-emerald-600 dark:text-emerald-400',
  fix: 'text-sky-600 dark:text-sky-400',
  security: 'text-amber-600 dark:text-amber-400',
  announcement: 'text-violet-600 dark:text-violet-400',
  games: 'text-pink-600 dark:text-pink-400',
};

interface UpdatesFeedViewProps {
  updates: UpdateEntry[];
  canManage: boolean;
  onOpenAdminUpdates?: () => void;
}

export function UpdatesFeedView({
  updates,
  canManage,
  onOpenAdminUpdates,
}: UpdatesFeedViewProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<UpdateCategory | 'all'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return updates
      .filter((item) => item.published)
      .filter((item) =>
        categoryFilter === 'all' ? true : item.category === categoryFilter
      )
      .filter((item) => {
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.version.toLowerCase().includes(q) ||
          item.dateLabel.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      });
  }, [updates, query, categoryFilter]);

  return (
    <div className="h-full overflow-y-auto px-5 py-7 md:px-10 md:py-8 bg-[#F6F7F9] dark:bg-[#07090D]">
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-200/80 dark:border-white/[0.07] pb-6">
          <div>
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              adamx Changelog · Patch Notes
            </p>
            <h1 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 mt-1">
              Update Log
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Latest releases, fixes, game drops, and announcements from the adamx team.
            </p>
          </div>

          {canManage && onOpenAdminUpdates && (
            <button
              type="button"
              onClick={onOpenAdminUpdates}
              className="adamx-btn adamx-cta-shine inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap self-start sm:self-auto"
            >
              <Megaphone className="h-3.5 w-3.5" />
              Post or Edit Updates
            </button>
          )}
        </div>

        {/* Search & Category Filter */}
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search patch notes or versions..."
              className="w-full h-10 pl-9 pr-3 rounded-xl text-sm bg-white dark:bg-[#0E1118] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(CATEGORY_LABELS) as Array<UpdateCategory | 'all'>).map(
              (cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`adamx-btn px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                      active
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white dark:bg-[#0E1118] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:border-emerald-500/40'
                    }`}
                  >
                    {CATEGORY_LABELS[cat]}
                  </button>
                );
              }
            )}
          </div>
        </div>

        {/* Feed */}
        {filtered.length === 0 ? (
          <div className="adamx-panel rounded-2xl p-10 text-center space-y-2">
            <Sparkles className="h-6 w-6 mx-auto text-zinc-400" />
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
              No updates posted yet
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              {query || categoryFilter !== 'all'
                ? 'No patch notes match your current search or category filter.'
                : 'New adamx releases and announcements will appear here as soon as an admin posts them.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map((entry) => (
              <article
                key={entry.id}
                className="adamx-panel rounded-2xl p-5 sm:p-6 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    {entry.pinned && (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                        <Pin className="h-3 w-3" />
                        Pinned ·
                      </span>
                    )}
                    <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                      {entry.version}
                    </span>
                    <span>·</span>
                    <span className={`font-medium ${CATEGORY_ACCENT[entry.category]}`}>
                      {CATEGORY_LABELS[entry.category]}
                    </span>
                    <span>·</span>
                    <span>{entry.dateLabel}</span>
                  </div>

                  <span className="text-xs text-zinc-500 dark:text-zinc-500 tabular-nums">
                    By {entry.authorName} · {formatRelativeTime(entry.createdAt)}
                  </span>
                </div>

                <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                  {entry.title}
                </h2>

                <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed whitespace-pre-line">
                  {entry.description}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface RestrictedSectionViewProps {
  sectionName: string;
  reason?: string;
  banExpiresAt?: number;
  isGlobalDisable?: boolean;
  allowAppeals?: boolean;
  onSubmitAppeal?: (message: string) => Promise<void>;
}

export function RestrictedSectionView({
  sectionName,
  reason,
  banExpiresAt = 0,
  isGlobalDisable = false,
  allowAppeals = true,
  onSubmitAppeal,
}: RestrictedSectionViewProps) {
  const [appealText, setAppealText] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!onSubmitAppeal || !appealText.trim()) return;
    setSending(true);
    try {
      await onSubmitAppeal(`[${sectionName}] ${appealText.trim()}`);
      setAppealText('');
      setSent(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="h-full flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            {isGlobalDisable ? (
              <ShieldAlert className="h-5 w-5" />
            ) : (
              <Ban className="h-5 w-5" />
            )}
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
              {isGlobalDisable
                ? `${sectionName} is currently disabled`
                : `Restricted from ${sectionName}`}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {isGlobalDisable
                ? 'Disabled globally by an adamx administrator.'
                : `Account restriction · ${formatRemainingDuration(banExpiresAt)}`}
            </p>
          </div>
        </div>

        {reason && (
          <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed rounded-xl bg-zinc-100 dark:bg-zinc-900/70 p-3">
            {reason}
          </p>
        )}

        {!isGlobalDisable && allowAppeals && onSubmitAppeal && (
          <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800/80 space-y-2.5">
            {sent ? (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                Appeal sent to the admin team.
              </p>
            ) : (
              <form onSubmit={handleSend} className="space-y-2">
                <textarea
                  rows={2}
                  maxLength={400}
                  value={appealText}
                  onChange={(e) => setAppealText(e.target.value)}
                  placeholder={`Request access to ${sectionName.toLowerCase()}...`}
                  className="w-full rounded-lg p-2.5 text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={sending || !appealText.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors"
                >
                  <Send className="h-3 w-3" />
                  {sending ? 'Sending...' : 'Appeal Restriction'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
