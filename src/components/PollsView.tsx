import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Clock,
  Lock,
  MessageSquareText,
  Pin,
  Plus,
  Search,
  Send,
  Shield,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { LivePoll, PollCategory, PollStatus } from '../types';
import { formatRelativeTime } from '../lib/adamxService';
import {
  castPollVote,
  deleteLivePoll,
  formatPollCountdown,
  updateLivePoll,
} from '../lib/pollsService';
import { PollComposer } from './PollComposer';

const CATEGORY_LABELS: Record<PollCategory | 'all', string> = {
  all: 'All Categories',
  general: 'General',
  games: 'Games',
  features: 'Features',
  community: 'Community',
};

const CATEGORY_ACCENT: Record<PollCategory, string> = {
  general: 'text-zinc-600 dark:text-zinc-400',
  games: 'text-emerald-600 dark:text-emerald-400',
  features: 'text-sky-600 dark:text-sky-400',
  community: 'text-amber-600 dark:text-amber-400',
};

type StatusFilter = 'open' | 'closed' | 'all';

interface PollsViewProps {
  polls: LivePoll[];
  loading: boolean;
  liveConnected: boolean;
  currentUserEmail: string;
  currentUserName: string;
  isVerifiedModerator: boolean;
  hasAdminOrModRole: boolean;
  signingIn?: boolean;
  onVerifyModerator?: () => void;
  onOpenVerifyOptions?: () => void;
  onOpenAdminPollResults?: () => void;
  onPollMutated: (updatedPoll: LivePoll) => void;
  onPollDeleted: (pollId: string) => void;
}

