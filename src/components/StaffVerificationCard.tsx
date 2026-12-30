import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, KeyRound, Shield, ShieldCheck, UserCheck } from 'lucide-react';
import {
  createLiveVerifyRequest,
  pollLiveVerifyRequest,
  redeemStaffVerificationCode,
  type DelegatedStaffSession,
} from '../lib/staffVerifyService';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/firebase';
import { isBootstrappedAdminEmail } from '../lib/adamxService';

interface StaffVerificationCardProps {
  email: string;
  displayName: string;
  roleLabel: 'Admin' | 'Moderator';
  signingIn: boolean;
  authError: string | null;
  onGoogleVerify: () => void;
  onOwnerSponsorOnDevice?: () => void;
  onDelegatedVerified: (session: DelegatedStaffSession) => void;
}

export function StaffVerificationCard({
  email,
  displayName,
  roleLabel,
  signingIn,
  authError,
  onGoogleVerify,
  onOwnerSponsorOnDevice,
  onDelegatedVerified,
}: StaffVerificationCardProps) {
  const isOwner = isBootstrappedAdminEmail(email);

  // Code redemption state
  const [codeInput, setCodeInput] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  // Live "Ask Owner to Verify for Me" request state
  const [requestBusy, setRequestBusy] = useState(false);
  const [pendingReq, setPendingReq] = useState<{
    requestId: string;
    pairingCode: string;
    claimSecret: string;
    expiresAt: number;
  } | null>(null);

  useEffect(() => {
    if (!pendingReq) return;
    let active = true;

    const poll = async () => {
      try {
        const res = await pollLiveVerifyRequest({
          requestId: pendingReq.requestId,
          claimSecret: pendingReq.claimSecret,
        });
        if (!active) return;
        if (res.status === 'approved') {
          setPendingReq(null);
          setLocalError(null);
          onDelegatedVerified(res.session);
        } else if (res.status === 'denied') {
          setPendingReq(null);
          setLocalError('Verification request was declined by the owner.');
        } else if (res.status === 'expired') {
          setPendingReq(null);
          setLocalError('Verification request expired. Click again to send a new request.');
        }
      } catch {
        // Keep polling transiently
      }
    };

    const timer = window.setInterval(() => void poll(), 2200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [pendingReq, onDelegatedVerified]);

  const handleRequestOwnerVerify = async () => {
    setRequestBusy(true);
    setLocalError(null);
    setLocalNotice(null);
    try {
      const created = await createLiveVerifyRequest({ email, displayName });
      setPendingReq(created);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to send verification request.'
      );
    } finally {
      setRequestBusy(false);
    }
  };

  const handleRedeemCode = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim();
    if (!cleaned || codeBusy) return;
    setCodeBusy(true);
    setLocalError(null);
    setLocalNotice(null);
    try {
      const session = await redeemStaffVerificationCode({ email, code: cleaned });
      setCodeInput('');
      setLocalNotice(`Verified by ${session.verifiedBy}! Unlocking ${roleLabel} tools...`);
      onDelegatedVerified(session);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Invalid verification code.'
      );
    } finally {
      setCodeBusy(false);
    }
  };

  const displayedError = localError || authError;

  return (
    <div className="h-full overflow-y-auto flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-6 sm:p-7 space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto h-11 w-11 rounded-xl bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Shield className="h-5 w-5" />
          </div>
          <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
            Verify {roleLabel} Account
          </h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Signed in as{' '}
            <span className="font-mono text-zinc-900 dark:text-zinc-200">{email}</span>.
            {isOwner
              ? ' Sign in once with your Google account to unlock full Admin controls.'
              : ' Verify with Google, enter a Staff Verification Code from the Owner, or send a live verification request.'}
          </p>
        </div>

        {displayedError && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
            {displayedError}
          </div>
        )}

        {localNotice && (
          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{localNotice}</span>
          </div>
        )}

        {/* Option 1: Owner-Delegated Verification (for promoted Admins/Mods — works on school Chromebooks with ZERO Google OAuth!) */}
        {!isOwner && (
          <div className="space-y-4">
            {/* Live 1-Click Owner Approval */}
            <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/25 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                <UserCheck className="h-4 w-4 shrink-0" />
                <span>Option 1 · Have the Owner Verify for You Live</span>
              </div>
              {pendingReq ? (
                <div className="space-y-2">
                  <p className="text-xs text-zinc-600 dark:text-zinc-300">
                    Waiting for <span className="font-mono">{BOOTSTRAPPED_ADMIN_EMAIL}</span> to click{' '}
                    <span className="font-semibold">Verify for them</span> in Admin Panel → Roles.
                  </p>
                  <div className="flex items-center justify-between rounded-lg bg-white dark:bg-[#0D1017] border border-emerald-500/30 px-3 py-2">
                    <span className="text-[11px] text-zinc-500">Pairing Code</span>
                    <span className="font-mono text-base font-bold tracking-widest text-emerald-600 dark:text-emerald-400">
                      {pendingReq.pairingCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingReq(null)}
                    className="text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 underline"
                  >
                    Cancel request
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    No Google sign-in required. Once the Owner verifies you, your {roleLabel} panel unlocks automatically every time until the Owner unverifies you.
                  </p>
                  <button
                    type="button"
                    disabled={requestBusy}
                    onClick={() => void handleRequestOwnerVerify()}
                    className="w-full h-9 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors"
                  >
                    {requestBusy ? 'Sending request...' : 'Ask Owner to Verify for Me'}
                  </button>
                </>
              )}
            </div>

            {/* Staff Verification Code */}
            <form
              onSubmit={handleRedeemCode}
              className="rounded-xl bg-[#FAFAFA] dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                <KeyRound className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>Option 2 · Enter Staff Verification Code</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="ADMX-XXXX-XXXX-XXXX"
                  className="flex-1 h-9 px-3 rounded-lg text-xs font-mono bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={codeBusy || !codeInput.trim()}
                  className="h-9 px-3.5 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0"
                >
                  {codeBusy ? 'Checking...' : 'Verify'}
                </button>
              </div>
            </form>

            <div className="relative py-1">
              <div className="border-t border-zinc-200 dark:border-zinc-800" />
              <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white dark:bg-[#11141B] px-2 text-[10px] uppercase tracking-wider text-zinc-400">
                or Google Sign-In
              </span>
            </div>
          </div>
        )}

        {/* Google Sign-In Verification */}
        <div className="space-y-2">
          <button
            type="button"
            disabled={signingIn}
            onClick={onGoogleVerify}
            className={`w-full h-10 px-4 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${
              isOwner
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700'
            }`}
          >
            {signingIn ? 'Verifying...' : `Verify ${email} with Google`}
          </button>

          {!isOwner && onOwnerSponsorOnDevice && (
            <button
              type="button"
              disabled={signingIn}
              onClick={onOwnerSponsorOnDevice}
              className="w-full h-9 px-3 rounded-lg text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Owner here? Verify for this user with Owner Google on this device</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
