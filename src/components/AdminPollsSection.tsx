import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  Lock,
  MessageSquareText,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { AdminPollResult, LivePoll, UserRecord } from '../types';
import { emailToKey, formatRelativeTime } from '../lib/adamxService';
import {
  deleteLivePoll,
  fetchAdminPollResults,
  formatPollCountdown,
  updateLivePoll,
} from '../lib/pollsService';
import { PollComposer } from './PollComposer';

interface AdminPollsSectionProps {
  livePolls: LivePoll[];
  users: UserRecord[];
  actorName: string;
  onPollMutated?: (poll: LivePoll) => void;
  onPollDeleted?: (pollId: string) => void;
  onToast?: (kind: 'ok' | 'err', text: string) => void;
}

function csvEscape(value: string): string {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function AdminPollsSection({
  livePolls,
  users,
  actorName,
  onPollMutated,
  onPollDeleted,
  onToast,
}: AdminPollsSectionProps) {
  const [results, setResults] = useState<AdminPollResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedPollId, setSelectedPollId] = useState<string>('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [pollSearch, setPollSearch] = useState('');
  const [optionFilter, setOptionFilter] = useState<string>('all');
  const [feedbackSearch, setFeedbackSearch] = useState('');
  const [onlyWithFeedback, setOnlyWithFeedback] = useState(false);
  const [busyPollId, setBusyPollId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const userByKey = useMemo(() => {
    const map = new Map<string, UserRecord>();
    for (const u of users) {
      map.set(u.uid, u);
      if (u.email) map.set(emailToKey(u.email), u);
    }
    return map;
  }, [users]);

  const loadResults = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    try {
      const { results: nextResults } = await fetchAdminPollResults(forceRefresh);
      setResults(nextResults);
      setErrorMsg(null);
      setSelectedPollId((prev) => {
        if (prev && nextResults.some((r) => r.id === prev)) return prev;
        return nextResults[0]?.id || '';
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load detailed poll results.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Re-fetch live admin poll results whenever the real-time SSE polls list updates
  const sseSignature = useMemo(
    () =>
      livePolls
        .map(
          (p) =>
            `${p.id}:${p.totalVotes}:${p.feedbackCount}:${p.status}:${p.pinned}:${p.updatedAt}`
        )
        .join('|'),
    [livePolls]
  );

  useEffect(() => {
    void loadResults(false);
  }, [loadResults, sseSignature]);

  const summary = useMemo(() => {
    let open = 0;
    let closed = 0;
    let totalVotes = 0;
    let totalFeedback = 0;
    for (const p of results) {
      if (p.effectiveStatus === 'open') open += 1;
      else closed += 1;
      totalVotes += p.totalVotes;
      totalFeedback += p.votes.filter((v) => v.responses.length > 0).length;
    }
    return { open, closed, totalVotes, totalFeedback };
  }, [results]);

  const filteredPolls = useMemo(() => {
    const q = pollSearch.trim().toLowerCase();
    return results
      .filter((p) =>
        statusFilter === 'all' ? true : p.effectiveStatus === statusFilter
      )
      .filter((p) => {
        if (!q) return true;
        return (
          p.question.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.options.some((o) => o.label.toLowerCase().includes(q))
        );
      });
  }, [results, statusFilter, pollSearch]);

  const selectedPoll = useMemo(
    () => results.find((p) => p.id === selectedPollId) || filteredPolls[0] || null,
    [results, selectedPollId, filteredPolls]
  );

  // Reset per-poll detail filters when switching polls
  useEffect(() => {
    setOptionFilter('all');
    setFeedbackSearch('');
    setOnlyWithFeedback(false);
    setConfirmDeleteId(null);
  }, [selectedPoll?.id]);

  const filteredVotes = useMemo(() => {
    if (!selectedPoll) return [];
    const q = feedbackSearch.trim().toLowerCase();
    return selectedPoll.votes
      .filter((v) => (optionFilter === 'all' ? true : v.optionId === optionFilter))
      .filter((v) => (onlyWithFeedback ? v.responses.length > 0 : true))
      .filter((v) => {
        if (!q) return true;
        const matchedUser = userByKey.get(v.voterKey);
        const name = (matchedUser?.displayName || v.voterName || v.voterKey).toLowerCase();
        const email = (matchedUser?.email || '').toLowerCase();
        const inAnswers = v.responses.some(
          (r) =>
            r.answer.toLowerCase().includes(q) ||
            r.prompt.toLowerCase().includes(q)
        );
        return (
          name.includes(q) ||
          email.includes(q) ||
          v.optionLabel.toLowerCase().includes(q) ||
          inAnswers
        );
      });
  }, [selectedPoll, optionFilter, onlyWithFeedback, feedbackSearch, userByKey]);

  const feedbackResponsesOnly = useMemo(
    () => filteredVotes.filter((v) => v.responses.length > 0),
    [filteredVotes]
  );

  const handleTogglePin = async (poll: AdminPollResult) => {
    setBusyPollId(poll.id);
    try {
      const updated = await updateLivePoll(poll.id, { pinned: !poll.pinned });
      onPollMutated?.(updated);
      onToast?.('ok', updated.pinned ? 'Poll pinned to top' : 'Poll unpinned');
      await loadResults(false);
    } catch (err) {
      onToast?.('err', err instanceof Error ? err.message : 'Failed to update poll');
    } finally {
      setBusyPollId(null);
    }
  };

  const handleToggleStatus = async (poll: AdminPollResult) => {
    setBusyPollId(poll.id);
    try {
      const nextStatus = poll.effectiveStatus === 'open' ? 'closed' : 'open';
      const updated = await updateLivePoll(poll.id, {
        status: nextStatus,
        ...(nextStatus === 'open' && poll.closesAt > 0 && poll.closesAt <= Date.now()
          ? { closesAt: 0 }
          : {}),
      });
      onPollMutated?.(updated);
      onToast?.('ok', nextStatus === 'closed' ? 'Poll closed' : 'Poll reopened');
      await loadResults(false);
    } catch (err) {
      onToast?.('err', err instanceof Error ? err.message : 'Failed to update poll');
    } finally {
      setBusyPollId(null);
    }
  };

  const handleDeletePoll = async (pollId: string) => {
    setBusyPollId(pollId);
    try {
      await deleteLivePoll(pollId);
      onPollDeleted?.(pollId);
      setResults((prev) => prev.filter((p) => p.id !== pollId));
      setConfirmDeleteId(null);
      onToast?.('ok', 'Poll and responses deleted');
    } catch (err) {
      onToast?.('err', err instanceof Error ? err.message : 'Failed to delete poll');
    } finally {
      setBusyPollId(null);
    }
  };

  const handleExportCsv = (poll: AdminPollResult) => {
    const fuCols = poll.followUpQuestions || [];
    const headers = [
      'Voter Name',
      'Email',
      'Choice',
      'Submitted At',
      ...fuCols.map((q) => q.prompt),
    ];

    const rows = poll.votes.map((v) => {
      const matchedUser = userByKey.get(v.voterKey);
      const name = matchedUser?.displayName || v.voterName || v.voterKey;
      const email = matchedUser?.email || '';
      const answerByQ = new Map(v.responses.map((r) => [r.questionId, r.answer]));
      return [
        name,
        email,
        v.optionLabel,
        new Date(v.updatedAt).toISOString(),
        ...fuCols.map((q) => answerByQ.get(q.id) || ''),
      ]
        .map(csvEscape)
        .join(',');
    });

    const csvContent = [headers.map(csvEscape).join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `adamx-poll-${poll.id}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            Live Polls &amp; Results
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Monitor live vote counts, individual member choices, and private follow-up feedback in real time.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadResults(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/50 transition-colors whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setComposerOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
          >
            {composerOpen ? (
              <>
                <X className="h-3.5 w-3.5" />
                Close Composer
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                New Poll
              </>
            )}
          </button>
        </div>
      </div>

      {/* KPI Strip (Flat Single Elevation with Hairline Dividers) */}
      <div className="grid grid-cols-2 md:grid-cols-4 rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 divide-y md:divide-y-0 md:divide-x divide-zinc-200 dark:divide-zinc-800/80">
        <div className="p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Live Polls</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {summary.open}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Total Votes</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
            {summary.totalVotes}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Written Responses
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
            {summary.totalFeedback}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Closed Polls</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-zinc-600 dark:text-zinc-400">
            {summary.closed}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Inline Poll Composer */}
      {composerOpen && (
        <PollComposer
          actorName={actorName}
          onCreated={(created) => {
            onPollMutated?.(created);
            setComposerOpen(false);
            setSelectedPollId(created.id);
            onToast?.('ok', 'Live poll published');
            void loadResults(true);
          }}
          onCancel={() => setComposerOpen(false)}
          onError={(msg) => onToast?.('err', msg)}
        />
      )}

      {/* Main Master-Detail Results Layout */}
      {loading && results.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-6 space-y-3 animate-pulse">
          <div className="h-4 w-48 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-10 w-full rounded-lg bg-zinc-100 dark:bg-zinc-800/70" />
          <div className="h-10 w-full rounded-lg bg-zinc-100 dark:bg-zinc-800/70" />
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-10 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-800/80 text-zinc-500">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
              No polls created yet
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              Create your first live poll (or use the 1-click AdamX Feedback Template) to start collecting live votes and written improvement feedback here.
            </p>
          </div>
          {!composerOpen && (
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Poll
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Column: Poll Selector */}
          <div className="xl:col-span-4 rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 overflow-hidden">
            <div className="p-3.5 border-b border-zinc-200 dark:border-zinc-800/80 space-y-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="text"
                  value={pollSearch}
                  onChange={(e) => setPollSearch(e.target.value)}
                  placeholder="Find poll..."
                  className="w-full h-8 pl-8 pr-3 rounded-lg text-xs bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-zinc-100 dark:bg-[#0A0C10]">
                {(['all', 'open', 'closed'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatusFilter(tab)}
                    className={`flex-1 py-1 rounded-md text-[11px] font-medium capitalize transition-colors ${
                      statusFilter === tab
                        ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-2xs'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    {tab === 'open' ? 'Live' : tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80 max-h-[540px] overflow-y-auto">
              {filteredPolls.map((poll) => {
                const isSelected = selectedPoll?.id === poll.id;
                const fbCount = poll.votes.filter((v) => v.responses.length > 0).length;
                return (
                  <button
                    key={poll.id}
                    type="button"
                    onClick={() => setSelectedPollId(poll.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      isSelected
                        ? 'bg-emerald-600/10 dark:bg-emerald-500/12'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span
                        className={
                          poll.effectiveStatus === 'open'
                            ? 'font-medium text-emerald-600 dark:text-emerald-400'
                            : 'text-zinc-500'
                        }
                      >
                        {poll.pinned ? 'Pinned · ' : ''}
                        {poll.effectiveStatus === 'open' ? 'Live' : 'Closed'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatRelativeTime(poll.createdAt)}
                      </span>
                    </div>
                    <p
                      className={`mt-1 text-sm leading-snug line-clamp-2 ${
                        isSelected
                          ? 'font-semibold text-zinc-900 dark:text-zinc-50'
                          : 'font-medium text-zinc-800 dark:text-zinc-200'
                      }`}
                    >
                      {poll.question}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                      <span>
                        {poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {fbCount} {fbCount === 1 ? 'comment' : 'comments'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Detailed Results & Written Feedback */}
          {selectedPoll && (
            <div className="xl:col-span-8 space-y-5">
              {/* Poll Breakdown Card */}
              <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800/80 pb-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                      <span
                        className={
                          selectedPoll.effectiveStatus === 'open'
                            ? 'font-medium text-emerald-600 dark:text-emerald-400'
                            : ''
                        }
                      >
                        {selectedPoll.effectiveStatus === 'open' ? 'Open' : 'Closed'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{selectedPoll.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {selectedPoll.totalVotes}{' '}
                        {selectedPoll.totalVotes === 1 ? 'vote' : 'votes'}
                      </span>
                      {selectedPoll.closesAt > 0 &&
                        selectedPoll.effectiveStatus === 'open' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatPollCountdown(selectedPoll.closesAt)}
                            </span>
                          </>
                        )}
                    </div>
                    <h3 className="font-display text-xl font-bold text-zinc-900 dark:text-zinc-50 leading-snug">
                      {selectedPoll.question}
                    </h3>
                    {selectedPoll.description && (
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">
                        {selectedPoll.description}
                      </p>
                    )}
                  </div>

                  {/* Staff Management Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleExportCsv(selectedPoll)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/50 transition-colors whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export CSV
                    </button>

                    <button
                      type="button"
                      disabled={busyPollId === selectedPoll.id}
                      onClick={() => void handleTogglePin(selectedPoll)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                    >
                      <Pin className="h-3.5 w-3.5" />
                      {selectedPoll.pinned ? 'Unpin' : 'Pin'}
                    </button>

                    <button
                      type="button"
                      disabled={busyPollId === selectedPoll.id}
                      onClick={() => void handleToggleStatus(selectedPoll)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                    >
                      {selectedPoll.effectiveStatus === 'closed' ? (
                        <>
                          <Unlock className="h-3.5 w-3.5" />
                          Reopen
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          Close
                        </>
                      )}
                    </button>

                    {confirmDeleteId === selectedPoll.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyPollId === selectedPoll.id}
                          onClick={() => void handleDeletePoll(selectedPoll.id)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white whitespace-nowrap"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 rounded-lg text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busyPollId === selectedPoll.id}
                        onClick={() => setConfirmDeleteId(selectedPoll.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Vote Distribution Bars */}
                <div className="space-y-2.5">
                  {selectedPoll.options.map((opt) => {
                    const count = selectedPoll.optionCounts[opt.id] || 0;
                    const pct =
                      selectedPoll.totalVotes > 0
                        ? Math.round((count / selectedPoll.totalVotes) * 100)
                        : 0;
                    const ratio =
                      selectedPoll.totalVotes > 0
                        ? count / selectedPoll.totalVotes
                        : 0;

                    return (
                      <div key={opt.id} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-zinc-800 dark:text-zinc-200">
                            {opt.label}
                          </span>
                          <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                            {count} {count === 1 ? 'vote' : 'votes'} ·{' '}
                            <strong className="text-zinc-900 dark:text-zinc-100">
                              {pct}%
                            </strong>
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800/80">
                          <div
                            style={{ transform: `scaleX(${ratio})` }}
                            className="h-full w-full origin-left bg-emerald-600 dark:bg-emerald-500 transition-transform duration-300 ease-out"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Configured Follow-Up Questions List */}
                {(selectedPoll.followUpQuestions?.length || 0) > 0 && (
                  <div className="pt-3 border-t border-zinc-200/80 dark:border-zinc-800/70 space-y-1.5">
                    <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Follow-up questions on this poll
                    </div>
                    <ul className="space-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                      {selectedPoll.followUpQuestions.map((fq) => {
                        const targetOpt = selectedPoll.options.find(
                          (o) => o.id === fq.showForOptionId
                        );
                        return (
                          <li key={fq.id} className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-zinc-800 dark:text-zinc-200">
                              {fq.prompt}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {targetOpt
                                ? `Shown for "${targetOpt.label}"`
                                : 'Shown for all voters'}
                            </span>
                            {fq.required && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-600 dark:text-amber-400">
                                  Required
                                </span>
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>

              {/* Filter Bar for Responses & Ballots */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter results by choice"
                    value={optionFilter}
                    onChange={(e) => setOptionFilter(e.target.value)}
                    className="h-9 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="all">
                      All choices ({selectedPoll.votes.length})
                    </option>
                    {selectedPoll.options.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label} ({selectedPoll.optionCounts[opt.id] || 0})
                      </option>
                    ))}
                  </select>

                  <label className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={onlyWithFeedback}
                      onChange={(e) => setOnlyWithFeedback(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-emerald-600"
                    />
                    <span>With written feedback only</span>
                  </label>
                </div>

                <div className="relative flex-1 sm:max-w-xs min-w-[180px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={feedbackSearch}
                    onChange={(e) => setFeedbackSearch(e.target.value)}
                    placeholder="Search voters or feedback..."
                    className="w-full h-9 pl-8 pr-3 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Written Follow-Up Responses Feed */}
              <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageSquareText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <h4 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Written Follow-Up Feedback
                    </h4>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    {feedbackResponsesOnly.length}{' '}
                    {feedbackResponsesOnly.length === 1 ? 'submission' : 'submissions'}
                  </span>
                </div>

                {feedbackResponsesOnly.length === 0 ? (
                  <p className="px-5 py-6 text-xs text-zinc-500 dark:text-zinc-400 text-center">
                    No written follow-up responses match the current filter yet.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80">
                    {feedbackResponsesOnly.map((entry) => {
                      const matchedUser = userByKey.get(entry.voterKey);
                      const displayName =
                        matchedUser?.displayName ||
                        entry.voterName ||
                        entry.voterKey;
                      const email = matchedUser?.email || '';

                      return (
                        <div key={entry.voterKey} className="px-5 py-4 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                {displayName}
                              </span>
                              {email && (
                                <>
                                  <span aria-hidden="true" className="text-zinc-400">
                                    ·
                                  </span>
                                  <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                    {email}
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true" className="text-zinc-400">
                                ·
                              </span>
                              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                Voted: {entry.optionLabel}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                              {formatRelativeTime(entry.updatedAt)}
                            </span>
                          </div>

                          <div className="space-y-2 pl-0.5">
                            {entry.responses.map((item) => (
                              <div key={item.questionId} className="space-y-0.5">
                                <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                                  {item.prompt}
                                </div>
                                <p className="text-sm text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap break-words leading-relaxed">
                                  {item.answer}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* All Individual Ballots Table */}
              <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                  <h4 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    All Individual Votes
                  </h4>
                  <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    {filteredVotes.length}{' '}
                    {filteredVotes.length === 1 ? 'voter' : 'voters'}
                  </span>
                </div>

                {filteredVotes.length === 0 ? (
                  <p className="px-5 py-6 text-xs text-zinc-500 dark:text-zinc-400 text-center">
                    No votes recorded for this filter yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-zinc-200 dark:border-zinc-800/80 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          <th className="py-2.5 px-5">Member</th>
                          <th className="py-2.5 px-4">Choice</th>
                          <th className="py-2.5 px-4">Feedback</th>
                          <th className="py-2.5 px-5 text-right">Updated</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70 text-xs">
                        {filteredVotes.map((v) => {
                          const matchedUser = userByKey.get(v.voterKey);
                          const name =
                            matchedUser?.displayName ||
                            v.voterName ||
                            v.voterKey;
                          const email = matchedUser?.email || '';
                          return (
                            <tr
                              key={v.voterKey}
                              className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30 transition-colors"
                            >
                              <td className="py-2.5 px-5">
                                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                                  {name}
                                </div>
                                {email && (
                                  <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                    {email}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 font-medium text-emerald-700 dark:text-emerald-400">
                                {v.optionLabel}
                              </td>
                              <td className="py-2.5 px-4 font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                                {v.responses.length > 0
                                  ? `${v.responses.length} ${
                                      v.responses.length === 1 ? 'answer' : 'answers'
                                    }`
                                  : '—'}
                              </td>
                              <td className="py-2.5 px-5 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                                {formatRelativeTime(v.updatedAt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
