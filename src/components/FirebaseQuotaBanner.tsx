import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface FirebaseQuotaBannerProps {
  visible: boolean;
}

export function FirebaseQuotaBanner({ visible }: FirebaseQuotaBannerProps) {
  const [dismissed, setDismissed] = useState(false);

  // If quota recovers and is hit again later, show the notification bar again automatically
  useEffect(() => {
    if (!visible) {
      setDismissed(false);
    }
  }, [visible]);

  if (!visible || dismissed) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm shrink-0 bg-amber-500/15 dark:bg-amber-500/16 border-b border-amber-500/35 text-amber-950 dark:text-amber-100"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
        </span>
        <p className="font-medium leading-snug break-words">
          <span className="font-semibold text-amber-900 dark:text-amber-200 mr-1.5">
            Firebase Limit Reached:
          </span>
          The Firebase limit has been reached — this is common since there are 54 people on the website. Cached features keep working and live sync will resume after the daily reset at midnight PT.
        </p>
      </div>

      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss Firebase limit notification"
        className="p-1 rounded-md shrink-0 text-amber-700/80 hover:text-amber-950 dark:text-amber-300/80 dark:hover:text-amber-100 hover:bg-amber-500/15 transition-colors"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
