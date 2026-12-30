import { useMemo, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { ArrowUpRight, Bookmark, Plus, Search, Trash2, X } from 'lucide-react';
import type { BookmarkItem } from '../types';
import { CURATED_APPS, extractDisplayDomain } from '../lib/proxy';
import { handleSpotlightMove } from '../lib/spotlightHover';

interface AppsDirectoryProps {
  bookmarks: BookmarkItem[];
  onLaunchUrl: (url: string, title?: string) => void;
  onAddBookmark: (item: Omit<BookmarkItem, 'id'>) => void;
  onRemoveBookmark: (id: string) => void;
}

const APP_CATEGORIES = ['All', 'Search', 'Reference', 'Developer', 'Community', 'Study', 'News'];

export function AppsDirectory({
  bookmarks,
  onLaunchUrl,
  onAddBookmark,
  onRemoveBookmark,
}: AppsDirectoryProps) {
  const [selectedCat, setSelectedCat] = useState('All');
  const [query, setQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCategory, setNewCategory] = useState('Custom');
  const [formError, setFormError] = useState('');

  const filteredBookmarks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.url.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q)
    );
  }, [bookmarks, query]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CURATED_APPS.filter((a) =>
      selectedCat === 'All' ? true : a.category === selectedCat
    ).filter((a) => {
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        (a.description ?? '').toLowerCase().includes(q) ||
        a.url.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [selectedCat, query]);

  const handleCreateBookmark = (e: FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    let url = newUrl.trim();
    if (!title || !url) {
      setFormError('Enter both a title and a website URL.');
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setFormError('Use an http:// or https:// website address.');
        return;
      }
    } catch {
      setFormError('Enter a valid website address.');
      return;
    }
    onAddBookmark({ title, url, category: newCategory.trim() || 'Custom' });
    setNewTitle('');
    setNewUrl('');
    setFormError('');
    setShowAddForm(false);
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-7 md:px-10 md:py-8 bg-[#F6F7F9] dark:bg-[#07090D]">
      <div className="mx-auto max-w-6xl space-y-8 pb-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-200/80 dark:border-white/[0.07] pb-6">
          <div>
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 mb-1">
              adamx Directory · {CURATED_APPS.length} curated apps
            </p>
            <h1 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              Web Apps &amp; Bookmarks
            </h1>
            <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400 max-w-xl">
              Launch verified high-compatibility sites directly inside a proxied browser tab, or pin your own shortcuts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="adamx-btn adamx-cta-shine group inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus
              className={`h-4 w-4 transition-transform duration-150 ${
                showAddForm ? 'rotate-45' : 'group-hover:rotate-90'
              }`}
            />
            <span>{showAddForm ? 'Cancel' : 'Add Bookmark'}</span>
          </button>
        </div>

        {/* Inline Add Bookmark Form */}
        {showAddForm && (
          <form
            onSubmit={handleCreateBookmark}
            className="adamx-modal-in adamx-panel rounded-2xl p-5 space-y-4"
          >
            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              New Pinned Bookmark
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Site name (e.g. Stack Overflow)"
                className="h-10 px-3 rounded-xl text-sm bg-[#F6F7F9] dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
              />
              <input
                type="text"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://stackoverflow.com"
                className="h-10 px-3 rounded-xl text-sm font-mono bg-[#F6F7F9] dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="Category"
                  className="h-10 flex-1 min-w-0 px-3 rounded-xl text-sm bg-[#F6F7F9] dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                />
                <button
                  type="submit"
                  className="adamx-btn h-10 px-4 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap"
                >
                  Save
                </button>
              </div>
            </div>
            {formError && <p className="text-xs text-rose-500">{formError}</p>}
          </form>
        )}

        {/* Instant Filter Search */}
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps and bookmarks..."
            aria-label="Search apps and bookmarks"
            className="w-full h-10 pl-10 pr-9 rounded-xl text-sm bg-white dark:bg-[#0E1118] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Saved Bookmarks */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Your Saved Bookmarks
            </h2>
            <span className="text-xs font-mono text-zinc-500 tabular-nums">
              {filteredBookmarks.length} pinned
            </span>
          </div>

          {filteredBookmarks.length === 0 ? (
            <div className="adamx-panel rounded-xl p-6 text-sm text-zinc-500 dark:text-zinc-400">
              {bookmarks.length === 0
                ? 'No bookmarks saved yet. Click “Add Bookmark” above or star any site while browsing.'
                : 'No saved bookmarks match your search.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredBookmarks.map((bm, idx) => (
                <div
                  key={bm.id}
                  onMouseMove={handleSpotlightMove}
                  style={{ '--stagger-i': idx } as CSSProperties}
                  className="adamx-stagger-in adamx-panel adamx-spotlight-card group flex items-center justify-between gap-3 p-4 rounded-xl"
                >
                  <button
                    type="button"
                    onClick={() => onLaunchUrl(bm.url, bm.title)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-100 dark:bg-white/[0.05] text-zinc-700 dark:text-zinc-300 group-hover:bg-emerald-500/15 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors shrink-0">
                      <Bookmark className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {bm.title}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                        {extractDisplayDomain(bm.url)} · {bm.category}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveBookmark(bm.id)}
                    aria-label={`Remove ${bm.title}`}
                    className="adamx-btn p-1.5 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-zinc-100 dark:hover:bg-white/[0.06] shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Curated Proxy-Ready Directory */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Curated Directory
            </h2>
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
              {APP_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`adamx-btn px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                    selectedCat === cat
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white dark:bg-[#0E1118] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:border-emerald-500/40'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {filteredApps.length === 0 ? (
            <div className="adamx-panel rounded-xl p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
              No curated apps match your search.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredApps.map((app, idx) => (
                <button
                  key={app.id}
                  type="button"
                  onMouseMove={handleSpotlightMove}
                  onClick={() => onLaunchUrl(app.url, app.title)}
                  style={{ '--stagger-i': idx } as CSSProperties}
                  className="adamx-stagger-in adamx-panel adamx-spotlight-card group flex flex-col justify-between p-5 rounded-xl text-left"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                        {app.category} · {extractDisplayDomain(app.url)}
                      </span>
                      <ArrowUpRight className="h-4 w-4 text-zinc-400 group-hover:text-emerald-500 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0" />
                    </div>
                    <h3 className="mt-2 font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      {app.title}
                    </h3>
                    <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {app.description}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
