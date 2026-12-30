import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  FileWarning,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CopyStrikeEnforcementMode,
  CopyStrikeRecord,
  CopyStrikeTask,
  CopyStrikeViolationType,
  UserRecord,
} from '../types';
import {
  COPY_STRIKE_PRESETS,
  DEFAULT_COPY_STRIKE_TASKS,
  isOwnerEmail,
  isStandaloneAdminEmail,
  normalizeEmail,
} from '../lib/adamxService';

interface CopyStrikesAdminSectionProps {
  strikes: CopyStrikeRecord[];
  users: UserRecord[];
  isAdmin: boolean;
  isOwner?: boolean;
  prefillEmail?: string;
  onClearPrefill?: () => void;
  onIssueStrike: (params: {
    email: string;
    displayName?: string;
    violationType: CopyStrikeViolationType;
    reason: string;
    leakLocation: string;
    adminNotes: string;
    enforcementMode: CopyStrikeEnforcementMode;
    requiredTasks: CopyStrikeTask[];
  }) => Promise<void>;
  onReviewStrike: (params: {
    strike: CopyStrikeRecord;
    decision: 'approve' | 'request_revision' | 'escalate_ban';
    adminFeedback: string;
  }) => Promise<void>;
  onDeleteStrike: (strike: CopyStrikeRecord) => Promise<void>;
  onToast: (kind: 'ok' | 'err', text: string) => void;
}

type StrikeFilter = 'all' | 'pending_review' | 'active' | 'revision_requested' | 'resolved';

