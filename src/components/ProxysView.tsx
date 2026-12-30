import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Edit3,
  ExternalLink,
  Link2,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ProxyScriptCategory,
  ProxyScriptItem,
  ProxyScriptStatus,
} from '../types';
import {
  createProxyScript,
  deleteProxyScript,
  fetchProxyScripts,
  trackProxyScriptCopy,
  updateProxyScript,
} from '../lib/proxyScriptsService';

export const W3SCHOOLS_TRYIT_URL =
  'https://www.w3schools.com/html/tryit.asp?filename=tryhtml_default';

const GUIDE_DISMISSED_KEY = 'adamx_proxys_guide_dismissed_v1';

interface ProxysViewProps {
  canManage: boolean;
  authorName: string;
  onOpenInBrowser: (url: string, title?: string) => void;
  onScriptsCountChange?: (count: number) => void;
}

const CATEGORY_LABELS: Record<ProxyScriptCategory, string> = {
  'html-embed': 'HTML Embed',
  'fullscreen-loader': 'Fullscreen Loader',
  'about-blank': 'About:Blank',
  javascript: 'JavaScript',
  other: 'Other',
};

const CATEGORY_OPTIONS: Array<{ id: ProxyScriptCategory; label: string }> = [
  { id: 'html-embed', label: 'HTML Embed' },
  { id: 'fullscreen-loader', label: 'Fullscreen Loader' },
  { id: 'about-blank', label: 'About:Blank' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'other', label: 'Other' },
];

const STATUS_META: Record<
  ProxyScriptStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  working: {
    label: 'Working',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-600 dark:text-emerald-400',
  },
  testing: {
    label: 'Testing',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-600 dark:text-amber-400',
  },
  patched: {
    label: 'Patched',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-600 dark:text-rose-400',
  },
};

function copyTextReliably(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackTextareaCopy(text));
  }
  return Promise.resolve(fallbackTextareaCopy(text));
}

function fallbackTextareaCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

function formatCodeSize(code: string): { lines: number; sizeLabel: string } {
  const lines = code ? code.split('\n').length : 0;
  const bytes = new Blob([code]).size;
  const sizeLabel =
    bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
  return { lines, sizeLabel };
}

