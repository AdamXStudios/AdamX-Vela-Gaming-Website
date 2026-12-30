import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight,
  Ban,
  Clock,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  User as UserIcon,
  Wrench,
} from 'lucide-react';
import type { AnnouncementData, UserRecord } from '../types';
import { formatRemainingDuration } from '../lib/adamxService';
import { AnnouncementBanner } from './AnnouncementBanner';
import { FirebaseQuotaBanner } from './FirebaseQuotaBanner';
import { OutdatedVersionBanner } from './OutdatedVersionPrompt';

export type GateMode =
  | 'loading'
  | 'login'
  | 'owner_verify'
  | 'pending'
  | 'quota_unavailable'
  | 'banned'
  | 'maintenance';

interface EmailAccessGateProps {
  mode: GateMode;
  email: string;
  displayName: string;
  userRecord: UserRecord | null;
  requireWhitelist?: boolean;
  whitelistPaused?: boolean;
  checkingStatus?: boolean;
  lastCheckMsg?: string | null;
  announcement?: AnnouncementData;
  quotaDegraded?: boolean;
  outdatedVersion?: boolean;
  latestAppVersion?: string | null;
  maintenanceMessage: string;
  allowAppeals: boolean;
  authError: string | null;
  signingIn: boolean;
  onContinueWithEmail: (typedEmail: string, typedName: string) => Promise<void>;
  onAdminGoogleSignIn: (hintEmail?: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onCheckNow?: () => void;
  onSubmitAppeal: (
    kind: 'whitelist_request' | 'ban_appeal',
    message: string
  ) => Promise<void>;
}

export function EmailAccessGate({
  mode,
  email,
  displayName,
  userRecord,
  requireWhitelist = true,
  whitelistPaused = false,
  checkingStatus = false,
  lastCheckMsg = null,
  announcement,
  quotaDegraded = false,
  outdatedVersion = false,
  latestAppVersion = null,
  maintenanceMessage,
  allowAppeals,
  authError,
  signingIn,
  onContinueWithEmail,
  onAdminGoogleSignIn,
  onSignOut,
  onCheckNow,
  onSubmitAppeal,
}: EmailAccessGateProps) {
  const [typedEmail, setTypedEmail] = useState(email || '');
  const [typedName, setTypedName] = useState(displayName || '');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [appealText, setAppealText] = useState('');
  const [submittingAppeal, setSubmittingAppeal] = useState(false);
  const [appealSent, setAppealSent] = useState(false);
  const [appealError, setAppealError] = useState<string | null>(null);
  const [, setNowTick] = useState<number>(() => Date.now());

  // Reset form & appeal state cleanly whenever returning to login or changing email
  useEffect(() => {
    if (mode === 'login') {
      setTypedEmail('');
      setTypedName('');
      setValidationError(null);
    }
    setAppealSent(false);
    setAppealText('');
    setAppealError(null);
  }, [mode, email]);

  const [slowLoading, setSlowLoading] = useState(false);

  useEffect(() => {
    if (mode !== 'loading') {
      setSlowLoading(false);
      return;
    }
    const id = window.setTimeout(() => setSlowLoading(true), 3500);
    return () => window.clearTimeout(id);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'banned' || !userRecord?.banExpiresAt) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [mode, userRecord?.banExpiresAt]);

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = typedEmail.trim().toLowerCase();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setValidationError('Enter a valid email address to continue to adamx.');
      return;
    }
    setValidationError(null);
    await onContinueWithEmail(cleaned, typedName.trim());
  };

  const handleAppealSubmit = async (
    e: FormEvent,
    kind: 'whitelist_request' | 'ban_appeal'
  ) => {
    e.preventDefault();
    const msg = appealText.trim();
    if (!msg) return;
    setSubmittingAppeal(true);
    setAppealError(null);
    try {
      await onSubmitAppeal(kind, msg);
      setAppealText('');
      setAppealSent(true);
    } catch (err) {
      setAppealError(
        err instanceof Error ? err.message : 'Unable to send message right now.'
      );
    } finally {
      setSubmittingAppeal(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full flex flex-col bg-[#F6F7F9] dark:bg-[#07090D] text-zinc-900 dark:text-zinc-100 overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-0 dark:opacity-30"
      >
        <img
          src="/src/assets/images/adamx_workspace_hero_1797730495277.jpg"
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#07090D]/80 via-[#07090D]/90 to-[#07090D]" />
      </div>
      <div className="relative z-10 flex flex-col min-h-screen w-full">
      <OutdatedVersionBanner
        visible={outdatedVersion}
        latestVersion={latestAppVersion}
      />
      <FirebaseQuotaBanner visible={quotaDegraded} />
      {announcement && <AnnouncementBanner announcement={announcement} />}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6 adamx-view-enter">
        {/* Brand Header */}
        <div className="flex items-center justify-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-900 dark:bg-emerald-600 text-white font-display font-extrabold text-lg shadow-sm">
            a
          </span>
          <div className="text-left">
            <div className="font-display text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 leading-none">
              adamx
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Private Proxy &amp; Arcade Workspace
            </div>
          </div>
        </div>

        {/* Loading State */}
        {mode === 'loading' && (
          <div className="adamx-panel rounded-2xl p-8 text-center space-y-3">
            <div className="mx-auto h-6 w-6 rounded-full border-2 border-emerald-500/30 border-t-emerald-500 animate-spin" />
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Checking adamx whitelist...
            </p>
            {slowLoading && email && (
              <div className="pt-2 flex items-center justify-center gap-4">
                {onCheckNow && (
                  <button
                    type="button"
                    onClick={onCheckNow}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry check
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Use another email
                </button>
              </div>
            )}
          </div>
        )}

        {/* Email Gate Login (Direct Email Entry — Works on School Accounts!) */}
        {mode === 'login' && (
          <div className="adamx-panel rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                Sign in to adamx
              </h1>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {requireWhitelist
                  ? 'Type your email below — no Google login popup required. Works with school and personal emails once whitelisted by an admin.'
                  : 'Type your email below to enter adamx — no Google login popup required. Whitelist enforcement is currently paused by an admin.'}
              </p>
            </div>

            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="adamx-email-input"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Email address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  <input
                    id="adamx-email-input"
                    type="email"
                    required
                    autoFocus
                    autoComplete="email"
                    value={typedEmail}
                    onChange={(e) => setTypedEmail(e.target.value)}
                    placeholder="you@school.edu or you@gmail.com"
                    className="w-full h-11 pl-10 pr-4 rounded-xl text-sm bg-[#F6F7F9] dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="adamx-name-input"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Your name <span className="text-zinc-400 font-normal">(optional)</span>
                </label>
                <div className="relative">
                  <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  <input
                    id="adamx-name-input"
                    type="text"
                    maxLength={80}
                    autoComplete="name"
                    value={typedName}
                    onChange={(e) => setTypedName(e.target.value)}
                    placeholder="So the admin knows who you are"
                    className="w-full h-11 pl-10 pr-4 rounded-xl text-sm bg-[#F6F7F9] dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                  />
                </div>
              </div>

              {(validationError || authError) && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-400">
                  {validationError || authError}
                </div>
              )}

              <button
                type="submit"
                disabled={signingIn}
                className="adamx-btn adamx-cta-shine w-full h-11 px-4 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                {signingIn ? (
                  <>
                    <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                    <span>Checking whitelist...</span>
                  </>
                ) : (
                  <>
                    <span>Continue to adamx</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>

            <div className="pt-4 border-t border-zinc-200/80 dark:border-white/[0.07] flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                <Lock
                  className={`h-3.5 w-3.5 shrink-0 ${
                    requireWhitelist ? 'text-emerald-500' : 'text-amber-500'
                  }`}
                />
                <span>
                  {requireWhitelist ? 'Whitelist protected' : 'Open access (whitelist off)'}
                </span>
              </span>

              <button
                type="button"
                disabled={signingIn}
                onClick={() => onAdminGoogleSignIn(typedEmail.trim() || undefined)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
              >
                <Shield className="h-3.5 w-3.5" />
                Owner Sign-In
              </button>
            </div>
          </div>
        )}

        {/* Owner Sign-In Gate (pops Google sign-in automatically and verifies immediately) */}
        {mode === 'owner_verify' && (
          <div className="adamx-panel rounded-2xl border-emerald-500/35 p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Shield className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  Owner Sign-In
                </h1>
                <p className="text-xs font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 truncate">
                  {email}
                </p>
              </div>
            </div>

            <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Sign in with Google to verify as Owner and open adamx right away.
            </p>

            {authError && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-400">
                {authError}
              </div>
            )}

            <button
              type="button"
              disabled={signingIn}
              onClick={() => void onAdminGoogleSignIn(email)}
              className="w-full h-11 px-4 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              {signingIn ? (
                <>
                  <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <Shield className="h-4 w-4" />
                  <span>Sign in with Google</span>
                </>
              )}
            </button>

            <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.07] flex justify-end">
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Use another email
              </button>
            </div>
          </div>
        )}

        {/* Pending Whitelist Screen */}
        {mode === 'pending' && (
          <div className="adamx-panel rounded-2xl p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Clock className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {whitelistPaused
                    ? 'Your whitelist access is paused'
                    : 'Waiting for whitelist approval'}
                </h1>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                  {displayName || 'Visitor'} · {email}
                </p>
              </div>
            </div>

            <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {whitelistPaused
                ? 'An administrator temporarily paused whitelist access for your email. This page will unlock automatically the moment they re-enable it.'
                : 'Your email is now visible in the adamx Admin Panel. As soon as the admin whitelists your email, this page will unlock automatically.'}
            </p>

            {allowAppeals && (
              <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.07] space-y-3">
                <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Send a note to the admin
                </div>
                {appealSent ? (
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                    Access request sent! Stay on this page — it will unlock as soon as you are approved.
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => handleAppealSubmit(e, 'whitelist_request')}
                    className="space-y-2.5"
                  >
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={appealText}
                      onChange={(e) => setAppealText(e.target.value)}
                      placeholder="Tell the admin who you are so they can approve your email..."
                      className="w-full rounded-xl p-3 text-sm bg-zinc-50 dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                    />
                    {appealError && (
                      <p className="text-xs text-rose-500">{appealError}</p>
                    )}
                    <button
                      type="submit"
                      disabled={submittingAppeal || !appealText.trim()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {submittingAppeal ? 'Sending...' : 'Request Whitelist Access'}
                    </button>
                  </form>
                )}
              </div>
            )}

            <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.07] space-y-2.5">
              {lastCheckMsg && (
                <p className="text-xs text-zinc-600 dark:text-zinc-300 bg-zinc-100/90 dark:bg-white/[0.04] border border-zinc-200/80 dark:border-white/[0.07] rounded-lg px-3 py-2">
                  {lastCheckMsg}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {onCheckNow && (
                  <button
                    type="button"
                    disabled={checkingStatus}
                    onClick={onCheckNow}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-white/[0.06] text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-white/[0.1] disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`}
                    />
                    {checkingStatus ? 'Checking...' : 'Check Approval Now'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors ml-auto"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Use another email
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Firebase Quota Limit Reached — Cannot Verify Uncached Whitelist Entry */}
        {mode === 'quota_unavailable' && (
          <div className="adamx-panel rounded-2xl border-amber-500/35 p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Clock className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  Whitelist check temporarily unavailable
                </h1>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                  {displayName || 'Visitor'} · {email}
                </p>
              </div>
            </div>

            <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Firebase has reached its daily free-tier data limit, so adamx cannot look up uncached whitelist entries right now. Whitelist protection remains active — please try again after the daily limit resets (midnight Pacific).
            </p>

            {lastCheckMsg && (
              <p className="text-xs text-zinc-600 dark:text-zinc-300 bg-zinc-100/90 dark:bg-white/[0.04] border border-zinc-200/80 dark:border-white/[0.07] rounded-lg px-3 py-2">
                {lastCheckMsg}
              </p>
            )}

            <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
              {onCheckNow && (
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={onCheckNow}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`}
                  />
                  {checkingStatus ? 'Checking...' : 'Check Again'}
                </button>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors ml-auto"
              >
                <LogOut className="h-3.5 w-3.5" />
                Use another email
              </button>
            </div>
          </div>
        )}

        {/* Full Ban Screen */}
        {mode === 'banned' && (
          <div className="adamx-panel rounded-2xl border-rose-500/35 p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Ban className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  Your account is banned from adamx
                </h1>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                  {email} · {formatRemainingDuration(userRecord?.banExpiresAt || 0)}
                </p>
              </div>
            </div>

            {userRecord?.banReason && (
              <div className="rounded-xl bg-rose-500/8 border border-rose-500/20 p-3.5 space-y-1">
                <div className="text-xs font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Reason
                </div>
                <p className="text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed">
                  {userRecord.banReason}
                </p>
              </div>
            )}

            {allowAppeals && (
              <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.07] space-y-3">
                <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Submit a ban appeal
                </div>
                {appealSent ? (
                  <div className="rounded-xl bg-zinc-100/90 dark:bg-white/[0.04] border border-zinc-200/80 dark:border-white/[0.07] px-3.5 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                    Your appeal has been sent to the admin team for review.
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => handleAppealSubmit(e, 'ban_appeal')}
                    className="space-y-2.5"
                  >
                    <textarea
                      rows={3}
                      maxLength={600}
                      value={appealText}
                      onChange={(e) => setAppealText(e.target.value)}
                      placeholder="Explain why your access should be restored..."
                      className="w-full rounded-xl p-3 text-sm bg-zinc-50 dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                    />
                    {appealError && (
                      <p className="text-xs text-rose-500">{appealError}</p>
                    )}
                    <button
                      type="submit"
                      disabled={submittingAppeal || !appealText.trim()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-50 transition-opacity"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {submittingAppeal ? 'Submitting...' : 'Submit Appeal'}
                    </button>
                  </form>
                )}
              </div>
            )}

            <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.07] flex justify-end">
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Switch email
              </button>
            </div>
          </div>
        )}

        {/* Maintenance Mode Screen */}
        {mode === 'maintenance' && (
          <div className="adamx-panel rounded-2xl p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Wrench className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  adamx is in maintenance mode
                </h1>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Signed in as {email}
                </p>
              </div>
            </div>

            <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {maintenanceMessage}
            </p>

            <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.07] flex items-center justify-between">
              <button
                type="button"
                onClick={() => onAdminGoogleSignIn()}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                <Shield className="h-3.5 w-3.5" />
                Admin Sign-In
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Switch email
              </button>
            </div>
          </div>
        )}
      </div>
      </div>
      </div>
    </div>
  );
}
