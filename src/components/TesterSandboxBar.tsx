import { Crown, Eye, Gift, GraduationCap, Shield, ShieldCheck } from 'lucide-react';
import type { TesterRoleMode } from '../lib/testerSandbox';
import { SlsOwnerBadge } from './SlsOwnerBadge';

interface TesterSandboxBarProps {
  roleMode: TesterRoleMode;
  onSelectRoleMode: (mode: TesterRoleMode) => void;
  slsPreviewEnabled: boolean;
  slsBadgeEquipped: boolean;
  onToggleSlsPreview: (enabled: boolean) => void;
  onPreviewSlsGift: () => void;
  onToggleSlsBadge: () => void;
  onPreviewTutorial?: () => void;
}

const ROLE_OPTIONS: Array<{
  id: TesterRoleMode;
  label: string;
  icon: typeof Crown;
  activeClass: string;
}> = [
  {
    id: 'owner',
    label: 'Owner',
    icon: Crown,
    activeClass:
      'bg-emerald-600 text-white border-emerald-500 shadow-xs shadow-emerald-600/25',
  },
  {
    id: 'admin',
    label: 'Admin',
    icon: ShieldCheck,
    activeClass:
      'bg-indigo-600 text-white border-indigo-500 shadow-xs shadow-indigo-600/25',
  },
  {
    id: 'moderator',
    label: 'Mod',
    icon: Shield,
    activeClass:
      'bg-sky-600 text-white border-sky-500 shadow-xs shadow-sky-600/25',
  },
  {
    id: 'viewer',
    label: 'Viewer',
    icon: Eye,
    activeClass:
      'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-800 dark:border-zinc-200',
  },
];

export function TesterSandboxBar({
  roleMode,
  onSelectRoleMode,
  slsPreviewEnabled,
  slsBadgeEquipped,
  onToggleSlsPreview,
  onPreviewSlsGift,
  onToggleSlsBadge,
  onPreviewTutorial,
}: TesterSandboxBarProps) {
  return (
    <div className="px-3 sm:px-4 py-1.5 bg-zinc-100/95 dark:bg-[#0D1018] border-b border-zinc-200/90 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        <span className="font-mono text-[10px] uppercase tracking-wider font-semibold text-zinc-500 dark:text-zinc-400 mr-1">
          Preview Mode
        </span>
        <div
          role="group"
          aria-label="Preview account role"
          className="inline-flex items-center gap-1"
        >
          {ROLE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = roleMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectRoleMode(opt.id)}
                className={`adamx-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                  active
                    ? opt.activeClass
                    : 'bg-white dark:bg-[#141822] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-600'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onToggleSlsPreview(!slsPreviewEnabled)}
          className={`adamx-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
            slsPreviewEnabled
              ? 'bg-red-600/15 border-red-500/40 text-red-700 dark:text-red-300 hover:bg-red-600/25'
              : 'bg-white dark:bg-[#141822] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-red-500/35'
          }`}
        >
          <SlsOwnerBadge size="xs" />
          <span>SLS VIP: {slsPreviewEnabled ? 'On' : 'Off'}</span>
        </button>

        <button
          type="button"
          onClick={onPreviewSlsGift}
          className="adamx-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-red-600 hover:bg-red-500 text-white border border-red-500 transition-colors whitespace-nowrap"
        >
          <Gift className="h-3 w-3 shrink-0" />
          <span>Preview SLS Welcome</span>
        </button>

        {slsPreviewEnabled && (
          <button
            type="button"
            onClick={onToggleSlsBadge}
            className="adamx-btn inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-white dark:bg-[#141822] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:border-red-500/35 transition-colors whitespace-nowrap"
          >
            <span>{slsBadgeEquipped ? 'Hide Badge' : 'Show Badge'}</span>
          </button>
        )}

        {onPreviewTutorial && (
          <button
            type="button"
            onClick={onPreviewTutorial}
            className="adamx-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-[#141822] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/45 transition-colors whitespace-nowrap"
          >
            <GraduationCap className="h-3 w-3 text-emerald-500 shrink-0" />
            <span>Tutorial</span>
          </button>
        )}
      </div>
    </div>
  );
}
