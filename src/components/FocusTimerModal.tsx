import { useEffect } from 'react';
import { Bell, BellOff, Pause, Play, RotateCcw, Timer, X } from 'lucide-react';

export interface FocusTimerPreset {
  id: 'focus' | 'sprint' | 'break';
  label: string;
  minutes: number;
}

export const FOCUS_TIMER_PRESETS: FocusTimerPreset[] = [
  { id: 'focus', label: '25m Focus', minutes: 25 },
  { id: 'sprint', label: '15m Sprint', minutes: 15 },
  { id: 'break', label: '5m Break', minutes: 5 },
];

export function formatCountdownMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function playSoftTimerChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5 soft chord
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.14;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.6);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1200);
  } catch {
    // Ignore audio context block
  }
}

interface FocusTimerModalProps {
  open: boolean;
  onClose: () => void;
  presetId: FocusTimerPreset['id'];
  remainingSec: number;
  totalSec: number;
  running: boolean;
  soundEnabled: boolean;
  completedCount: number;
  onSelectPreset: (preset: FocusTimerPreset) => void;
  onToggleRunning: () => void;
  onReset: () => void;
  onToggleSound: () => void;
}

export function FocusTimerModal({
  open,
  onClose,
  presetId,
  remainingSec,
  totalSec,
  running,
  soundEnabled,
  completedCount,
  onSelectPreset,
  onToggleRunning,
  onReset,
  onToggleSound,
}: FocusTimerModalProps) {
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

  const progressPct =
    totalSec > 0 ? Math.min(100, Math.max(0, ((totalSec - remainingSec) / totalSec) * 100)) : 0;

  return (
    <div
      className="adamx-backdrop-in fixed inset-0 z-[125] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Focus Timer"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="adamx-modal-in w-full max-w-sm rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <Timer className="h-4 w-4 text-emerald-500" />
            <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
              Focus Timer
            </h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleSound}
              title={soundEnabled ? 'Mute completion chime' : 'Enable completion chime'}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              {soundEnabled ? <Bell className="h-4 w-4 text-emerald-500" /> : <BellOff className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Focus Timer"
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 text-center">
          {/* Preset selector */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-zinc-100 dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800">
            {FOCUS_TIMER_PRESETS.map((p) => {
              const active = presetId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPreset(p)}
                  className={`py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#171C27] text-zinc-900 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* Countdown */}
          <div className="py-2">
            <div className="font-mono text-5xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 tabular-nums">
              {formatCountdownMmSs(remainingSec)}
            </div>
            <div className="mt-4 h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-[width] duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onToggleRunning}
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
            >
              {running ? (
                <>
                  <Pause className="h-4 w-4" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  <span>{remainingSec === 0 ? 'Restart' : 'Start'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onReset}
              aria-label="Reset timer"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-medium border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reset</span>
            </button>
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {completedCount > 0
              ? `${completedCount} session${completedCount === 1 ? '' : 's'} completed today · Runs quietly in the sidebar`
              : 'Runs quietly in the sidebar while you study or play'}
          </p>
        </div>
      </div>
    </div>
  );
}
