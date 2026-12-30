import { useEffect } from 'react';
import { Award, ShieldCheck, Sparkles, UserCheck, X } from 'lucide-react';

interface StaffAcceptanceModalProps {
  open: boolean;
  onClose: () => void;
}

const ACCEPTED_ADMINS = [
  'Mathias Delgado Guanipa',
  'Andrew Nickleson',
  'Caleb',
  'Yasin',
] as const;

const ACCEPTED_MODERATORS = [
  { name: 'Jacob', reserved: false },
  { name: 'Farhan', reserved: true },
] as const;

export function StaffAcceptanceModal({
  open,
  onClose,
}: StaffAcceptanceModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-acceptance-title"
      className="fixed inset-0 z-[88] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="adamx-view-enter relative w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1219] shadow-2xl shadow-black/40">
        {/* Subtle top accent bar */}
        <div
          aria-hidden="true"
          className="h-1 w-full bg-gradient-to-r from-emerald-500 via-teal-400 to-indigo-500"
        />

        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-zinc-200/80 dark:border-zinc-800/80">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400">
              <Award className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="staff-acceptance-title"
                className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-white leading-tight"
              >
                New Admins &amp; Moderators Accepted
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Official adamx staff selections
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close staff announcement"
            className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Admins Column */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] dark:bg-emerald-500/[0.07] p-4">
              <div className="flex items-center gap-2 mb-3">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  Admins
                </h3>
              </div>
              <ul className="space-y-2">
                {ACCEPTED_ADMINS.map((name) => (
                  <li
                    key={name}
                    className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100"
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0"
                    />
                    <span className="leading-snug">{name}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Moderator Column */}
            <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/[0.05] dark:bg-indigo-500/[0.07] p-4">
              <div className="flex items-center gap-2 mb-3">
                <UserCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  Moderator
                </h3>
              </div>
              <ul className="space-y-2.5">
                {ACCEPTED_MODERATORS.map((mod) => (
                  <li
                    key={mod.name}
                    className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-indigo-500 shrink-0"
                      />
                      <span className="leading-snug">
                        {mod.reserved ? `Reserved to ${mod.name}` : mod.name}
                      </span>
                    </span>
                    {mod.reserved && (
                      <span className="rounded-md bg-indigo-500/15 border border-indigo-500/30 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                        Reserved
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Note from screenshot */}
          <div className="flex items-start gap-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#141822] px-4 py-3 text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
            <Sparkles className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
            <p>
              Sorry if I said any name wrong — whoever is on this list will be
              getting <span className="font-semibold text-zinc-900 dark:text-white">Admin / Mod today</span>.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-3.5 bg-zinc-50/80 dark:bg-[#0B0E14] border-t border-zinc-200/80 dark:border-zinc-800/80">
          <button
            type="button"
            onClick={onClose}
            className="adamx-btn adamx-cta-shine inline-flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm shadow-emerald-900/25"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
