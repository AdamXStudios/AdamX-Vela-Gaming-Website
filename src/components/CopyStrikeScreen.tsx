import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FileWarning,
  LogOut,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { CopyStrikeRecord } from '../types';
import {
  COPY_STRIKE_PLEDGE_PHRASE,
  COPY_STRIKE_PRESETS,
} from '../lib/adamxService';

interface CopyStrikeScreenProps {
  strike: CopyStrikeRecord;
  userEmail: string;
  checkingStatus: boolean;
  onCheckStatus: () => void;
  onSubmitProof: (params: {
    completedTaskIds: string[];
    deletionProof: string;
    sharedWithNote: string;
    pledgeText: string;
    agreedToTerms: boolean;
  }) => Promise<void>;
  onSignOut: () => void;
  onDismissWarning?: () => void;
}

function formatDateTime(ms: number): string {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function CopyStrikeScreen({
  strike,
  userEmail,
  checkingStatus,
  onCheckStatus,
  onSubmitProof,
  onSignOut,
  onDismissWarning,
}: CopyStrikeScreenProps) {
  const [completedIds, setCompletedIds] = useState<string[]>(() =>
    strike.completedTaskIds.length > 0 ? strike.completedTaskIds : []
  );
  const [deletionProof, setDeletionProof] = useState(strike.deletionProof || '');
  const [sharedWithNote, setSharedWithNote] = useState(strike.sharedWithNote || '');
  const [agreedToTerms, setAgreedToTerms] = useState(Boolean(strike.agreedToTerms));
  const [pledgeText, setPledgeText] = useState(strike.pledgeText || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPendingReview = strike.status === 'pending_review';
  const isRevisionRequested = strike.status === 'revision_requested';
  const isWarningMode = strike.enforcementMode === 'warning';

  const violationLabel = useMemo(() => {
    const preset = COPY_STRIKE_PRESETS.find((p) => p.id === strike.violationType);
    return preset ? preset.label : 'Terms of Copying Violation';
  }, [strike.violationType]);

  const requiredTasks = strike.requiredTasks;
  const requiredCount = requiredTasks.filter((t) => t.required).length;
  const completedRequiredCount = requiredTasks.filter(
    (t) => t.required && completedIds.includes(t.id)
  ).length;
  const allRequiredDone = completedRequiredCount >= requiredCount;
  const pledgeMatches =
    pledgeText.trim().toUpperCase() === COPY_STRIKE_PLEDGE_PHRASE;
  const proofLongEnough = deletionProof.trim().length >= 10;

  const canSubmit =
    !submitting &&
    allRequiredDone &&
    proofLongEnough &&
    agreedToTerms &&
    pledgeMatches;

  const toggleTask = (taskId: string) => {
    if (isPendingReview) return;
    setCompletedIds((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId]
    );
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!allRequiredDone) {
      setError('Complete every required takedown step in the checklist first.');
      return;
    }
    if (!proofLongEnough) {
      setError('Please describe where and how you deleted the script (at least 10 characters).');
      return;
    }
    if (!agreedToTerms) {
      setError('You must agree to the adamx Terms of Copying.');
      return;
    }
    if (!pledgeMatches) {
      setError(`Type "${COPY_STRIKE_PLEDGE_PHRASE}" exactly to confirm.`);
      return;
    }

    setSubmitting(true);
    try {
      await onSubmitProof({
        completedTaskIds: completedIds,
        deletionProof: deletionProof.trim(),
        sharedWithNote: sharedWithNote.trim(),
        pledgeText: pledgeText.trim(),
        agreedToTerms: true,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to submit takedown proof.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-y-auto bg-[#FAFAFA] dark:bg-[#0A0C10] text-zinc-900 dark:text-zinc-100 flex items-start justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-2xl space-y-5">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
              <FileWarning className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-medium text-rose-600 dark:text-rose-400">
                adamx Terms of Copying · Strike{' '}
                <span className="font-mono tabular-nums">#{strike.strikeCount}</span>
                {isWarningMode ? ' · Warning Notice' : ' · Access Locked'}
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                {isPendingReview
                  ? 'Takedown Proof Under Review'
                  : isRevisionRequested
                    ? 'More Takedown Proof Required'
                    : 'Terms of Copying Strike'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isWarningMode && onDismissWarning && (
              <button
                type="button"
                onClick={onDismissWarning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900"
              >
                <X className="h-3.5 w-3.5" />
                <span>Close Notice</span>
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Strike Details Summary */}
        <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800/80 text-xs">
            <div className="text-zinc-500 dark:text-zinc-400">
              Account:{' '}
              <span className="font-mono text-zinc-800 dark:text-zinc-200">
                {userEmail}
              </span>
            </div>
            <div
              className={`font-semibold ${
                isPendingReview
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : isRevisionRequested
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {isPendingReview
                ? 'Submitted · Waiting for Admin'
                : isRevisionRequested
                  ? 'Revision Requested'
                  : 'Action Required'}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              {violationLabel}
            </div>
            <p className="text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed">
              {strike.reason}
            </p>
          </div>

          {(strike.leakLocation || strike.adminNotes) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {strike.leakLocation && (
                <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Reported Location / Source
                  </div>
                  <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 mt-0.5">
                    {strike.leakLocation}
                  </div>
                </div>
              )}
              {strike.adminNotes && (
                <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Admin Instructions
                  </div>
                  <div className="text-xs text-zinc-800 dark:text-zinc-200 mt-0.5 whitespace-pre-wrap">
                    {strike.adminNotes}
                  </div>
                </div>
              )}
            </div>
          )}

          {isRevisionRequested && strike.adminFeedback && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/35 p-3.5 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-xs">
                <div className="font-semibold text-amber-900 dark:text-amber-200">
                  Admin Feedback — Please Fix Before Approval
                </div>
                <p className="text-amber-800 dark:text-amber-300/90 leading-relaxed">
                  {strike.adminFeedback}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Pending Review State vs Interactive Takedown Checklist */}
        {isPendingReview ? (
          <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
                  Waiting for Admin Verification
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                  Your deletion confirmation has been sent to the adamx admin team.
                  This page checks automatically and will unlock adamx the moment
                  an admin approves your takedown.
                </p>
                {strike.submittedAt > 0 && (
                  <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1.5">
                    Submitted {formatDateTime(strike.submittedAt)}
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 p-4 space-y-3 text-xs">
              <div className="font-semibold text-zinc-800 dark:text-zinc-200">
                Your Submitted Takedown Proof
              </div>
              <p className="text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap leading-relaxed">
                {strike.deletionProof}
              </p>
              {strike.sharedWithNote && (
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    Shared with:{' '}
                  </span>
                  <span className="text-zinc-800 dark:text-zinc-200">
                    {strike.sharedWithNote}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-emerald-700 dark:text-emerald-400 font-medium">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span className="tabular-nums">
                    {strike.completedTaskIds.length} / {requiredTasks.length} steps confirmed
                  </span>
                </span>
                <span className="font-mono text-[11px]">
                  Pledge: {strike.pledgeText || COPY_STRIKE_PLEDGE_PHRASE}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={onCheckStatus}
                disabled={checkingStatus}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`}
                />
                <span>{checkingStatus ? 'Checking...' : 'Check Review Status'}</span>
              </button>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Auto-refreshes live once approved
              </span>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 sm:p-6 space-y-5"
          >
            {/* Checklist */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    Required Takedown Steps
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Complete every required step below before submitting for review.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums font-semibold text-zinc-700 dark:text-zinc-300 whitespace-nowrap shrink-0">
                  {completedRequiredCount} / {requiredCount} required
                </span>
              </div>

              <div className="space-y-2">
                {requiredTasks.map((task) => {
                  const checked = completedIds.includes(task.id);
                  return (
                    <button
                      key={task.id}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => toggleTask(task.id)}
                      className={`w-full text-left rounded-xl border px-3.5 py-3 flex items-start gap-3 transition-colors ${
                        checked
                          ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-500/40'
                          : 'bg-zinc-50/80 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      <span
                        className={`mt-0.5 h-5 w-5 rounded-md flex items-center justify-center border shrink-0 transition-colors ${
                          checked
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white dark:bg-[#11141B] border-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div
                          className={`text-xs sm:text-sm leading-snug ${
                            checked
                              ? 'text-zinc-900 dark:text-zinc-100 font-medium'
                              : 'text-zinc-700 dark:text-zinc-300'
                          }`}
                        >
                          {task.label}
                        </div>
                        {!task.required && (
                          <div className="text-[11px] text-zinc-500 mt-0.5">
                            Optional
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Written Proof */}
            <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
              <div>
                <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1">
                  Where and how did you delete the script / link?{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={deletionProof}
                  onChange={(e) => {
                    setDeletionProof(e.target.value);
                    setError(null);
                  }}
                  placeholder="Example: I deleted the about:blank HTML file from my Google Drive and trash, removed the bookmarklet, and deleted the message I sent in chat."
                  className="w-full rounded-xl px-3.5 py-2.5 text-sm bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
                <div className="flex justify-between text-[11px] text-zinc-500 mt-1 tabular-nums">
                  <span>
                    {proofLongEnough
                      ? 'Details look complete'
                      : 'At least 10 characters required'}
                  </span>
                  <span>{deletionProof.trim().length} / 1000</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1">
                  Who else received the script (if anyone)?
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={sharedWithNote}
                  onChange={(e) => setSharedWithNote(e.target.value)}
                  placeholder="Names or emails of anyone you shared it with (and confirm you told them to delete it)"
                  className="w-full h-10 rounded-xl px-3.5 text-sm bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {/* Terms of Copying Agreement & Typed Pledge */}
            <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={agreedToTerms}
                  onChange={(e) => {
                    setAgreedToTerms(e.target.checked);
                    setError(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  I agree to the{' '}
                  <strong className="text-zinc-900 dark:text-zinc-100">
                    adamx Terms of Copying
                  </strong>
                  : I will never copy, leak, or share the{' '}
                  <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800">
                    about:blank
                  </code>{' '}
                  script, cloak links, bookmarklets, or private URLs without
                  direct permission from the Owner. I understand repeat
                  violations can lead to a permanent ban.
                </span>
              </label>

              <div>
                <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1">
                  Type{' '}
                  <span className="font-mono text-rose-600 dark:text-rose-400">
                    {COPY_STRIKE_PLEDGE_PHRASE}
                  </span>{' '}
                  to confirm:
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={pledgeText}
                  onChange={(e) => {
                    setPledgeText(e.target.value);
                    setError(null);
                  }}
                  placeholder={COPY_STRIKE_PLEDGE_PHRASE}
                  className="w-full h-10 rounded-xl px-3.5 text-sm font-mono bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-300 dark:border-rose-500/35 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>An admin must verify your proof before access is restored.</span>
              </div>
              <button
                type="submit"
                disabled={!canSubmit}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-white transition-colors"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {submitting
                    ? 'Submitting Proof...'
                    : 'Submit Takedown Proof for Review'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
