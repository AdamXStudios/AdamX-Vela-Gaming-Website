import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Plus, Search, StickyNote, Trash2, X } from 'lucide-react';
import {
  loadQuickNotes,
  saveQuickNotes,
  type QuickNoteItem,
} from '../lib/storage';

interface QuickNotesModalProps {
  open: boolean;
  onClose: () => void;
}

function createBlankNote(): QuickNoteItem {
  return {
    id: `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'Untitled Note',
    content: '',
    updatedAt: Date.now(),
  };
}

export function QuickNotesModal({ open, onClose }: QuickNotesModalProps) {
  const [notes, setNotes] = useState<QuickNoteItem[]>(() => {
    const loaded = loadQuickNotes();
    return loaded.length > 0 ? loaded : [createBlankNote()];
  });
  const [activeId, setActiveId] = useState<string>(() => notes[0]?.id ?? '');
  const [filter, setFilter] = useState('');
  const [copied, setCopied] = useState(false);

  const saveTimerRef = useRef<number | null>(null);

  // Reload if imported from backup while modal was closed
  useEffect(() => {
    if (!open) return;
    const fresh = loadQuickNotes();
    if (fresh.length > 0) {
      setNotes(fresh);
      setActiveId((prev) => (fresh.some((n) => n.id === prev) ? prev : fresh[0].id));
    }
  }, [open]);

  // Debounced persistence (400ms) so typing stays zero-jank
  useEffect(() => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveQuickNotes(notes);
    }, 400);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [notes]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        saveQuickNotes(notes);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, notes, onClose]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeId) ?? notes[0] ?? null,
    [notes, activeId]
  );

  const filteredNotes = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  }, [notes, filter]);

  const wordCount = useMemo(() => {
    if (!activeNote?.content.trim()) return 0;
    return activeNote.content.trim().split(/\s+/).length;
  }, [activeNote?.content]);

  const handleAddNote = () => {
    const next = createBlankNote();
    setNotes((prev) => [next, ...prev].slice(0, 50));
    setActiveId(next.id);
    setFilter('');
  };

  const handleDeleteNote = (id: string) => {
    setNotes((prev) => {
      const remaining = prev.filter((n) => n.id !== id);
      if (remaining.length === 0) {
        const fresh = createBlankNote();
        setActiveId(fresh.id);
        return [fresh];
      }
      if (activeId === id) {
        setActiveId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleUpdateActive = (patch: Partial<Pick<QuickNoteItem, 'title' | 'content'>>) => {
    if (!activeNote) return;
    setNotes((prev) =>
      prev.map((n) =>
        n.id === activeNote.id ? { ...n, ...patch, updatedAt: Date.now() } : n
      )
    );
  };

  const handleCopy = async () => {
    if (!activeNote) return;
    try {
      await navigator.clipboard.writeText(activeNote.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (!open) return null;

  return (
    <div
      className="adamx-backdrop-in fixed inset-0 z-[125] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm"
      onClick={() => {
        saveQuickNotes(notes);
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Notes Scratchpad"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="adamx-modal-in w-full max-w-3xl h-[76vh] flex flex-col rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <StickyNote className="h-4 w-4 text-emerald-500 shrink-0" />
            <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50 truncate">
              Quick Notes
            </h2>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 hidden sm:inline">
              · Saved locally on this device
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleAddNote}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Note</span>
            </button>
            <button
              type="button"
              onClick={() => {
                saveQuickNotes(notes);
                onClose();
              }}
              aria-label="Close Quick Notes"
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Note list sidebar */}
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0C0F15] flex flex-col min-h-0 max-h-44 md:max-h-none">
            <div className="p-2.5 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Search notes..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredNotes.map((note) => {
                const selected = note.id === activeNote?.id;
                return (
                  <div
                    key={note.id}
                    className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg transition-colors ${
                      selected
                        ? 'bg-emerald-600/12 text-zinc-900 dark:text-zinc-50'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveId(note.id)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="text-xs font-semibold truncate">
                        {note.title || 'Untitled Note'}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {note.content.trim() || 'Empty note'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteNote(note.id)}
                      aria-label={`Delete ${note.title}`}
                      className="opacity-60 hover:opacity-100 p-1 rounded text-zinc-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Editor */}
          {activeNote && (
            <div className="md:col-span-8 flex flex-col min-h-0">
              <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  maxLength={80}
                  value={activeNote.title}
                  onChange={(e) => handleUpdateActive({ title: e.target.value })}
                  placeholder="Note title..."
                  className="flex-1 bg-transparent text-sm font-semibold text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <textarea
                value={activeNote.content}
                onChange={(e) => handleUpdateActive({ content: e.target.value })}
                placeholder="Jot down homework reminders, game codes, links, or study notes..."
                className="flex-1 w-full p-4 bg-transparent text-sm leading-relaxed text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none resize-none"
              />
              <div className="px-4 py-2 border-t border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0C0F15] flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0">
                <span>
                  {wordCount} {wordCount === 1 ? 'word' : 'words'} · {activeNote.content.length} chars
                </span>
                <span className="font-mono">Ctrl+Shift+N</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
