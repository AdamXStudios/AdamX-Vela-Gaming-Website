import { useState } from 'react';
import { SLS_BADGE_IMAGE_URL } from '../lib/slsOwner';

interface SlsOwnerBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-4 w-4 rounded-[4px]',
  sm: 'h-[18px] w-[18px] rounded-[5px]',
  md: 'h-6 w-6 rounded-md',
  lg: 'h-14 w-14 rounded-xl',
};

export function SlsOwnerBadge({
  size = 'sm',
  showLabel = false,
  className = '',
}: SlsOwnerBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <span
      title="SLS Owner"
      className={`inline-flex items-center gap-1.5 align-middle shrink-0 select-none ${className}`}
    >
      <span
        className={`relative inline-flex items-center justify-center overflow-hidden bg-black ring-1 ring-red-500/55 shadow-[0_0_10px_rgba(220,38,38,0.28)] shrink-0 ${SIZE_CLASSES[size]}`}
      >
        {!imgFailed ? (
          <img
            src={SLS_BADGE_IMAGE_URL}
            alt="SLS Owner badge"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="text-[8px] font-display font-extrabold tracking-tight text-white">
            SLS
          </span>
        )}
      </span>
      {showLabel && (
        <span className="text-[11px] font-semibold tracking-tight text-red-600 dark:text-red-400 whitespace-nowrap">
          SLS Owner
        </span>
      )}
    </span>
  );
}
