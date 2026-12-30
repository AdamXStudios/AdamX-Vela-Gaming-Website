import { Crown } from 'lucide-react';

interface RainbowOwnerBadgeProps {
  size?: 'xs' | 'sm';
  label?: string;
  className?: string;
}

export function RainbowOwnerBadge({
  size = 'sm',
  label = 'Owner',
  className = '',
}: RainbowOwnerBadgeProps) {
  const sizeClasses =
    size === 'xs'
      ? 'px-1.5 py-[1px] text-[9px] gap-1 rounded'
      : 'px-1.5 py-0.5 text-[10px] gap-1 rounded';

  const iconClasses = size === 'xs' ? 'h-2.5 w-2.5' : 'h-3 w-3';

  return (
    <span
      title="adamx Owner"
      className={`adamx-rainbow-owner-badge inline-flex items-center font-mono font-bold uppercase tracking-wide whitespace-nowrap shrink-0 select-none ring-1 ring-white/25 ${sizeClasses} ${className}`.trim()}
    >
      <Crown className={`${iconClasses} shrink-0 drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]`} />
      <span>{label}</span>
    </span>
  );
}
