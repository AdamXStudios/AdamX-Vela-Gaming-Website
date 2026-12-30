import { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ExternalLink,
  Info,
  X,
} from 'lucide-react';
import type { AnnouncementData } from '../types';

interface AnnouncementBannerProps {
  announcement: AnnouncementData;
  onOpenLink?: (url: string, title?: string) => void;
}

export function AnnouncementBanner({
  announcement,
  onOpenLink,
}: AnnouncementBannerProps) {
  const [dismissedKey, setDismissedKey] = useState<string>('');

  if (!announcement.enabled || !announcement.message.trim()) {
    return null;
  }

  // Composite signature ensures any live edit (message, style, link, or re-push) re-shows immediately
  const bannerKey = `${announcement.updatedAt}|${announcement.style}|${announcement.message}|${announcement.linkText}|${announcement.linkUrl}`;
  if (dismissedKey && dismissedKey === bannerKey) {
    return null;
  }

  const styleMap = {
    info: {
      wrapper:
        'bg-emerald-600/10 dark:bg-emerald-500/12 border-b border-emerald-600/25 dark:border-emerald-500/25 text-emerald-950 dark:text-emerald-100',
      icon: Info,
      iconClass: 'text-emerald-600 dark:text-emerald-400',
      label: 'Info',
    },
    warning: {
      wrapper:
        'bg-amber-500/14 dark:bg-amber-500/15 border-b border-amber-500/30 text-amber-950 dark:text-amber-100',
      icon: AlertTriangle,
      iconClass: 'text-amber-600 dark:text-amber-400',
      label: 'Warning',
    },
    urgent: {
      wrapper:
        'bg-rose-600 text-white border-b border-rose-700',
      icon: AlertOctagon,
      iconClass: 'text-white',
      label: 'Urgent',
    },
  }[announcement.style];

  const Icon = styleMap.icon;
  const hasLink = Boolean(announcement.linkUrl.trim());

  const handleLinkClick = () => {
    const rawUrl = announcement.linkUrl.trim();
    if (!rawUrl) return;
    if (onOpenLink) {
      onOpenLink(rawUrl, announcement.linkText || 'Announcement');
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm shrink-0 ${styleMap.wrapper}`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <Icon className={`h-4 w-4 shrink-0 ${styleMap.iconClass}`} />
        <p className="font-medium leading-snug break-words">
          <span className="font-semibold mr-1.5">{styleMap.label}:</span>
          {announcement.message}
        </p>
        {hasLink && (
          <button
            type="button"
            onClick={handleLinkClick}
            className={`inline-flex items-center gap-1 font-semibold underline underline-offset-2 shrink-0 whitespace-nowrap ${
              announcement.style === 'urgent'
                ? 'text-white hover:text-rose-100'
                : 'text-emerald-700 dark:text-emerald-300 hover:opacity-80'
            }`}
          >
            <span>{announcement.linkText.trim() || 'Open link'}</span>
            <ExternalLink className="h-3 w-3" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => setDismissedKey(bannerKey)}
        aria-label="Dismiss announcement"
        className={`p-1 rounded-md shrink-0 transition-colors ${
          announcement.style === 'urgent'
            ? 'text-white/80 hover:text-white hover:bg-white/15'
            : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-black/5 dark:hover:bg-white/10'
        }`}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
