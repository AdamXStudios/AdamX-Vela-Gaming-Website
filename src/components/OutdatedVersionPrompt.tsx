import { AlertTriangle, RefreshCw } from 'lucide-react';
import { triggerCleanAppRefresh } from '../lib/appVersion';

interface OutdatedVersionBannerProps {
  visible: boolean;
  latestVersion?: string | null;
}

export function OutdatedVersionBanner({
  visible,
  latestVersion,
}: OutdatedVersionBannerProps) {
  if (!visible) return null;

  return (
    <div
      role="alert"
      className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm shrink-0 bg-indigo-600 text-white border-b border-indigo-500/80"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0" />
        <p className="font-medium leading-snug break-words">
          <span className="font-bold mr-1.5">Outdated Version:</span>
          A newer version of adamx{latestVersion ? ` (${latestVersion})` : ''} is available. Please refresh the page so everything works properly.
        </p>
      </div>
      <button
        type="button"
        onClick={triggerCleanAppRefresh}
        className="adamx-btn inline-flex items-center gap-1.5 rounded-lg bg-white text-indigo-700 hover:bg-indigo-50 px-3 py-1 text-xs font-bold whitespace-nowrap shrink-0 shadow-sm"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        <span>Refresh Now</span>
      </button>
    </div>
  );
}

interface OutdatedVersionModalProps {
  open: boolean;
  latestVersion?: string | null;
  onLater: () => void;
}

export function OutdatedVersionModal({
  open,
  latestVersion,
  onLater,
}: OutdatedVersionModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="outdated-version-title"
      className="fixed inset-0 z-[94] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
    >
      <div className="adamx-view-enter w-full max-w-md overflow-hidden rounded-2xl border border-indigo-500/35 bg-white dark:bg-[#0F1219] shadow-2xl shadow-black/50">
        <div
          aria-hidden="true"
          className="h-1 w-full bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-500"
        />
        <div className="p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/12 border border-indigo-500/25 text-indigo-600 dark:text-indigo-400">
            <RefreshCw className="h-6 w-6" />
          </div>

          <div className="space-y-1.5">
            <h2
              id="outdated-version-title"
              className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-white"
            >
              You&apos;re on an Outdated Version
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              A new update for adamx{latestVersion ? ` (v${latestVersion})` : ''} is live. Refresh your page to load the newest features, fixes, and announcements.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={triggerCleanAppRefresh}
              className="adamx-btn adamx-cta-shine w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-950/30"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Refresh Now</span>
            </button>
            <button
              type="button"
              onClick={onLater}
              className="adamx-btn w-full sm:w-auto inline-flex items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#141822] hover:bg-zinc-100 dark:hover:bg-zinc-800 px-4 py-2.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300"
            >
              Remind Me Later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
