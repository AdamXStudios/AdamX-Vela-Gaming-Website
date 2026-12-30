import { Compass, Gamepad2, Lock, Volume2 } from 'lucide-react';
import { FIREBASE_LOCK_MESSAGE } from '../lib/firebase';
import type { WorkspaceView } from '../types';

interface FirebaseLockedViewProps {
  sectionName: string;
  onSelectView: (view: WorkspaceView) => void;
}

export function FirebaseLockedView({
  sectionName,
  onSelectView,
}: FirebaseLockedViewProps) {
  return (
    <div className="h-full w-full flex items-center justify-center p-6 bg-[#FAFAFA] dark:bg-[#0A0C10]">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 p-8 text-center space-y-5">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/12 border border-amber-500/30 text-amber-600 dark:text-amber-400">
          <Lock className="h-6 w-6" />
        </div>

        <div className="space-y-2">
          <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
            {sectionName} · Temporarily Locked
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            {FIREBASE_LOCK_MESSAGE}
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Features powered by Firebase (Chat, Support, Live Polls, Updates, Accounts, and Admin Panel) are temporarily locked due to the security breach while we investigate and fix everything. Browser, Games, Apps, and Soundboard remain open and fully usable.
          </p>
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => onSelectView('browser')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Compass className="h-3.5 w-3.5" />
            <span>Open Browser</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectView('games')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#F4F5F7] dark:bg-[#161B26] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-emerald-500/50 transition-colors whitespace-nowrap shrink-0"
          >
            <Gamepad2 className="h-3.5 w-3.5" />
            <span>Play Games</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectView('soundboard')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#F4F5F7] dark:bg-[#161B26] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-emerald-500/50 transition-colors whitespace-nowrap shrink-0"
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>Soundboard</span>
          </button>
        </div>
      </div>
    </div>
  );
}