export function PollsView({
  polls,
  loading,
  liveConnected,
  currentUserEmail,
  currentUserName,
  isVerifiedModerator,
  hasAdminOrModRole,
  signingIn = false,
  onVerifyModerator,
  onOpenVerifyOptions,
  onOpenAdminPollResults,
  onPollMutated,
  onPollDeleted,
}: PollsViewProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [categoryFilter, setCategoryFilter] = useState<PollCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [clockMs, setClockMs] = useState(() => Date.now());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);

  // Per-poll interaction & follow-up draft state
  const [votingPollId, setVotingPollId] = useState<string | null>(null);
  const [optimisticVotes, setOptimisticVotes] = useState<Record<string, string>>({});
  const [draftOptionByPoll, setDraftOptionByPoll] = useState<Record<string, string>>({});
  const [draftAnswersByPoll, setDraftAnswersByPoll] = useState<
    Record<string, Record<string, string>>
  >({});
  const [editingFeedbackPollId, setEditingFeedbackPollId] = useState<string | null>(null);
  const [busyPollId, setBusyPollId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClockMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const flashSuccess = (text: string) => {
    setSuccessNotice(text);
    window.setTimeout(() => {
      setSuccessNotice((prev) => (prev === text ? null : prev));
    }, 3500);
  };

  const enrichedPolls = useMemo<LivePoll[]>(() => {
    return polls.map((poll) => {
      const expired = poll.closesAt > 0 && poll.closesAt <= clockMs;
      const effectiveStatus: PollStatus =
        poll.status === 'closed' || expired ? 'closed' : 'open';
      const optimisticOption = optimisticVotes[poll.id];
      if (!optimisticOption || optimisticOption === poll.myVoteOptionId) {
        return { ...poll, effectiveStatus };
      }
      const nextCounts = { ...poll.optionCounts };
      let nextTotal = poll.totalVotes;
      if (poll.myVoteOptionId && nextCounts[poll.myVoteOptionId] > 0) {
        nextCounts[poll.myVoteOptionId] -= 1;
        nextTotal = Math.max(0, nextTotal - 1);
      }
      nextCounts[optimisticOption] = (nextCounts[optimisticOption] || 0) + 1;
      nextTotal += 1;
      return {
        ...poll,
        effectiveStatus,
        optionCounts: nextCounts,
        totalVotes: nextTotal,
        myVoteOptionId: optimisticOption,
      };
    });
  }, [polls, clockMs, optimisticVotes]);

  const counts = useMemo(() => {
    let open = 0;
    let closed = 0;
    let totalVotes = 0;
    for (const p of enrichedPolls) {
      if (p.effectiveStatus === 'open') open += 1;
      else closed += 1;
      totalVotes += p.totalVotes;
    }
    return { open, closed, all: enrichedPolls.length, totalVotes };
  }, [enrichedPolls]);

  const filteredPolls = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedPolls
      .filter((p) => {
        if (statusFilter === 'open') return p.effectiveStatus === 'open';
        if (statusFilter === 'closed') return p.effectiveStatus === 'closed';
        return true;
      })
      .filter((p) => (categoryFilter === 'all' ? true : p.category === categoryFilter))
      .filter((p) => {
        if (!q) return true;
        return (
          p.question.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.createdByName.toLowerCase().includes(q) ||
          p.options.some((o) => o.label.toLowerCase().includes(q)) ||
          (p.followUpQuestions || []).some((fu) => fu.prompt.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.effectiveStatus !== b.effectiveStatus) {
          return a.effectiveStatus === 'open' ? -1 : 1;
        }
        return b.createdAt - a.createdAt;
      });
  }, [enrichedPolls, statusFilter, categoryFilter, searchQuery]);

  const getMatchingFollowUps = (poll: LivePoll, optionId: string | null) => {
    if (!optionId || !Array.isArray(poll.followUpQuestions)) return [];
    return poll.followUpQuestions.filter(
      (q) => q.showForOptionId === 'all' || q.showForOptionId === optionId
    );
  };

  const seedDraftAnswers = (poll: LivePoll) => {
    setDraftAnswersByPoll((prev) => {
      if (prev[poll.id]) return prev;
      const seeded: Record<string, string> = {};
      for (const item of poll.myResponses || []) {
        seeded[item.questionId] = item.answer;
      }
      return { ...prev, [poll.id]: seeded };
    });
  };

  const submitVotePayload = async (
    poll: LivePoll,
    optionId: string,
    responses: Array<{ questionId: string; answer: string }>
  ) => {
    setErrorMsg(null);
    setVotingPollId(poll.id);
    if (poll.myVoteOptionId !== optionId) {
      setOptimisticVotes((prev) => ({ ...prev, [poll.id]: optionId }));
    }

    try {
      const updated = await castPollVote({
        pollId: poll.id,
        optionId,
        email: currentUserEmail,
        voterName: currentUserName || currentUserEmail.split('@')[0] || 'Member',
        responses,
      });
      onPollMutated(updated);
      setDraftOptionByPoll((prev) => {
        const next = { ...prev };
        delete next[poll.id];
        return next;
      });
      setEditingFeedbackPollId((prev) => (prev === poll.id ? null : prev));
      if (responses.some((r) => r.answer.trim().length > 0)) {
        flashSuccess('Vote and written feedback sent to AdamX staff.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit your vote.');
    } finally {
      setOptimisticVotes((prev) => {
        const next = { ...prev };
        delete next[poll.id];
        return next;
      });
      setVotingPollId(null);
    }
  };

  const handleOptionClick = (poll: LivePoll, optionId: string) => {
    if (poll.effectiveStatus === 'closed') return;
    if (poll.myVoteOptionId && !poll.allowVoteChange) return;
    if (votingPollId === poll.id) return;

    const matchingFollowUps = getMatchingFollowUps(poll, optionId);

    // If this choice triggers follow-up questions, stage selection and open inline follow-up fields
    if (matchingFollowUps.length > 0) {
      setErrorMsg(null);
      setDraftOptionByPoll((prev) => ({ ...prev, [poll.id]: optionId }));
      seedDraftAnswers(poll);
      return;
    }

    // No follow-ups for this option -> cast immediately!
    if (poll.myVoteOptionId === optionId) return;
    void submitVotePayload(poll, optionId, []);
  };

  const handleSubmitDraftWithFollowUps = (poll: LivePoll) => {
    const selectedOptionId = draftOptionByPoll[poll.id] || poll.myVoteOptionId;
    if (!selectedOptionId) return;

    const matching = getMatchingFollowUps(poll, selectedOptionId);
    const answersMap = draftAnswersByPoll[poll.id] || {};
    const responses: Array<{ questionId: string; answer: string }> = [];

    for (const q of matching) {
      const val = (answersMap[q.id] || '').trim();
      if (q.required && !val) {
        setErrorMsg(`Please answer: "${q.prompt}"`);
        return;
      }
      if (val) {
        responses.push({ questionId: q.id, answer: val });
      }
    }

    void submitVotePayload(poll, selectedOptionId, responses);
  };

  const handleTogglePin = async (poll: LivePoll) => {
    setErrorMsg(null);
    setBusyPollId(poll.id);
    try {
      const updated = await updateLivePoll(poll.id, { pinned: !poll.pinned });
      onPollMutated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update pin state.');
    } finally {
      setBusyPollId(null);
    }
  };

  const handleToggleStatus = async (poll: LivePoll) => {
    setErrorMsg(null);
    setBusyPollId(poll.id);
    try {
      const nextStatus = poll.effectiveStatus === 'open' ? 'closed' : 'open';
      const updated = await updateLivePoll(poll.id, {
        status: nextStatus,
        ...(nextStatus === 'open' && poll.closesAt > 0 && poll.closesAt <= Date.now()
          ? { closesAt: 0 }
          : {}),
      });
      onPollMutated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update poll status.');
    } finally {
      setBusyPollId(null);
    }
  };

  const handleDeletePoll = async (pollId: string) => {
    setErrorMsg(null);
    setBusyPollId(pollId);
    try {
      await deleteLivePoll(pollId);
      onPollDeleted(pollId);
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete poll.');
    } finally {
      setBusyPollId(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-8 md:px-10">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800/80 pb-5">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                Community Voting
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{counts.open} live</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {counts.totalVotes} total {counts.totalVotes === 1 ? 'vote' : 'votes'}
              </span>
              {liveConnected && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Synced live
                  </span>
                </>
              )}
            </div>
            <h1 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
              Live Polls
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Vote on AdamX updates, games, and ideas — results update instantly, and written feedback goes straight to staff.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
            {isVerifiedModerator && onOpenAdminPollResults && (
              <button
                type="button"
                onClick={onOpenAdminPollResults}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/50 transition-colors whitespace-nowrap"
              >
                <BarChart3 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                View All Results
              </button>
            )}

            {isVerifiedModerator ? (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setComposerOpen((v) => !v);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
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
            ) : hasAdminOrModRole ? (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => {
                  if (onOpenVerifyOptions) onOpenVerifyOptions();
                  else onVerifyModerator?.();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <Shield className="h-3.5 w-3.5" />
                {signingIn ? 'Verifying...' : 'Verify to Create Polls'}
              </button>
            ) : null}
          </div>
        </div>

        {/* Inline Notices */}
        {errorMsg && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Dismiss error"
              className="p-1 rounded hover:bg-rose-500/15 transition-colors shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {successNotice && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
            <span>{successNotice}</span>
            <button
              type="button"
              onClick={() => setSuccessNotice(null)}
              aria-label="Dismiss notice"
              className="p-1 rounded hover:bg-emerald-500/15 transition-colors shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Inline Poll Composer (Verified Staff Only) */}
        {isVerifiedModerator && composerOpen && (
          <PollComposer
            actorName={currentUserName || currentUserEmail.split('@')[0] || 'Staff'}
            onCreated={(created) => {
              onPollMutated(created);
              setComposerOpen(false);
              setStatusFilter('open');
              flashSuccess('Live poll published.');
            }}
            onCancel={() => setComposerOpen(false)}
          />
        )}

        {/* Toolbar: Segmented Status Filter + Category + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-200/70 dark:bg-[#11141B] border border-zinc-200/80 dark:border-zinc-800/80 self-start">
            {(
              [
                { id: 'open', label: 'Live', count: counts.open },
                { id: 'closed', label: 'Closed', count: counts.closed },
                { id: 'all', label: 'All', count: counts.all },
              ] as Array<{ id: StatusFilter; label: string; count: number }>
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-2xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono tabular-nums text-[11px] opacity-75">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-1 sm:max-w-md">
            <select
              aria-label="Filter polls by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as PollCategory | 'all')}
              className="h-9 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 focus:outline-none focus:border-emerald-500 shrink-0"
            >
              {(Object.keys(CATEGORY_LABELS) as Array<PollCategory | 'all'>).map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>

            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search polls..."
                className="w-full h-9 pl-8 pr-3 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* Loading State */}
        {loading && polls.length === 0 ? (
          <div className="space-y-4">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-6 space-y-4 animate-pulse"
              >
                <div className="h-3 w-40 rounded bg-zinc-200 dark:bg-zinc-800" />
                <div className="h-5 w-2/3 rounded bg-zinc-200 dark:bg-zinc-800" />
                <div className="space-y-2.5 pt-2">
                  <div className="h-11 w-full rounded-xl bg-zinc-100 dark:bg-zinc-800/70" />
                  <div className="h-11 w-full rounded-xl bg-zinc-100 dark:bg-zinc-800/70" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredPolls.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-10 text-center space-y-3">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-800/80 text-zinc-500 dark:text-zinc-400">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {polls.length === 0
                  ? 'No polls have been posted yet'
                  : 'No polls match your filters'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto">
                {polls.length === 0
                  ? isVerifiedModerator
                    ? 'Create your first live poll to gather instant votes and written feedback from adamx members.'
                    : 'Check back soon — verified adamx staff can launch live community polls here anytime.'
                  : 'Try switching between Live, Closed, and All polls or clearing your search.'}
              </p>
            </div>
            {polls.length === 0 && isVerifiedModerator && !composerOpen && (
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Create First Poll
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {filteredPolls.map((poll) => {
              const isClosed = poll.effectiveStatus === 'closed';
              const hasVoted = Boolean(poll.myVoteOptionId);
              const draftOptionId = draftOptionByPoll[poll.id] || null;
              const activeSelectionId = draftOptionId || poll.myVoteOptionId;
              const showPercentages = hasVoted || isClosed || isVerifiedModerator;
              const canInteract = !isClosed && (!hasVoted || poll.allowVoteChange);
              const countdown = !isClosed ? formatPollCountdown(poll.closesAt, clockMs) : '';

              const matchingFollowUps = getMatchingFollowUps(poll, activeSelectionId);
              const showFollowUpForm =
                !isClosed &&
                matchingFollowUps.length > 0 &&
                (Boolean(draftOptionId) || editingFeedbackPollId === poll.id);

              const maxVotes = poll.options.reduce(
                (max, opt) => Math.max(max, poll.optionCounts[opt.id] || 0),
                0
              );

              return (
                <article
                  key={poll.id}
                  className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 sm:p-6 space-y-4"
                >
                  {/* Clean Unboxed Metadata Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    <div className="flex flex-wrap items-center gap-2">
                      {poll.pinned && (
                        <>
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                            <Pin className="h-3 w-3" />
                            Pinned
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span className={`font-medium ${CATEGORY_ACCENT[poll.category]}`}>
                        {CATEGORY_LABELS[poll.category]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          isClosed
                            ? 'text-zinc-500 dark:text-zinc-400'
                            : 'text-emerald-600 dark:text-emerald-400 font-medium'
                        }
                      >
                        {isClosed ? 'Closed' : 'Open'}
                      </span>
                      {countdown && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Clock className="h-3 w-3" />
                            {countdown}
                          </span>
                        </>
                      )}
                      {(poll.followUpQuestions?.length || 0) > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <MessageSquareText className="h-3 w-3" />
                            Includes feedback
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                      <span>
                        By {poll.createdByName} ({poll.createdByRole})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {formatRelativeTime(poll.createdAt)}
                      </span>
                    </div>
                  </div>

                  {/* Poll Question & Optional Context */}
                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-50 leading-snug">
                      {poll.question}
                    </h2>
                    {poll.description && (
                      <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        {poll.description}
                      </p>
                    )}
                  </div>

                  {/* Voting Options with Compositor-Only Progress Bars */}
                  <div className="space-y-2">
                    {poll.options.map((opt) => {
                      const optVotes = poll.optionCounts[opt.id] || 0;
                      const pct =
                        poll.totalVotes > 0
                          ? Math.round((optVotes / poll.totalVotes) * 100)
                          : 0;
                      const isVoted = poll.myVoteOptionId === opt.id;
                      const isDraftSelected = draftOptionId === opt.id;
                      const isHighlighted = isDraftSelected || (!draftOptionId && isVoted);
                      const isLeader =
                        showPercentages && poll.totalVotes > 0 && optVotes === maxVotes;
                      const isDisabled = !canInteract || votingPollId === poll.id;

                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isDisabled}
                          onClick={() => handleOptionClick(poll, opt.id)}
                          aria-pressed={isHighlighted}
                          className={`relative w-full min-h-[44px] overflow-hidden rounded-xl border px-4 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                            isHighlighted
                              ? 'border-emerald-500/70 bg-emerald-500/5 dark:bg-emerald-500/10'
                              : isClosed
                              ? 'border-zinc-200 dark:border-zinc-800/80 bg-[#FAFAFA] dark:bg-[#0D1017]'
                              : 'border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D1017] hover:border-emerald-500/50 hover:bg-zinc-100/70 dark:hover:bg-zinc-800/40'
                          } ${isDisabled && !isHighlighted ? 'cursor-default' : ''}`}
                        >
                          {showPercentages && (
                            <span
                              aria-hidden="true"
                              style={{
                                transform: `scaleX(${poll.totalVotes > 0 ? optVotes / poll.totalVotes : 0})`,
                              }}
                              className={`pointer-events-none absolute inset-y-0 left-0 w-full origin-left transition-transform duration-300 ease-out ${
                                isVoted
                                  ? 'bg-emerald-500/20 dark:bg-emerald-500/22'
                                  : isLeader
                                  ? 'bg-zinc-900/8 dark:bg-zinc-100/10'
                                  : 'bg-zinc-900/5 dark:bg-zinc-100/6'
                              }`}
                            />
                          )}

                          <span className="relative z-10 flex items-center justify-between gap-3">
                            <span className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`flex h-4.5 w-4.5 items-center justify-center rounded-full border shrink-0 transition-colors ${
                                  isHighlighted
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-zinc-300 dark:border-zinc-600'
                                }`}
                              >
                                {isHighlighted && <Check className="h-3 w-3 stroke-[3]" />}
                              </span>
                              <span
                                className={`text-sm break-words ${
                                  isHighlighted || isLeader
                                    ? 'font-semibold text-zinc-900 dark:text-zinc-50'
                                    : 'font-medium text-zinc-700 dark:text-zinc-200'
                                }`}
                              >
                                {opt.label}
                              </span>
                              {isVoted && !isDraftSelected && (
                                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                                  Your vote
                                </span>
                              )}
                              {isDraftSelected && (
                                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                                  Selected
                                </span>
                              )}
                            </span>

                            {showPercentages && (
                              <span className="flex items-center gap-2 font-mono text-xs tabular-nums shrink-0">
                                <span className="text-zinc-500 dark:text-zinc-400">
                                  {optVotes}
                                </span>
                                <span
                                  className={`w-9 text-right font-semibold ${
                                    isVoted || isLeader
                                      ? 'text-zinc-900 dark:text-zinc-100'
                                      : 'text-zinc-600 dark:text-zinc-400'
                                  }`}
                                >
                                  {pct}%
                                </span>
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Conditional Follow-Up Questions Form */}
                  {showFollowUpForm && (
                    <div className="pt-3 border-t border-zinc-200/80 dark:border-zinc-800/70 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                          Follow-up feedback (private to AdamX staff)
                        </p>
                      </div>

                      <div className="space-y-3">
                        {matchingFollowUps.map((fq) => {
                          const val = (draftAnswersByPoll[poll.id] || {})[fq.id] || '';
                          return (
                            <div key={fq.id} className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <label
                                  htmlFor={`fq-${poll.id}-${fq.id}`}
                                  className="font-medium text-zinc-800 dark:text-zinc-200"
                                >
                                  {fq.prompt}
                                  {fq.required ? (
                                    <span className="text-rose-500 ml-1">*</span>
                                  ) : (
                                    <span className="text-zinc-400 font-normal ml-1.5">
                                      (optional)
                                    </span>
                                  )}
                                </label>
                                <span className="font-mono text-[11px] tabular-nums text-zinc-400 shrink-0">
                                  {val.length}/600
                                </span>
                              </div>
                              <textarea
                                id={`fq-${poll.id}-${fq.id}`}
                                rows={2}
                                maxLength={600}
                                value={val}
                                onChange={(e) =>
                                  setDraftAnswersByPoll((prev) => ({
                                    ...prev,
                                    [poll.id]: {
                                      ...(prev[poll.id] || {}),
                                      [fq.id]: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="Type your answer here..."
                                className="w-full p-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                              />
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDraftOptionByPoll((prev) => {
                              const next = { ...prev };
                              delete next[poll.id];
                              return next;
                            });
                            setEditingFeedbackPollId((prev) =>
                              prev === poll.id ? null : prev
                            );
                          }}
                          className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={votingPollId === poll.id}
                          onClick={() => handleSubmitDraftWithFollowUps(poll)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {votingPollId === poll.id
                            ? 'Submitting...'
                            : hasVoted
                            ? 'Update Vote & Feedback'
                            : 'Submit Vote & Feedback'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Voter's Own Saved Feedback Summary */}
                  {!showFollowUpForm &&
                    hasVoted &&
                    (poll.myResponses?.length || 0) > 0 && (
                      <div className="pt-2.5 border-t border-zinc-200/70 dark:border-zinc-800/60 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-emerald-600 dark:text-emerald-400">
                            Your feedback sent to staff
                          </span>
                          {!isClosed && poll.allowVoteChange && (
                            <button
                              type="button"
                              onClick={() => {
                                seedDraftAnswers(poll);
                                setEditingFeedbackPollId(poll.id);
                              }}
                              className="text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline"
                            >
                              Edit feedback
                            </button>
                          )}
                        </div>
                        <div className="space-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                          {poll.myResponses.map((item) => (
                            <p key={item.questionId} className="leading-relaxed">
                              <span className="font-medium text-zinc-800 dark:text-zinc-200">
                                {item.prompt}
                              </span>{' '}
                              {item.answer}
                            </p>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Footer Summary & Staff Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-200/80 dark:border-zinc-800/70 text-xs text-zinc-500 dark:text-zinc-400">
                    <div className="flex flex-wrap items-center gap-2 tabular-nums">
                      <span className="font-mono font-medium text-zinc-700 dark:text-zinc-300">
                        {poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}
                      </span>
                      {poll.feedbackCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {poll.feedbackCount}{' '}
                            {poll.feedbackCount === 1 ? 'response' : 'responses'}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>
                        {isClosed
                          ? 'Voting ended'
                          : hasVoted
                          ? poll.allowVoteChange
                            ? 'Select another choice to switch your vote'
                            : 'Vote locked'
                          : 'Select an option to vote'}
                      </span>
                      {!isClosed &&
                        hasVoted &&
                        poll.allowVoteChange &&
                        !showFollowUpForm &&
                        (poll.myResponses?.length || 0) === 0 &&
                        getMatchingFollowUps(poll, poll.myVoteOptionId).length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() => {
                                seedDraftAnswers(poll);
                                setEditingFeedbackPollId(poll.id);
                              }}
                              className="font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                            >
                              Add written feedback
                            </button>
                          </>
                        )}
                    </div>

                    {isVerifiedModerator && (
                      <div className="flex items-center gap-1.5">
                        {onOpenAdminPollResults && (
                          <button
                            type="button"
                            onClick={onOpenAdminPollResults}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors whitespace-nowrap"
                          >
                            <BarChart3 className="h-3.5 w-3.5" />
                            Results
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busyPollId === poll.id}
                          onClick={() => void handleTogglePin(poll)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                        >
                          <Pin className="h-3.5 w-3.5" />
                          {poll.pinned ? 'Unpin' : 'Pin'}
                        </button>

                        <button
                          type="button"
                          disabled={busyPollId === poll.id}
                          onClick={() => void handleToggleStatus(poll)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                        >
                          {isClosed ? (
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

                        {confirmDeleteId === poll.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busyPollId === poll.id}
                              onClick={() => void handleDeletePoll(poll.id)}
                              className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-md text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busyPollId === poll.id}
                            onClick={() => setConfirmDeleteId(poll.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
