import { useMemo, useState } from 'react';
import { ArrowUpRight, Clock, Search, Trash2 } from 'lucide-react';
import type { HistoryItem } from '../types';
import { extractDisplayDomain } from '../lib/proxy';

interface HistoryViewProps {
  history: HistoryItem[];
  onOpenUrl: (url: string, title?: string) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
}

function formatTimestamp(ts: number): string {
  const date = new Date(ts);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function HistoryView({
  history,
  onOpenUrl,
  onDeleteItem,
  onClearAll,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (item) =>
        item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q)
    );
  }, [history, query]);

  return (
    <div className="h-full overflow-y-auto px-5 py-7 md:px-10 md:py-8 bg-[#F6F7F9] dark:bg-[#07090D]">
      <div className="mx-auto max-w-5xl space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-200/80 dark:border-white/[0.07] pb-6">
          <div>
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 mb-1 tabular-nums">
              Local Browser Log · {history.length} entries
            </p>
            <h1 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              Browsing History
            </h1>
            <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">
              Stored locally in your browser only. Clear anytime with one click.
            </p>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="adamx-btn adamx-panel inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:border-rose-500/40 whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear All History</span>
            </button>
          )}
        </div>

        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter history by title or URL..."
            aria-label="Filter history"
            className="w-full h-10 pl-10 pr-4 rounded-xl text-sm bg-white dark:bg-[#0E1118] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="adamx-panel rounded-2xl p-12 text-center">
            <Clock className="h-7 w-7 mx-auto text-zinc-400 mb-3" />
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {history.length === 0 ? 'No pages visited yet' : 'No matching history entries'}
            </h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              {history.length === 0
                ? 'Sites you open inside the adamx proxy browser will appear here.'
                : 'Try a different search keyword.'}
            </p>
          </div>
        ) : (
          <div className="adamx-panel overflow-hidden rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200/80 dark:border-white/[0.07] text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 px-4">Page</th>
                  <th className="py-3 px-4 hidden md:table-cell">Domain</th>
                  <th className="py-3 px-4 text-right">Visited</th>
                  <th className="py-3 px-4 w-20 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/60 dark:divide-white/[0.05] text-sm">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-zinc-50 dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="py-2.5 px-4 max-w-[320px]">
                      <button
                        type="button"
                        onClick={() => onOpenUrl(item.url, item.title)}
                        className="text-left block w-full truncate font-medium text-zinc-900 dark:text-zinc-100 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                      >
                        {item.title || extractDisplayDomain(item.url)}
                      </button>
                      <div className="text-xs font-mono text-zinc-400 truncate mt-0.5 md:hidden">
                        {extractDisplayDomain(item.url)}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 hidden md:table-cell font-mono text-xs text-zinc-500 dark:text-zinc-400">
                      {extractDisplayDomain(item.url)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                      {formatTimestamp(item.visitedAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenUrl(item.url, item.title)}
                          aria-label={`Open ${item.title}`}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-emerald-500 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteItem(item.id)}
                          aria-label={`Delete ${item.title}`}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
