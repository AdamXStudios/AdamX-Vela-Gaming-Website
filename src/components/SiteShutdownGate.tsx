import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Clock, KeyRound, RefreshCw } from 'lucide-react';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  SITE_REOPEN_AT_MS,
  auth,
  isSiteTemporarilyClosed,
} from '../lib/firebase';
import { loadSavedEmailSession, normalizeEmail } from '../lib/adamxService';
import { loadSettings } from '../lib/storage';

interface SiteShutdownGateProps {
  children: ReactNode;
}

const OWNER_SKIP_SESSION_KEY = 'adamx_owner_countdown_bypass';

function isOwnerEmailMatch(email: string | null | undefined): boolean {
  return normalizeEmail(email || '') === normalizeEmail(BOOTSTRAPPED_ADMIN_EMAIL);
}

function hasSavedOwnerIdentity(): boolean {
  try {
    if (typeof window !== 'undefined' && sessionStorage.getItem(OWNER_SKIP_SESSION_KEY) === '1') {
      return true;
    }
  } catch {
    // Ignore storage errors
  }
  const saved = loadSavedEmailSession();
  if (isOwnerEmailMatch(saved?.email)) return true;
  if (isOwnerEmailMatch(auth.currentUser?.email)) return true;
  return false;
}

function formatCountdown(ms: number): {
  hours: string;
  minutes: string;
  seconds: string;
} {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

function formatReopenTime(timestampMs: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(timestampMs));
  } catch {
    return new Date(timestampMs).toLocaleTimeString();
  }
}

export function SiteShutdownGate({ children }: SiteShutdownGateProps) {
  const [reopenAtMs, setReopenAtMs] = useState<number>(SITE_REOPEN_AT_MS);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [closed, setClosed] = useState<boolean>(() =>
    isSiteTemporarilyClosed()
  );
  const [checking, setChecking] = useState<boolean>(false);
  const [ownerBypassed, setOwnerBypassed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && sessionStorage.getItem(OWNER_SKIP_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showOwnerForm, setShowOwnerForm] = useState(false);
  const [ownerEmailInput, setOwnerEmailInput] = useState('');
  const [ownerError, setOwnerError] = useState<string | null>(null);
  const savedIsOwner = hasSavedOwnerIdentity();

  const activateOwnerBypass = useCallback(() => {
    try {
      sessionStorage.setItem(OWNER_SKIP_SESSION_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setOwnerBypassed(true);
  }, []);

  const handleOwnerSkipSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isOwnerEmailMatch(ownerEmailInput)) {
      setOwnerError(null);
      activateOwnerBypass();
      return;
    }
    setOwnerError('Only the site owner account can skip the countdown.');
  };

  // Respect saved Light/Dark theme while shutdown screen is displayed
  useEffect(() => {
    if (!closed || ownerBypassed) return;
    const saved = loadSettings();
    document.documentElement.classList.toggle('dark', saved.theme === 'dark');
  }, [closed, ownerBypassed]);

  const syncWithServer = useCallback(async (manual = false) => {
    if (manual) setChecking(true);
    try {
      const res = await fetch('/api/site-status', {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        closed?: boolean;
        reopenAt?: number;
        serverNow?: number;
      };
      const localNow = Date.now();
      if (typeof data.serverNow === 'number' && Number.isFinite(data.serverNow)) {
        setClockOffsetMs(data.serverNow - localNow);
      }
      if (typeof data.reopenAt === 'number' && Number.isFinite(data.reopenAt)) {
        setReopenAtMs(data.reopenAt);
      }
      if (typeof data.closed === 'boolean') {
        setClosed(data.closed);
      }
    } catch {
      // Fall back to local countdown if offline
    } finally {
      if (manual) setChecking(false);
    }
  }, []);

  // Sync authoritative server time once on mount while closed
  useEffect(() => {
    if (!closed || ownerBypassed) return;
    void syncWithServer(false);
  }, [closed, ownerBypassed, syncWithServer]);

  // Tick every second while closed; confirm with server before reopening at 00:00:00
  useEffect(() => {
    if (!closed || ownerBypassed) return;
    let verifyingReopen = false;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current + clockOffsetMs >= reopenAtMs && !verifyingReopen) {
        verifyingReopen = true;
        void (async () => {
          try {
            const res = await fetch('/api/site-status', { cache: 'no-store' });
            if (res.ok) {
              const data = (await res.json()) as {
                closed?: boolean;
                reopenAt?: number;
                serverNow?: number;
              };
              const nowAfter = Date.now();
              if (typeof data.serverNow === 'number' && Number.isFinite(data.serverNow)) {
                setClockOffsetMs(data.serverNow - nowAfter);
              }
              if (typeof data.reopenAt === 'number' && Number.isFinite(data.reopenAt)) {
                setReopenAtMs(data.reopenAt);
              }
              if (data.closed === false) {
                setClosed(false);
                return;
              }
            }
          } catch {
            // Retry on next interval if server is briefly unreachable
          } finally {
            window.setTimeout(() => {
              verifyingReopen = false;
            }, 2000);
          }
        })();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [closed, ownerBypassed, clockOffsetMs, reopenAtMs]);

  if (!closed || ownerBypassed) {
    return <>{children}</>;
  }

  const remainingMs = Math.max(0, reopenAtMs - (nowMs + clockOffsetMs));
  const { hours, minutes, seconds } = formatCountdown(remainingMs);
  const reopenLabel = formatReopenTime(reopenAtMs);

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-6 bg-[#FAFAFA] dark:bg-[#0A0C10] text-zinc-900 dark:text-zinc-100">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 p-8 sm:p-10 text-center space-y-6">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-200">
          <Clock className="h-6 w-6" />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            adamx · Temporarily Closed
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 [text-wrap:balance]">
            Back Online Soon
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            The website is temporarily shut down while everything resets back to normal. This page will unlock automatically when the timer hits zero.
          </p>
        </div>

        <div className="py-5 border-y border-zinc-200/80 dark:border-zinc-800/80">
          <div
            aria-live="off"
            className="font-mono tabular-nums text-4xl sm:text-5xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50"
          >
            {hours}:{minutes}:{seconds}
          </div>
          <p className="mt-2 text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            Reopens at {reopenLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={() => void syncWithServer(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`}
            />
            <span>{checking ? 'Checking...' : 'Check Status'}</span>
          </button>

          {savedIsOwner ? (
            <button
              type="button"
              onClick={activateOwnerBypass}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Skip Countdown (Owner)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setShowOwnerForm((v) => !v);
                setOwnerError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800/80 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 transition-colors whitespace-nowrap shrink-0"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Owner Skip</span>
            </button>
          )}
        </div>

        {!savedIsOwner && showOwnerForm && (
          <form
            onSubmit={handleOwnerSkipSubmit}
            className="pt-2 space-y-2.5 text-left"
          >
            <div className="flex items-center gap-2">
              <input
                type="email"
                value={ownerEmailInput}
                onChange={(e) => setOwnerEmailInput(e.target.value)}
                placeholder="Enter owner email to skip..."
                className="flex-1 min-w-0 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0"
              >
                Skip
              </button>
            </div>
            {ownerError && (
              <p className="text-[11px] text-rose-500">{ownerError}</p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

