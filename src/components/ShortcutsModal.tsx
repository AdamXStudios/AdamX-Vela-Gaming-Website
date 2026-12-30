import { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
  panicKey: string;
}

export function ShortcutsModal({ open, onClose, panicKey }: ShortcutsModalProps) {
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

  if (!open) return null;

  const rows: Array<{ keys: string; label: string; detail: string }> = [
    { keys: 'Ctrl + K', label: 'Quick Jump Palette', detail: 'Search games, open URLs, switch views, or run actions' },
    { keys: panicKey || '`', label: 'Study Disguise', detail: 'Instantly swap screen to calculator & algebra notes' },
    { keys: 'Ctrl + Shift + N', label: 'Quick Notes', detail: 'Open or close your local scratchpad from anywhere' },
    { keys: 'T', label: 'Theater Mode (in Games)', detail: 'Hide sidebar for edge-to-edge gameplay' },
    { keys: 'Alt + 1 – 5', label: 'Switch Workspaces', detail: 'Jump directly to Browser, Games, Apps, Soundboard, or Chat' },
    { keys: '?', label: 'Keyboard Shortcuts', detail: 'Open this shortcuts reference' },
  ];

  return (
    <div
      className="adamx-backdrop-in fixed inset-0 z-[125] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="adamx-modal-in w-full max-w-lg rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-emerald-500" />
            <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
          {rows.map((row) => (
            <div
              key={row.label}
              className="px-5 py-3 flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {row.label}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {row.detail}
                </div>
              </div>
              <kbd className="font-mono text-xs px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 whitespace-nowrap shrink-0">
                {row.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
