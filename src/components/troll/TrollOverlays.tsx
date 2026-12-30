import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BatteryLow,
  Bell,
  Lock,
  MessageSquare,
  ShieldAlert,
  X,
} from 'lucide-react';

export interface FakeBanConfig {
  reason: string;
  warningMessage: string;
  durationSeconds: number;
  caseId: string;
}

export interface FakeLightspeedConfig {
  blockedUrl: string;
  category: string;
  policyNote: string;
  organizationName: string;
}

export interface FakeUpdateConfig {
  style: 'chromeos' | 'windows';
  headline: string;
  subMessage: string;
  speedSeconds: number;
}

export type PrankNotificationStyle =
  | 'system'
  | 'security'
  | 'achievement'
  | 'message'
  | 'battery';

export interface PrankNotificationItem {
  id: string;
  title: string;
  description: string;
  appLabel: string;
  style: PrankNotificationStyle;
  createdAt: number;
}

function formatTimer(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function makeDeterministicCode(seed: string, prefix: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `${prefix}-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

// Silent background safety hatch (3 quick Escape presses within 1.2s) — never shown on screen
function useSilentTripleEscape(onClose: () => void) {
  const pressesRef = useRef<number[]>([]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const now = Date.now();
      const recent = pressesRef.current.filter((t) => now - t < 1200);
      recent.push(now);
      pressesRef.current = recent;
      if (recent.length >= 3) {
        pressesRef.current = [];
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

/* ============================================================================
   1. Ultra-Realistic Account Suspension Screen (Zero prank UI / Auto-expires)
   ============================================================================ */
export function FakeBanOverlay({
  config,
  recipientEmail,
  onClose,
}: {
  config: FakeBanConfig;
  recipientEmail?: string;
  onClose: () => void;
}) {
  const totalSeconds = Math.max(5, config.durationSeconds || 300);
  const [remaining, setRemaining] = useState<number>(totalSeconds);
  const [appealOpen, setAppealOpen] = useState(false);
  const [appealText, setAppealText] = useState('');
  const [appealSent, setAppealSent] = useState(false);

  useSilentTripleEscape(onClose);

  useEffect(() => {
    setRemaining(Math.max(5, config.durationSeconds || 300));
    setAppealOpen(false);
    setAppealText('');
    setAppealSent(false);
  }, [config]);

  useEffect(() => {
    if (remaining <= 0) {
      const done = window.setTimeout(onClose, 900);
      return () => window.clearTimeout(done);
    }
    const id = window.setInterval(() => {
      setRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [remaining, onClose]);

  const pct = Math.max(0, Math.min(100, (remaining / totalSeconds) * 100));
  const issuedStamp = useMemo(
    () =>
      new Date().toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    []
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account Suspended"
      className="fixed inset-0 z-[140] flex items-center justify-center p-4 sm:p-6 bg-[#090A0D] text-zinc-100 overflow-y-auto"
    >
      <div className="w-full max-w-[540px] rounded-xl bg-[#111319] border border-zinc-800/90 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden">
        {/* Top Enforcement Hairline */}
        <div className="h-[3px] w-full bg-[#DC2626]" />

        <div className="p-6 sm:p-8 space-y-6">
          {/* Header */}
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#DC2626]/12 border border-[#DC2626]/30 text-[#EF4444] shrink-0">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-mono text-zinc-400">
                Case #{config.caseId || 'ADX-4092'} · Policy Enforcement · {issuedStamp}
              </div>
              <h1 className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-white">
                Account Temporarily Suspended
              </h1>
            </div>
          </div>

          {/* Account Summary Table */}
          <div className="rounded-lg bg-[#0B0D11] border border-zinc-800/80 divide-y divide-zinc-800/70 text-xs sm:text-sm">
            <div className="px-4 py-2.5 flex items-center justify-between gap-3">
              <span className="text-zinc-400">Account</span>
              <span className="font-mono text-zinc-200 truncate">
                {recipientEmail || 'Active Workspace Session'}
              </span>
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between gap-3">
              <span className="text-zinc-400">Enforcement Status</span>
              <span className="font-medium text-[#F87171]">Session Locked</span>
            </div>
            <div className="px-4 py-3 space-y-1">
              <div className="text-xs text-zinc-400">Reason</div>
              <p className="text-zinc-100 font-medium leading-snug">
                {config.reason || 'Automated policy violation detected on this session.'}
              </p>
            </div>
            <div className="px-4 py-3 space-y-1">
              <div className="text-xs text-zinc-400">Details</div>
              <p className="text-zinc-300 leading-relaxed text-xs sm:text-[13px]">
                {config.warningMessage ||
                  'Access to workspace tools has been temporarily restricted while this session is under review.'}
              </p>
            </div>
          </div>

          {/* Countdown Block */}
          <div className="rounded-lg bg-[#161217] border border-rose-950/80 px-4 py-4 space-y-3">
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-xs text-zinc-400">Time remaining before unlock</span>
              <span className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white tracking-tight">
                {formatTimer(remaining)}
              </span>
            </div>
            <div className="h-1 w-full rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-[#DC2626] transition-[width] duration-700 ease-linear"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          {/* Realistic Appeal Workflow */}
          {appealSent ? (
            <div className="rounded-lg bg-[#0F172A] border border-slate-700/70 px-4 py-3 text-xs text-slate-200 leading-relaxed">
              Appeal received for <span className="font-mono">Case #{config.caseId || 'ADX-4092'}</span>. An administrator will review your session shortly.
            </div>
          ) : appealOpen ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!appealText.trim()) return;
                setAppealSent(true);
              }}
              className="space-y-2.5"
            >
              <textarea
                rows={3}
                value={appealText}
                onChange={(e) => setAppealText(e.target.value)}
                placeholder="Explain why you believe this restriction was applied in error..."
                className="w-full rounded-lg bg-[#0B0D11] border border-zinc-700 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500 resize-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAppealOpen(false)}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 transition-colors"
                >
                  Submit Appeal
                </button>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs text-zinc-500">
                Access restores automatically when the timer ends.
              </span>
              <button
                type="button"
                onClick={() => setAppealOpen(true)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700/80 transition-colors whitespace-nowrap shrink-0"
              >
                Request Review
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   2. Ultra-Realistic Lightspeed Relay Block Page (Local Recreation — No Prank UI)
   ============================================================================ */
export function FakeLightspeedOverlay({
  config,
  recipientEmail,
  onClose,
}: {
  config: FakeLightspeedConfig;
  recipientEmail?: string;
  onClose: () => void;
}) {
  const [backBlockedNote, setBackBlockedNote] = useState(false);
  const [reviewFormOpen, setReviewFormOpen] = useState(false);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  useSilentTripleEscape(onClose);

  const incidentId = useMemo(
    () =>
      makeDeterministicCode(
        `${config.blockedUrl}|${config.category}|${recipientEmail || ''}`,
        'LS'
      ),
    [config.blockedUrl, config.category, recipientEmail]
  );

  const reviewTicketId = useMemo(
    () => makeDeterministicCode(`${incidentId}|review`, 'LR'),
    [incidentId]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Access Blocked — Lightspeed Filter"
      className="fixed inset-0 z-[140] flex flex-col bg-[#F3F5F8] text-[#1E293B] overflow-y-auto"
    >
      {/* Authentic Slim Lightspeed Relay Top Header */}
      <header className="w-full bg-white border-b border-[#E2E8F0] px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Geometric Lightspeed Filter Prism Mark */}
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <path d="M12 2L3 6.5V12.5C3 17.75 6.84 22.36 12 23.5C17.16 22.36 21 17.75 21 12.5V6.5L12 2Z" fill="#0052CC" />
            <path d="M12 2V23.5C17.16 22.36 21 17.75 21 12.5V6.5L12 2Z" fill="#0065FF" />
            <path d="M8.5 11.5L11.2 14.2L16 8.8" stroke="white" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="font-semibold text-sm sm:text-[15px] tracking-tight text-[#0F172A] truncate">
            {config.organizationName || 'Lightspeed Filter'}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#64748B] truncate">
          {recipientEmail && (
            <span className="hidden sm:inline font-mono truncate max-w-[220px]">
              {recipientEmail}
            </span>
          )}
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span className="whitespace-nowrap shrink-0">Relay Smart Agent</span>
        </div>
      </header>

      {/* Main Centered Block Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-[540px] rounded-xl bg-white border border-[#DCE3ED] shadow-[0_6px_28px_rgba(15,23,42,0.06)] p-6 sm:p-9 space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626]">
              <Lock className="h-6 w-6" />
            </div>
            <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-[#0F172A]">
              This site is blocked
            </h1>
            <p className="text-sm text-[#475569] max-w-md leading-relaxed">
              {config.policyNote ||
                "Your school's web filter policy does not allow access to this website."}
            </p>
          </div>

          {/* Realistic Lightspeed Metadata Table */}
          <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] divide-y divide-[#E2E8F0] text-xs sm:text-[13px]">
            <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="font-medium text-[#64748B]">Website</span>
              <span className="font-mono font-medium text-[#0F172A] break-all text-left sm:text-right">
                {config.blockedUrl || 'https://arcade.unblocked-portal.example'}
              </span>
            </div>
            <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="font-medium text-[#64748B]">Category</span>
              <span className="font-medium text-[#0F172A]">
                {config.category || 'Games & Entertainment'}
              </span>
            </div>
            <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="font-medium text-[#64748B]">Policy Action</span>
              <span className="font-semibold text-[#DC2626]">
                Blocked · District Web Filter
              </span>
            </div>
            {recipientEmail && (
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span className="font-medium text-[#64748B]">User</span>
                <span className="font-mono text-[#334155] break-all">
                  {recipientEmail}
                </span>
              </div>
            )}
            <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="font-medium text-[#64748B]">Reference ID</span>
              <span className="font-mono tabular-nums text-[#475569]">
                {incidentId}
              </span>
            </div>
          </div>

          {backBlockedNote && (
            <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-4 py-2.5 text-xs text-[#991B1B]">
              Unable to return to the previous page while this filter policy is active.
            </div>
          )}

          {reviewSubmitted ? (
            <div className="rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] px-4 py-3 text-xs text-[#1E3A8A] leading-relaxed">
              Review request <span className="font-mono font-semibold">{reviewTicketId}</span> has been submitted to your district IT administrator. Access remains blocked until approved.
            </div>
          ) : reviewFormOpen ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setReviewSubmitted(true);
              }}
              className="space-y-2.5"
            >
              <label className="block text-xs font-medium text-[#334155]">
                Why do you need access to this website?
              </label>
              <textarea
                rows={2}
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder="Class assignment, teacher instruction, or research note..."
                className="w-full rounded-lg bg-white border border-[#CBD5E1] px-3 py-2 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0065FF] resize-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewFormOpen(false)}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-[#475569] hover:bg-[#F1F5F9] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[#0052CC] hover:bg-[#0043A8] text-white transition-colors"
                >
                  Submit Request
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setBackBlockedNote(true)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-white hover:bg-[#F8FAFC] text-[#334155] border border-[#CBD5E1] transition-colors whitespace-nowrap"
              >
                Go Back
              </button>
              <button
                type="button"
                onClick={() => setReviewFormOpen(true)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[#0052CC] hover:bg-[#0043A8] text-white transition-colors whitespace-nowrap"
              >
                Request Review
              </button>
            </div>
          )}
        </div>
      </main>

      <footer className="px-6 py-4 text-center text-[11px] text-[#64748B]">
        Lightspeed Systems® · Classroom Relay Filter · Policy Managed by Organization
      </footer>
    </div>
  );
}

/* ============================================================================
   3. Ultra-Realistic System Update Screen (ChromeOS / Windows — Zero Prank UI)
   ============================================================================ */
const CHROMEOS_STAGES = [
  { at: 0, text: 'Downloading system update...' },
  { at: 22, text: 'Verifying update package...' },
  { at: 46, text: 'Installing ChromeOS system image...' },
  { at: 74, text: 'Applying security patches...' },
  { at: 91, text: 'Finalizing system update...' },
  { at: 100, text: 'Restarting Chromebook...' },
];

export function FakeSystemUpdateOverlay({
  config,
  onClose,
}: {
  config: FakeUpdateConfig;
  onClose: () => void;
}) {
  const [progress, setProgress] = useState(0);

  useSilentTripleEscape(onClose);

  useEffect(() => {
    setProgress(0);
  }, [config]);

  // Realistic slightly non-linear OS update cadence (brief realistic pauses at 27%, 64%, 98%)
  useEffect(() => {
    if (progress >= 100) {
      const finishTimer = window.setTimeout(onClose, 2200);
      return () => window.clearTimeout(finishTimer);
    }

    const totalMs = Math.max(8, config.speedSeconds || 35) * 1000;
    const baseStepMs = Math.max(60, Math.round(totalMs / 100));
    const stallMultiplier =
      progress === 27 || progress === 64
        ? 4.2
        : progress === 98 || progress === 99
        ? 5.0
        : progress % 13 === 0
        ? 2.1
        : 0.85;

    const timer = window.setTimeout(() => {
      setProgress((p) => (p >= 100 ? 100 : p + 1));
    }, Math.round(baseStepMs * stallMultiplier));

    return () => window.clearTimeout(timer);
  }, [progress, config.speedSeconds, onClose]);

  const isWindows = config.style === 'windows';

  if (isWindows) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Working on updates"
        className="fixed inset-0 z-[140] flex flex-col items-center justify-between py-14 px-6 bg-[#0067B8] text-white select-none cursor-none"
      >
        <div aria-hidden="true" />

        <div className="flex flex-col items-center text-center max-w-lg space-y-6">
          {/* Authentic Windows Rotating Dots Ring */}
          <svg
            className="h-12 w-12 animate-spin"
            viewBox="0 0 50 50"
            aria-hidden="true"
          >
            <circle cx="25" cy="7" r="2.6" fill="white" opacity="1" />
            <circle cx="37.7" cy="12.3" r="2.6" fill="white" opacity="0.86" />
            <circle cx="43" cy="25" r="2.6" fill="white" opacity="0.72" />
            <circle cx="37.7" cy="37.7" r="2.6" fill="white" opacity="0.56" />
            <circle cx="25" cy="43" r="2.6" fill="white" opacity="0.38" />
            <circle cx="12.3" cy="37.7" r="2.6" fill="white" opacity="0.2" />
          </svg>

          <div className="space-y-2 font-normal">
            <h1 className="text-xl sm:text-2xl font-light tracking-normal tabular-nums">
              {progress >= 100
                ? 'Restarting...'
                : `${config.headline || 'Working on updates'} ${progress}%`}
            </h1>
            <p className="text-base sm:text-lg font-light text-white/90">
              {config.subMessage || "Don't turn off your PC. This will take a while."}
            </p>
          </div>
        </div>

        <p className="text-sm font-light text-white/80">
          Your PC will restart several times
        </p>
      </div>
    );
  }

  // ChromeOS Authentic Update Screen
  const stageText =
    [...CHROMEOS_STAGES].reverse().find((s) => progress >= s.at)?.text ||
    'Updating ChromeOS...';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Updating your Chromebook"
      className="fixed inset-0 z-[140] flex flex-col items-center justify-center p-6 bg-[#202124] text-[#E8EAED] select-none cursor-none"
    >
      <div className="w-full max-w-md flex flex-col items-center text-center space-y-8">
        {/* Authentic ChromeOS Wheel Mark */}
        <svg
          width="56"
          height="56"
          viewBox="0 0 48 48"
          aria-hidden="true"
          className={progress < 100 ? 'animate-[spin_14s_linear_infinite]' : ''}
        >
          <circle cx="24" cy="24" r="22" fill="#303134" />
          <path d="M24 4A20 20 0 0 1 41.32 14H24a10 10 0 0 0-8.66 5L6.68 4A19.92 19.92 0 0 1 24 4Z" fill="#EA4335" />
          <path d="M41.32 14A20 20 0 0 1 24 44l8.66-15A10 10 0 0 0 24 14h17.32Z" fill="#FBBC04" />
          <path d="M24 44A20 20 0 0 1 6.68 14L15.34 29A10 10 0 0 0 24 34v10Z" fill="#34A853" />
          <circle cx="24" cy="24" r="9.5" fill="#202124" />
          <circle cx="24" cy="24" r="7.5" fill="#4285F4" />
        </svg>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-[26px] font-medium tracking-tight text-white">
            {progress >= 100
              ? 'Restarting your Chromebook'
              : config.headline || 'Updating your Chromebook'}
          </h1>
          <p className="text-sm text-[#9AA0A6] leading-relaxed">
            {config.subMessage ||
              "Your device will restart automatically when the update is complete. Don't turn off or close your Chromebook."}
          </p>
        </div>

        {/* Slim Google Blue ChromeOS Progress Track */}
        <div className="w-full space-y-3">
          <div className="h-1.5 w-full rounded-full bg-[#3C4043] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#8AB4F8] transition-[width] duration-300 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-[#9AA0A6]">
            <span>{stageText}</span>
            <span className="font-mono tabular-nums text-[#E8EAED] font-medium">
              {progress}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   4. Realistic Native OS System Notification Toast
   ============================================================================ */
export function PrankNotificationCard({
  item,
  onDismiss,
  preview = false,
}: {
  item: Omit<PrankNotificationItem, 'id' | 'createdAt'> & { id?: string };
  onDismiss?: () => void;
  preview?: boolean;
}) {
  const styleMeta: Record<
    PrankNotificationStyle,
    {
      icon: typeof Bell;
      iconColor: string;
    }
  > = {
    system: {
      icon: Bell,
      iconColor: 'text-[#8AB4F8]',
    },
    security: {
      icon: AlertTriangle,
      iconColor: 'text-[#F28B82]',
    },
    achievement: {
      icon: Award,
      iconColor: 'text-[#FDD663]',
    },
    message: {
      icon: MessageSquare,
      iconColor: 'text-[#81C995]',
    },
    battery: {
      icon: BatteryLow,
      iconColor: 'text-[#FCAD70]',
    },
  };

  const meta = styleMeta[item.style] || styleMeta.system;
  const Icon = meta.icon;

  return (
    <div
      className={`w-full max-w-[360px] rounded-xl bg-[#202124]/95 backdrop-blur-md border border-white/[0.12] px-4 py-3.5 shadow-[0_12px_36px_rgba(0,0,0,0.55)] text-left ${
        preview ? '' : 'adamx-modal-in'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <Icon className={`h-3.5 w-3.5 shrink-0 ${meta.iconColor}`} />
          <span className="text-[11px] font-medium text-[#BDC1C6] truncate">
            {item.appLabel || 'System'}
          </span>
          <span className="text-[11px] text-[#80868B] shrink-0">· now</span>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close notification"
            className="p-0.5 rounded text-[#9AA0A6] hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="text-[13px] font-semibold text-[#F8F9FA] leading-snug">
        {item.title || 'System Notification'}
      </div>
      <p className="mt-0.5 text-xs text-[#BDC1C6] leading-relaxed break-words">
        {item.description || 'New system message received.'}
      </p>
    </div>
  );
}

export function PrankNotificationStack({
  items,
  onDismiss,
}: {
  items: PrankNotificationItem[];
  onDismiss: (id: string) => void;
}) {
  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-5 right-5 z-[130] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-[360px] pointer-events-none"
    >
      {items.map((item) => (
        <div key={item.id} className="pointer-events-auto">
          <PrankNotificationCard
            item={item}
            onDismiss={() => onDismiss(item.id)}
          />
        </div>
      ))}
    </div>
  );
}