function buildW3SchoolsIframeTemplate(rawUrl: string): string {
  let clean = rawUrl.trim();
  if (!/^https?:\/\//i.test(clean)) {
    clean = `https://${clean}`;
  }
  const safeAttr = clean.replace(/"/g, '&quot;');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Classroom Notes</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #0b0d12;
    }
    iframe {
      border: 0;
      width: 100%;
      height: 100%;
      display: block;
    }
  </style>
</head>
<body>
  <iframe
    src="${safeAttr}"
    allow="fullscreen; autoplay; clipboard-read; clipboard-write"
    allowfullscreen
  ></iframe>
</body>
</html>`;
}

export function ProxysView({
  canManage,
  authorName,
  onOpenInBrowser,
  onScriptsCountChange,
}: ProxysViewProps) {
  const [scripts, setScripts] = useState<ProxyScriptItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProxyScriptStatus>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedW3Link, setCopiedW3Link] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(GUIDE_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  });

  // Composer / Editor state (Admin/Owner only)
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formCategory, setFormCategory] = useState<ProxyScriptCategory>('html-embed');
  const [formStatus, setFormStatus] = useState<ProxyScriptStatus>('working');
  const [formPinned, setFormPinned] = useState(false);
  const [templateUrlInput, setTemplateUrlInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadScripts = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const list = await fetchProxyScripts();
        setScripts(list);
        onScriptsCountChange?.(list.filter((s) => s.status !== 'patched').length);
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : 'Could not load proxy scripts.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onScriptsCountChange]
  );

  useEffect(() => {
    void loadScripts(false);
  }, [loadScripts]);

  const counts = useMemo(() => {
    let working = 0;
    let testing = 0;
    let patched = 0;
    for (const s of scripts) {
      if (s.status === 'working') working += 1;
      else if (s.status === 'testing') testing += 1;
      else patched += 1;
    }
    return { all: scripts.length, working, testing, patched };
  }, [scripts]);

  const filteredScripts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scripts.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      const hay = `${item.title} ${item.description} ${CATEGORY_LABELS[item.category]} ${item.authorName} ${item.code}`.toLowerCase();
      return hay.includes(q);
    });
  }, [scripts, searchQuery, statusFilter]);

  const openNewComposer = () => {
    setEditingId(null);
    setFormTitle('');
    setFormDescription('');
    setFormCode('');
    setFormCategory('html-embed');
    setFormStatus('working');
    setFormPinned(false);
    setTemplateUrlInput('');
    setFormError(null);
    setComposerOpen(true);
  };

  const openEditComposer = (item: ProxyScriptItem) => {
    setEditingId(item.id);
    setFormTitle(item.title);
    setFormDescription(item.description);
    setFormCode(item.code);
    setFormCategory(item.category);
    setFormStatus(item.status);
    setFormPinned(item.pinned);
    setTemplateUrlInput('');
    setFormError(null);
    setComposerOpen(true);
  };

  const closeComposer = () => {
    setComposerOpen(false);
    setEditingId(null);
    setFormError(null);
  };

  const handleGenerateTemplate = () => {
    const raw = templateUrlInput.trim();
    if (!raw) {
      setFormError('Enter a proxy URL first to generate a W3Schools HTML template.');
      return;
    }
    setFormError(null);
    setFormCode(buildW3SchoolsIframeTemplate(raw));
    setFormCategory('fullscreen-loader');
    if (!formTitle.trim()) {
      try {
        const host = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, '');
        setFormTitle(`${host} — W3Schools Loader`);
      } catch {
        setFormTitle('W3Schools Fullscreen Proxy');
      }
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const title = formTitle.trim();
    if (title.length < 2) {
      setFormError('Enter a script title (at least 2 characters).');
      return;
    }
    if (!formCode.trim()) {
      setFormError('Paste the HTML or JavaScript code to announce.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        const updated = await updateProxyScript(editingId, {
          title,
          description: formDescription.trim(),
          code: formCode,
          category: formCategory,
          status: formStatus,
          pinned: formPinned,
        });
        setScripts((prev) => {
          const next = prev
            .map((item) => (item.id === updated.id ? updated : item))
            .sort((a, b) =>
              a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.updatedAt - a.updatedAt
            );
          onScriptsCountChange?.(next.filter((s) => s.status !== 'patched').length);
          return next;
        });
      } else {
        const created = await createProxyScript({
          title,
          description: formDescription.trim(),
          code: formCode,
          category: formCategory,
          status: formStatus,
          pinned: formPinned,
          authorName,
        });
        setScripts((prev) => {
          const next = [created, ...prev].sort((a, b) =>
            a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.updatedAt - a.updatedAt
          );
          onScriptsCountChange?.(next.filter((s) => s.status !== 'patched').length);
          return next;
        });
      }
      closeComposer();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save script.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePin = async (item: ProxyScriptItem) => {
    setBusyId(item.id);
    try {
      const updated = await updateProxyScript(item.id, { pinned: !item.pinned });
      setScripts((prev) =>
        prev
          .map((s) => (s.id === updated.id ? updated : s))
          .sort((a, b) =>
            a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.updatedAt - a.updatedAt
          )
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not update pin state.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      await deleteProxyScript(id);
      setScripts((prev) => {
        const next = prev.filter((s) => s.id !== id);
        onScriptsCountChange?.(next.filter((s) => s.status !== 'patched').length);
        return next;
      });
      setConfirmDeleteId(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not delete script.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyScript = async (item: ProxyScriptItem) => {
    const ok = await copyTextReliably(item.code);
    if (!ok) return;
    setCopiedId(item.id);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === item.id ? null : curr));
    }, 2200);
    // Fire-and-forget copy count increment
    void trackProxyScriptCopy(item.id).then((count) => {
      if (typeof count === 'number') {
        setScripts((prev) =>
          prev.map((s) => (s.id === item.id ? { ...s, copyCount: count } : s))
        );
      }
    });
  };

  const handleCopyW3Link = async () => {
    const ok = await copyTextReliably(W3SCHOOLS_TRYIT_URL);
    if (!ok) return;
    setCopiedW3Link(true);
    window.setTimeout(() => setCopiedW3Link(false), 2000);
  };

  const toggleGuide = (next: boolean) => {
    setGuideOpen(next);
    try {
      window.localStorage.setItem(GUIDE_DISMISSED_KEY, next ? '0' : '1');
    } catch {
      // Ignore storage errors
    }
  };

  const composerCodeStats = useMemo(() => formatCodeSize(formCode), [formCode]);

  return (
    <div className="h-full overflow-y-auto bg-[#F6F7F9] dark:bg-[#07090D]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Top Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-zinc-500 dark:text-zinc-400">
              <span>W3Schools Tryit Scripts</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{counts.working} working</span>
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Proxys
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Copy any announced script below and paste it straight into the W3Schools Tryit Editor.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenInBrowser(W3SCHOOLS_TRYIT_URL, 'W3Schools Tryit Editor')}
              className="adamx-btn adamx-panel inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:border-emerald-500/50 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Open W3Schools</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyW3Link()}
              title="Copy W3Schools Tryit Editor URL"
              className="adamx-btn adamx-panel inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:border-emerald-500/50 whitespace-nowrap"
            >
              {copiedW3Link ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span className="text-emerald-600 dark:text-emerald-400">Link Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Copy W3 Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void loadScripts(true)}
              disabled={refreshing}
              title="Refresh announced scripts"
              aria-label="Refresh announced scripts"
              className="adamx-btn adamx-panel inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg text-zinc-600 dark:text-zinc-300 hover:border-emerald-500/50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            {canManage && (
              <button
                type="button"
                onClick={composerOpen && !editingId ? closeComposer : openNewComposer}
                className="adamx-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs shadow-emerald-600/20 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>Announce Script</span>
              </button>
            )}
          </div>
        </header>

        {/* Compact W3Schools Quick-Start Strip */}
        {guideOpen ? (
          <section className="adamx-panel rounded-xl px-4 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 text-xs">
              <div className="flex items-start gap-2.5">
                <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums pt-0.5">
                  01
                </span>
                <div>
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Copy a Script
                  </div>
                  <div className="text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Click <span className="font-medium text-zinc-700 dark:text-zinc-300">Copy for W3Schools</span> on any working announcement.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums pt-0.5">
                  02
                </span>
                <div>
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Open W3Schools Tryit
                  </div>
                  <div className="text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Open the HTML Tryit Editor in adamx Browser or a normal tab.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums pt-0.5">
                  03
                </span>
                <div>
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Paste &amp; Press Run
                  </div>
                  <div className="text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Press <kbd className="font-mono text-[10px]">Ctrl+A</kbd>, <kbd className="font-mono text-[10px]">Ctrl+V</kbd> in the left pane, then click <span className="font-medium text-zinc-700 dark:text-zinc-300">Run ❯</span>.
                  </div>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggleGuide(false)}
              aria-label="Hide W3Schools instructions"
              className="self-start md:self-center p-1 rounded-md text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] transition-colors shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </section>
        ) : (
          <div className="flex justify-end -mt-2">
            <button
              type="button"
              onClick={() => toggleGuide(true)}
              className="text-xs font-medium text-zinc-500 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400 transition-colors"
            >
              Show W3Schools paste steps
            </button>
          </div>
        )}

        {/* Owner / Admin Script Announcement Composer */}
        {canManage && composerOpen && (
          <section className="adamx-panel rounded-xl overflow-hidden border-emerald-500/35">
            <div className="px-5 py-3.5 border-b border-zinc-200/80 dark:border-white/[0.07] flex items-center justify-between gap-3 bg-emerald-600/[0.04]">
              <div className="flex items-center gap-2 min-w-0">
                <Code2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                  {editingId ? 'Edit Script Announcement' : 'Announce New W3Schools Script'}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeComposer}
                aria-label="Close script composer"
                className="p-1 rounded-md text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                <div className="md:col-span-6">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5">
                    Script Title
                  </label>
                  <input
                    type="text"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    maxLength={120}
                    placeholder="e.g. Ultraviolet W3Schools Fullscreen Embed"
                    className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0B0E14] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5">
                    Category
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) =>
                      setFormCategory(e.target.value as ProxyScriptCategory)
                    }
                    className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0B0E14] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5">
                    Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) =>
                      setFormStatus(e.target.value as ProxyScriptStatus)
                    }
                    className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0B0E14] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="working">Working</option>
                    <option value="testing">Testing</option>
                    <option value="patched">Patched</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5">
                  Announcement Note <span className="font-normal text-zinc-400">(optional)</span>
                </label>
                <input
                  type="text"
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  maxLength={1000}
                  placeholder="Short note about what this script opens or any special instructions..."
                  className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0B0E14] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Optional 1-Click W3Schools HTML Wrapper Generator */}
              <div className="rounded-lg border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#0A0D13] p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <input
                    type="text"
                    value={templateUrlInput}
                    onChange={(e) => setTemplateUrlInput(e.target.value)}
                    placeholder="Quick generator: paste a proxy URL to wrap it as a W3Schools HTML script..."
                    className="flex-1 min-w-0 bg-transparent text-xs text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleGenerateTemplate}
                  className="adamx-btn inline-flex items-center justify-center px-3 py-1.5 rounded-md text-xs font-semibold bg-zinc-900 dark:bg-white/[0.08] hover:bg-zinc-800 dark:hover:bg-white/[0.14] text-white whitespace-nowrap shrink-0"
                >
                  Generate HTML
                </button>
              </div>

              {/* Monospace Code Editor */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                    W3Schools Script Code (HTML / JS)
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
                    {composerCodeStats.lines} lines · {composerCodeStats.sizeLabel}
                  </span>
                </div>
                <textarea
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Tab') {
                      e.preventDefault();
                      const el = e.currentTarget;
                      const start = el.selectionStart;
                      const end = el.selectionEnd;
                      const next = `${formCode.slice(0, start)}  ${formCode.slice(end)}`;
                      setFormCode(next);
                      requestAnimationFrame(() => {
                        el.selectionStart = el.selectionEnd = start + 2;
                      });
                    }
                  }}
                  spellCheck={false}
                  rows={10}
                  placeholder={'<!DOCTYPE html>\n<html>\n<body>\n  <!-- Paste your W3Schools script here -->\n</body>\n</html>'}
                  className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-[#0B0E14] text-zinc-100 placeholder:text-zinc-500 px-3.5 py-3 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-y"
                  required
                />
              </div>

              {formError && (
                <div className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {formError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formPinned}
                    onChange={(e) => setFormPinned(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-zinc-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Pin announcement to top</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeComposer}
                    className="adamx-btn px-3.5 py-2 rounded-lg text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06] whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="adamx-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-60 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>
                      {submitting
                        ? 'Saving...'
                        : editingId
                        ? 'Save Changes'
                        : 'Publish Announcement'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </section>
        )}

        {/* Search & Status Filter Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search scripts by title, category, or code..."
              className="w-full rounded-lg border border-zinc-200/90 dark:border-white/[0.09] bg-white dark:bg-[#0D1118] pl-9 pr-8 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Filter scripts by status"
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200/90 dark:border-white/[0.09] bg-white dark:bg-[#0D1118] p-1 self-start sm:self-auto"
          >
            {(
              [
                { id: 'all', label: 'All', count: counts.all },
                { id: 'working', label: 'Working', count: counts.working },
                { id: 'testing', label: 'Testing', count: counts.testing },
                { id: 'patched', label: 'Patched', count: counts.patched },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                    active
                      ? 'bg-zinc-900 text-white dark:bg-white/[0.12] dark:text-white'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
                  }`}
                >
                  {tab.label} <span className="opacity-65 ml-0.5">{tab.count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Error State */}
        {loadError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadScripts(true)}
              className="font-semibold underline underline-offset-2 whitespace-nowrap"
            >
              Retry
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {loading ? (
          <div className="space-y-4">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="adamx-panel rounded-xl p-5 space-y-3 animate-pulse"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="h-4 w-52 rounded bg-zinc-200 dark:bg-white/[0.08]" />
                  <div className="h-7 w-28 rounded bg-zinc-200 dark:bg-white/[0.08]" />
                </div>
                <div className="h-3 w-80 rounded bg-zinc-200/80 dark:bg-white/[0.06]" />
                <div className="h-28 w-full rounded-lg bg-zinc-200/70 dark:bg-white/[0.05]" />
              </div>
            ))}
          </div>
        ) : filteredScripts.length === 0 ? (
          /* Empty / Filtered-Empty State */
          <div className="adamx-panel rounded-xl px-6 py-12 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400">
              <Code2 className="h-5 w-5" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-zinc-950 dark:text-white">
              {scripts.length === 0
                ? 'No proxy scripts announced yet'
                : 'No scripts match your filter'}
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
              {scripts.length === 0
                ? canManage
                  ? 'Announce your first W3Schools HTML or JavaScript proxy script so everyone on adamx can copy and run it in one click.'
                  : 'Check back soon — when Adam announces new W3Schools scripts, they will appear right here ready to copy.'
                : 'Try clearing your search term or switching back to All scripts.'}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              {scripts.length === 0 && canManage ? (
                <button
                  type="button"
                  onClick={openNewComposer}
                  className="adamx-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Announce First Script</span>
                </button>
              ) : scripts.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                  }}
                  className="adamx-btn px-3.5 py-2 rounded-lg text-xs font-semibold border border-zinc-200 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/50 whitespace-nowrap"
                >
                  Clear Filters
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          /* Announced Scripts Feed */
          <div className="space-y-4">
            {filteredScripts.map((item) => {
              const statusInfo = STATUS_META[item.status] || STATUS_META.working;
              const stats = formatCodeSize(item.code);
              const isLong = stats.lines > 11;
              const isExpanded = Boolean(expandedIds[item.id]);
              const isCopied = copiedId === item.id;
              const isBusy = busyId === item.id;

              return (
                <article
                  key={item.id}
                  className={`adamx-panel rounded-xl overflow-hidden ${
                    item.pinned
                      ? 'border-emerald-500/35 dark:border-emerald-500/30'
                      : ''
                  }`}
                >
                  {/* Card Header */}
                  <div className="px-5 pt-4 pb-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        {item.pinned && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            <Pin className="h-3 w-3" />
                            Pinned
                          </span>
                        )}
                        <h2 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-white break-words">
                          {item.title}
                        </h2>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${statusInfo.textClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${statusInfo.dotClass}`}
                            aria-hidden="true"
                          />
                          {statusInfo.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{CATEGORY_LABELS[item.category]}</span>
                        <span aria-hidden="true">·</span>
                        <span>By {item.authorName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatRelativeTime(item.updatedAt)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] tabular-nums">
                          {item.copyCount} {item.copyCount === 1 ? 'copy' : 'copies'}
                        </span>
                      </div>

                      {item.description && (
                        <p className="pt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300 whitespace-pre-line break-words">
                          {item.description}
                        </p>
                      )}
                    </div>

                    {/* Owner/Admin Management Controls */}
                    {canManage && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTogglePin(item)}
                          title={item.pinned ? 'Unpin script' : 'Pin to top'}
                          aria-label={item.pinned ? 'Unpin script' : 'Pin to top'}
                          className={`p-1.5 rounded-lg transition-colors ${
                            item.pinned
                              ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/15'
                              : 'text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06]'
                          }`}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditComposer(item)}
                          title="Edit script"
                          aria-label="Edit script"
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] transition-colors"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {confirmDeleteId === item.id ? (
                          <div className="inline-flex items-center gap-1 pl-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(item.id)}
                              className="px-2 py-1 rounded-md text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white whitespace-nowrap"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-md text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(item.id)}
                            title="Delete script"
                            aria-label="Delete script"
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Code Viewer Block */}
                  <div className="border-t border-zinc-200/80 dark:border-white/[0.07] bg-[#0B0E14]">
                    <div className="px-4 py-2 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400 tabular-nums">
                        <Code2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>
                          {item.category === 'javascript'
                            ? 'w3schools-script.js'
                            : 'tryhtml_default.html'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{stats.lines} lines</span>
                        <span aria-hidden="true">·</span>
                        <span>{stats.sizeLabel}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isLong && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedIds((prev) => ({
                                ...prev,
                                [item.id]: !prev[item.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-zinc-300 hover:text-white hover:bg-white/[0.07] transition-colors whitespace-nowrap"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="h-3 w-3" />
                                <span>Collapse</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="h-3 w-3" />
                                <span>Expand ({stats.lines} lines)</span>
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleCopyScript(item)}
                          className={`adamx-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                            isCopied
                              ? 'bg-emerald-500 text-white'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5 shrink-0" />
                              <span>Copied for W3Schools!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5 shrink-0" />
                              <span>Copy for W3Schools</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <pre
                      className={`px-4 py-3.5 font-mono text-xs leading-relaxed text-zinc-200 overflow-x-auto select-all ${
                        isLong && !isExpanded ? 'max-h-56 overflow-y-hidden' : 'max-h-[520px] overflow-y-auto'
                      }`}
                    >
                      <code>{item.code}</code>
                    </pre>

                    {isLong && !isExpanded && (
                      <div className="px-4 py-2 border-t border-white/[0.06] bg-[#0D1118] flex items-center justify-between text-[11px] text-zinc-400">
                        <span>Showing preview — Copy copies the entire script.</span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedIds((prev) => ({ ...prev, [item.id]: true }))
                          }
                          className="font-semibold text-emerald-400 hover:text-emerald-300 whitespace-nowrap"
                        >
                          Show full script
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