function formatShortDate(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function CopyStrikesAdminSection({
  strikes,
  users,
  isAdmin,
  isOwner = false,
  prefillEmail = '',
  onClearPrefill,
  onIssueStrike,
  onReviewStrike,
  onDeleteStrike,
  onToast,
}: CopyStrikesAdminSectionProps) {
  const [targetEmail, setTargetEmail] = useState(prefillEmail);
  const [violationType, setViolationType] =
    useState<CopyStrikeViolationType>('about_blank_script');
  const [reason, setReason] = useState(COPY_STRIKE_PRESETS[0].defaultReason);
  const [leakLocation, setLeakLocation] = useState(
    COPY_STRIKE_PRESETS[0].defaultLeakLocation
  );
  const [adminNotes, setAdminNotes] = useState('');
  const [enforcementMode, setEnforcementMode] =
    useState<CopyStrikeEnforcementMode>('lockout');
  const [tasks, setTasks] = useState<CopyStrikeTask[]>(() =>
    DEFAULT_COPY_STRIKE_TASKS.map((t) => ({ ...t }))
  );
  const [newTaskLabel, setNewTaskLabel] = useState('');
  const [issuing, setIssuing] = useState(false);

  const [filter, setFilter] = useState<StrikeFilter>('all');
  const [query, setQuery] = useState('');
  const [feedbackByKey, setFeedbackByKey] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (prefillEmail) {
      setTargetEmail(prefillEmail);
      onClearPrefill?.();
    }
  }, [prefillEmail, onClearPrefill]);

  const strikeableUsers = useMemo(() => {
    return users
      .filter((u) => {
        const em = normalizeEmail(u.email);
        if (!em || isOwnerEmail(em)) {
          return false;
        }
        const targetIsAdmin = u.role === 'admin' || isStandaloneAdminEmail(em);
        if (targetIsAdmin && !isOwner) return false;
        return true;
      })
      .sort((a, b) => a.email.localeCompare(b.email));
  }, [users, isOwner]);

  const counts = useMemo(() => {
    let active = 0;
    let pending = 0;
    let revision = 0;
    let resolved = 0;
    for (const s of strikes) {
      if (s.status === 'active') active++;
      else if (s.status === 'pending_review') pending++;
      else if (s.status === 'revision_requested') revision++;
      else if (s.status === 'resolved') resolved++;
    }
    return { active, pending, revision, resolved };
  }, [strikes]);

  const filteredStrikes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return strikes
      .filter((s) => {
        if (filter !== 'all' && s.status !== filter) return false;
        if (!q) return true;
        return (
          s.email.toLowerCase().includes(q) ||
          s.displayName.toLowerCase().includes(q) ||
          s.reason.toLowerCase().includes(q) ||
          s.leakLocation.toLowerCase().includes(q) ||
          s.deletionProof.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const rank = (st: CopyStrikeRecord['status']) =>
          st === 'pending_review'
            ? 0
            : st === 'active'
              ? 1
              : st === 'revision_requested'
                ? 2
                : 3;
        const diff = rank(a.status) - rank(b.status);
        if (diff !== 0) return diff;
        return b.updatedAt - a.updatedAt;
      });
  }, [strikes, filter, query]);

  const applyPreset = (id: CopyStrikeViolationType) => {
    setViolationType(id);
    const preset = COPY_STRIKE_PRESETS.find((p) => p.id === id);
    if (preset) {
      setReason(preset.defaultReason);
      setLeakLocation(preset.defaultLeakLocation);
    }
  };

  const handleAddTask = () => {
    const label = newTaskLabel.trim().slice(0, 200);
    if (!label || tasks.length >= 8) return;
    const id = `custom_${Date.now().toString(36)}`.slice(0, 32);
    setTasks((prev) => [...prev, { id, label, required: true }]);
    setNewTaskLabel('');
  };

  const handleRemoveTask = (id: string) => {
    if (tasks.length <= 1) return;
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleResetTasks = () => {
    setTasks(DEFAULT_COPY_STRIKE_TASKS.map((t) => ({ ...t })));
  };

  const handleSubmitStrike = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedEmail = normalizeEmail(targetEmail);
    if (!cleanedEmail || !cleanedEmail.includes('@')) {
      onToast('err', 'Enter a valid email address to issue a strike.');
      return;
    }
    if (isOwnerEmail(cleanedEmail)) {
      onToast('err', 'Cannot issue a copying strike to an Owner account.');
      return;
    }
    const matchedUser = users.find((u) => normalizeEmail(u.email) === cleanedEmail);
    if (
      !isOwner &&
      (isStandaloneAdminEmail(cleanedEmail) || matchedUser?.role === 'admin')
    ) {
      onToast('err', 'Only Owners can issue a copying strike to an Admin account.');
      return;
    }
    if (reason.trim().length < 3) {
      onToast('err', 'Please write a clear violation reason.');
      return;
    }
    setIssuing(true);
    try {
      await onIssueStrike({
        email: cleanedEmail,
        displayName: matchedUser?.displayName,
        violationType,
        reason: reason.trim(),
        leakLocation: leakLocation.trim(),
        adminNotes: adminNotes.trim(),
        enforcementMode,
        requiredTasks: tasks,
      });
      onToast('ok', `Issued Terms of Copying strike to ${cleanedEmail}`);
      setTargetEmail('');
      setAdminNotes('');
    } catch (err) {
      onToast(
        'err',
        err instanceof Error ? err.message : 'Failed to issue copying strike.'
      );
    } finally {
      setIssuing(false);
    }
  };

  const handleReview = async (
    strike: CopyStrikeRecord,
    decision: 'approve' | 'request_revision' | 'escalate_ban'
  ) => {
    const feedback = (feedbackByKey[strike.emailKey] || '').trim();
    setBusyKey(strike.emailKey);
    try {
      await onReviewStrike({ strike, decision, adminFeedback: feedback });
      setFeedbackByKey((prev) => ({ ...prev, [strike.emailKey]: '' }));
      onToast(
        'ok',
        decision === 'approve'
          ? `Approved takedown & lifted strike for ${strike.email}`
          : decision === 'request_revision'
            ? `Sent revision request to ${strike.email}`
            : `Escalated ${strike.email} to a full ban`
      );
    } catch (err) {
      onToast(
        'err',
        err instanceof Error ? err.message : 'Failed to update copying strike.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (strike: CopyStrikeRecord) => {
    setBusyKey(strike.emailKey);
    try {
      await onDeleteStrike(strike);
      onToast('ok', `Deleted strike record for ${strike.email}`);
    } catch (err) {
      onToast(
        'err',
        err instanceof Error ? err.message : 'Failed to delete strike record.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact 4-Metric Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 px-4 py-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Waiting for Review
          </div>
          <div className="font-display text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
            {counts.pending}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 px-4 py-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Active Strikes
          </div>
          <div className="font-display text-xl font-bold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
            {counts.active}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 px-4 py-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Revision Requested
          </div>
          <div className="font-display text-xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100 mt-0.5">
            {counts.revision}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 px-4 py-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Resolved / Lifted
          </div>
          <div className="font-display text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
            {counts.resolved}
          </div>
        </div>
      </div>

      {/* Issue Terms of Copying Strike Composer */}
      <form
        onSubmit={handleSubmitStrike}
        className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800/80">
          <div className="flex items-center gap-2.5">
            <FileWarning className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Issue Terms of Copying Strike
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Enforce script deletion and takedown steps when someone shares the{' '}
                <code className="font-mono text-[11px]">about:blank</code> link or
                script without permission.
              </p>
            </div>
          </div>

          {/* Enforcement Mode Segmented Toggle */}
          <div className="inline-flex items-center rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5 bg-zinc-50 dark:bg-zinc-900/60">
            <button
              type="button"
              onClick={() => setEnforcementMode('lockout')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                enforcementMode === 'lockout'
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              Full Lockout
            </button>
            <button
              type="button"
              onClick={() => setEnforcementMode('warning')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                enforcementMode === 'warning'
                  ? 'bg-amber-600 text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              Warning Banner
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Target Email + User Quick Select */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Target User Email
            </label>
            <input
              type="email"
              required
              value={targetEmail}
              onChange={(e) => setTargetEmail(e.target.value)}
              placeholder="student@bsd48.org"
              list="copy-strike-user-emails"
              className="w-full h-9 px-3 rounded-lg text-sm font-mono bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
            />
            <datalist id="copy-strike-user-emails">
              {strikeableUsers.map((u) => (
                <option key={u.uid} value={u.email}>
                  {u.displayName}
                </option>
              ))}
            </datalist>
            {strikeableUsers.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setTargetEmail(e.target.value);
                }}
                className="w-full h-8 px-2.5 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300"
              >
                <option value="">Quick-pick from registered users...</option>
                {strikeableUsers.map((u) => (
                  <option key={u.uid} value={u.email}>
                    {u.displayName} ({u.email})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Violation Type Preset */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Violation Type
            </label>
            <select
              value={violationType}
              onChange={(e) =>
                applyPreset(e.target.value as CopyStrikeViolationType)
              }
              className="w-full h-9 px-3 rounded-lg text-sm bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
            >
              {COPY_STRIKE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              maxLength={200}
              value={leakLocation}
              onChange={(e) => setLeakLocation(e.target.value)}
              placeholder="Where was it shared? (e.g., Google Doc, Discord, friend's Chromebook)"
              className="w-full h-8 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              Violation Reason (Shown to User)
            </label>
            <textarea
              rows={2}
              required
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              Custom Admin Instructions / Evidence (Optional)
            </label>
            <textarea
              rows={2}
              maxLength={600}
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              placeholder="Example: Delete the copied Google Doc named 'adamx launcher' and show proof in your response."
              className="w-full rounded-lg px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-rose-500"
            />
          </div>
        </div>

        {/* Editable Required Takedown Checklist */}
        <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Required Takedown Checklist ({tasks.length}/8)
            </span>
            <button
              type="button"
              onClick={handleResetTasks}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset defaults</span>
            </button>
          </div>

          <div className="space-y-1.5">
            {tasks.map((task, idx) => (
              <div
                key={task.id}
                className="flex items-center gap-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 px-2.5 py-1.5"
              >
                <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-4 shrink-0">
                  {idx + 1}.
                </span>
                <input
                  type="text"
                  maxLength={200}
                  value={task.label}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTasks((prev) =>
                      prev.map((t) =>
                        t.id === task.id ? { ...t, label: val } : t
                      )
                    );
                  }}
                  className="flex-1 min-w-0 bg-transparent text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setTasks((prev) =>
                      prev.map((t) =>
                        t.id === task.id ? { ...t, required: !t.required } : t
                      )
                    )
                  }
                  className={`px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    task.required
                      ? 'text-rose-600 dark:text-rose-400 bg-rose-500/10'
                      : 'text-zinc-500 bg-zinc-200/60 dark:bg-zinc-800'
                  }`}
                >
                  {task.required ? 'Required' : 'Optional'}
                </button>
                {tasks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveTask(task.id)}
                    aria-label="Remove task"
                    className="p-1 rounded text-zinc-400 hover:text-rose-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {tasks.length < 8 && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                maxLength={200}
                value={newTaskLabel}
                onChange={(e) => setNewTaskLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTask();
                  }
                }}
                placeholder="Add custom task (e.g., Empty Google Drive trash and delete bookmark)..."
                className="flex-1 h-8 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={handleAddTask}
                disabled={!newTaskLabel.trim()}
                className="inline-flex items-center gap-1 px-3 h-8 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Task</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {enforcementMode === 'lockout'
              ? 'Full Lockout blocks Browser, Games, Apps, and Chat live until you approve their takedown.'
              : 'Warning Banner alerts the user and links to the takedown checklist without locking access.'}
          </p>
          <button
            type="submit"
            disabled={issuing}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 bg-rose-600 hover:bg-rose-500 disabled:opacity-55 text-white transition-colors"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{issuing ? 'Issuing Strike...' : 'Issue Copying Strike'}</span>
          </button>
        </div>
      </form>

      {/* Strikes Queue & Proof Review */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search strikes by email, reason, or proof..."
              className="w-full h-9 pl-9 pr-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pending_review', label: `Review (${counts.pending})` },
                { id: 'active', label: `Active (${counts.active})` },
                { id: 'revision_requested', label: `Revision (${counts.revision})` },
                { id: 'resolved', label: `Resolved (${counts.resolved})` },
              ] as Array<{ id: StrikeFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  filter === tab.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredStrikes.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 py-10 px-6 text-center">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              No copying strikes in this view.
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Use the form above to issue a Terms of Copying strike whenever someone
              shares the about:blank script without permission.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredStrikes.map((strike) => {
              const isBusy = busyKey === strike.emailKey;
              const isOpen = strike.status !== 'resolved';
              const presetLabel =
                COPY_STRIKE_PRESETS.find((p) => p.id === strike.violationType)
                  ?.label || 'Terms of Copying Violation';

              const statusColor =
                strike.status === 'pending_review'
                  ? 'text-amber-600 dark:text-amber-400'
                  : strike.status === 'active'
                    ? 'text-rose-600 dark:text-rose-400'
                    : strike.status === 'revision_requested'
                      ? 'text-orange-600 dark:text-orange-400'
                      : 'text-emerald-600 dark:text-emerald-400';

              const statusText =
                strike.status === 'pending_review'
                  ? 'Proof Submitted · Needs Verification'
                  : strike.status === 'active'
                    ? 'Active · Waiting on User'
                    : strike.status === 'revision_requested'
                      ? 'Revision Requested'
                      : 'Resolved · Access Restored';

              return (
                <div
                  key={strike.emailKey}
                  className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 space-y-4"
                >
                  {/* Header row */}
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800/80">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
                          {strike.displayName}
                        </span>
                        <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                          {strike.email}
                        </span>
                        <span className="text-zinc-300 dark:text-zinc-700">·</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                          Strike #{strike.strikeCount}
                        </span>
                        <span className="text-zinc-300 dark:text-zinc-700">·</span>
                        <span className="text-xs text-zinc-500 dark:text-zinc-400">
                          {strike.enforcementMode === 'lockout'
                            ? 'Full Lockout'
                            : 'Warning Banner'}
                        </span>
                      </div>
                      <div className="text-xs mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className={`font-semibold ${statusColor}`}>
                          {statusText}
                        </span>
                        <span className="text-zinc-400">·</span>
                        <span className="text-zinc-500 dark:text-zinc-400">
                          Issued by {strike.issuedByEmail || 'Admin'} ·{' '}
                          <span className="tabular-nums">
                            {formatShortDate(strike.updatedAt || strike.createdAt)}
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {!isOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setTargetEmail(strike.email);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                        >
                          Issue New Strike
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(strike)}
                          aria-label={`Delete strike for ${strike.email}`}
                          title="Delete strike record"
                          className="p-1.5 rounded-md text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-45"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Violation Details + Checklist Progress */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                    <div className="space-y-2">
                      <div className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {presetLabel}
                      </div>
                      <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                        {strike.reason}
                      </p>
                      {strike.leakLocation && (
                        <div className="text-zinc-500 dark:text-zinc-400">
                          Source:{' '}
                          <span className="text-zinc-800 dark:text-zinc-200">
                            {strike.leakLocation}
                          </span>
                        </div>
                      )}
                      {strike.adminNotes && (
                        <div className="text-zinc-500 dark:text-zinc-400">
                          Admin Note:{' '}
                          <span className="text-zinc-800 dark:text-zinc-200">
                            {strike.adminNotes}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="font-semibold text-zinc-800 dark:text-zinc-200 flex items-center justify-between">
                        <span>Takedown Checklist</span>
                        <span className="font-mono tabular-nums text-zinc-500">
                          {strike.completedTaskIds.length} / {strike.requiredTasks.length}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {strike.requiredTasks.map((t) => {
                          const done = strike.completedTaskIds.includes(t.id);
                          return (
                            <div
                              key={t.id}
                              className="flex items-start gap-2 text-xs text-zinc-600 dark:text-zinc-400"
                            >
                              <span
                                className={`mt-0.5 h-4 w-4 rounded flex items-center justify-center shrink-0 ${
                                  done
                                    ? 'bg-emerald-600 text-white'
                                    : 'border border-zinc-300 dark:border-zinc-700'
                                }`}
                              >
                                {done && <Check className="h-3 w-3 stroke-[2.5]" />}
                              </span>
                              <span
                                className={
                                  done
                                    ? 'text-zinc-800 dark:text-zinc-200'
                                    : 'text-zinc-500 dark:text-zinc-400'
                                }
                              >
                                {t.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Submitted User Proof Block */}
                  {strike.submittedAt > 0 && (
                    <div className="rounded-xl bg-amber-50/60 dark:bg-amber-500/8 border border-amber-200 dark:border-amber-500/30 p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-amber-900 dark:text-amber-200">
                          User Deletion Proof Submission
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-amber-700 dark:text-amber-300">
                          Submitted {formatShortDate(strike.submittedAt)}
                        </span>
                      </div>
                      <p className="text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap leading-relaxed">
                        {strike.deletionProof}
                      </p>
                      {strike.sharedWithNote && (
                        <div className="text-zinc-600 dark:text-zinc-300">
                          <span className="font-medium">Shared with: </span>
                          {strike.sharedWithNote}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                        <span>Agreed to Terms: {strike.agreedToTerms ? 'Yes' : 'No'}</span>
                        <span>Pledge: {strike.pledgeText || '—'}</span>
                      </div>
                    </div>
                  )}

                  {/* Admin Feedback / Resolution Banner */}
                  {strike.adminFeedback && (
                    <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 px-3.5 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {strike.status === 'resolved'
                          ? `Resolved by ${strike.resolvedByEmail || 'Admin'}: `
                          : 'Latest Admin Feedback: '}
                      </span>
                      {strike.adminFeedback}
                    </div>
                  )}

                  {/* Review Actions (when strike is open) */}
                  {isOpen && (
                    <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                      <input
                        type="text"
                        maxLength={500}
                        value={feedbackByKey[strike.emailKey] || ''}
                        onChange={(e) =>
                          setFeedbackByKey((prev) => ({
                            ...prev,
                            [strike.emailKey]: e.target.value,
                          }))
                        }
                        placeholder="Optional note (reason for revision, approval note, or ban escalation reason)..."
                        className="flex-1 h-9 px-3 rounded-lg text-xs bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReview(strike, 'approve')}
                          className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Approve &amp; Lift</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleReview(strike, 'request_revision')
                          }
                          className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-300 disabled:opacity-50"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Request Proof</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleReview(strike, 'escalate_ban')
                          }
                          className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/30 text-rose-700 dark:text-rose-300 disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>Full Ban</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
