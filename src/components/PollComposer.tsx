import { useState } from 'react';
import type { FormEvent } from 'react';
import { MessageSquarePlus, Plus, X } from 'lucide-react';
import type { LivePoll, PollCategory } from '../types';
import {
  createLivePoll,
  type CreatePollFollowUpInput,
} from '../lib/pollsService';

const DURATION_PRESETS: Array<{ label: string; minutes: number }> = [
  { label: 'No auto-close', minutes: 0 },
  { label: '15 minutes', minutes: 15 },
  { label: '1 hour', minutes: 60 },
  { label: '24 hours', minutes: 24 * 60 },
  { label: '7 days', minutes: 7 * 24 * 60 },
];

interface DraftFollowUp {
  prompt: string;
  showForOptionId: string; // 'all' or numeric index string '0'..'5'
  required: boolean;
}

interface PollComposerProps {
  actorName: string;
  onCreated: (poll: LivePoll) => void;
  onCancel?: () => void;
  onError?: (msg: string) => void;
}

export function PollComposer({
  actorName,
  onCreated,
  onCancel,
  onError,
}: PollComposerProps) {
  const [question, setQuestion] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<PollCategory>('general');
  const [optionInputs, setOptionInputs] = useState<string[]>(['Yes', 'No']);
  const [followUps, setFollowUps] = useState<DraftFollowUp[]>([]);
  const [allowVoteChange, setAllowVoteChange] = useState(true);
  const [pinned, setPinned] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const reportError = (msg: string) => {
    setLocalError(msg);
    onError?.(msg);
  };

  const applyAdamXFeedbackTemplate = () => {
    setLocalError(null);
    setQuestion('Do you like the new AdamX?');
    setDescription(
      'Share your honest feedback — your written comments go straight to the AdamX staff panel.'
    );
    setCategory('features');
    setOptionInputs(['Yes', 'No']);
    setFollowUps([
      {
        prompt: "If no, why don't you like it?",
        showForOptionId: '1', // Option 2 ("No")
        required: false,
      },
      {
        prompt: 'What can we do to improve it?',
        showForOptionId: 'all',
        required: false,
      },
    ]);
    setAllowVoteChange(true);
    setPinned(true);
  };

  const handleAddOptionField = () => {
    if (optionInputs.length >= 6) return;
    setOptionInputs((prev) => [...prev, '']);
  };

  const handleRemoveOptionField = (idx: number) => {
    if (optionInputs.length <= 2) return;
    setOptionInputs((prev) => prev.filter((_, i) => i !== idx));
    setFollowUps((prev) =>
      prev.map((fu) => {
        if (fu.showForOptionId === 'all') return fu;
        const targetIdx = Number(fu.showForOptionId);
        if (targetIdx === idx) return { ...fu, showForOptionId: 'all' };
        if (targetIdx > idx) return { ...fu, showForOptionId: String(targetIdx - 1) };
        return fu;
      })
    );
  };

  const handleOptionChange = (idx: number, val: string) => {
    setOptionInputs((prev) => prev.map((item, i) => (i === idx ? val : item)));
  };

  const handleAddFollowUp = () => {
    if (followUps.length >= 4) return;
    setFollowUps((prev) => [
      ...prev,
      { prompt: '', showForOptionId: 'all', required: false },
    ]);
  };

  const handleUpdateFollowUp = (idx: number, patch: Partial<DraftFollowUp>) => {
    setFollowUps((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveFollowUp = (idx: number) => {
    setFollowUps((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const cleanQ = question.trim();
    if (cleanQ.length < 3) {
      reportError('Enter a poll question with at least 3 characters.');
      return;
    }

    // Build deduplicated options while tracking original index -> final optionId mapping
    const cleanOpts: string[] = [];
    const seenOpts = new Set<string>();
    const origIdxToOptionId = new Map<number, string>();

    optionInputs.forEach((raw, idx) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (seenOpts.has(key)) return;
      seenOpts.add(key);
      cleanOpts.push(trimmed);
      origIdxToOptionId.set(idx, `opt_${cleanOpts.length}`);
    });

    if (cleanOpts.length < 2) {
      reportError('Provide at least 2 distinct voting options.');
      return;
    }

    const preparedFollowUps: CreatePollFollowUpInput[] = [];
    for (const fu of followUps) {
      const prompt = fu.prompt.trim();
      if (!prompt) continue;
      if (prompt.length < 3) {
        reportError('Each follow-up question must be at least 3 characters.');
        return;
      }
      const mappedTarget =
        fu.showForOptionId === 'all'
          ? 'all'
          : origIdxToOptionId.get(Number(fu.showForOptionId)) || 'all';
      preparedFollowUps.push({
        prompt,
        showForOptionId: mappedTarget,
        required: fu.required,
      });
    }

    setSubmitting(true);
    try {
      const created = await createLivePoll({
        question: cleanQ,
        description: description.trim(),
        category,
        options: cleanOpts,
        followUpQuestions: preparedFollowUps,
        allowVoteChange,
        pinned,
        durationMinutes,
        actorName: actorName || 'Staff',
      });
      setQuestion('');
      setDescription('');
      setCategory('general');
      setOptionInputs(['Yes', 'No']);
      setFollowUps([]);
      setAllowVoteChange(true);
      setPinned(false);
      setDurationMinutes(0);
      onCreated(created);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Unable to create poll.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800/80 pb-3">
        <div>
          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
            Create a Live Poll
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Add choices and optional conditional follow-up questions. Written answers appear privately in the Admin Panel.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={applyAdamXFeedbackTemplate}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 hover:bg-emerald-600/20 transition-colors whitespace-nowrap"
          >
            Use AdamX Feedback Template
          </button>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Close poll composer"
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {localError && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {localError}
        </div>
      )}

      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="poll-question"
              className="font-medium text-zinc-700 dark:text-zinc-300"
            >
              Main Poll Question
            </label>
            <span className="font-mono tabular-nums text-zinc-400">
              {question.length}/200
            </span>
          </div>
          <input
            id="poll-question"
            type="text"
            required
            minLength={3}
            maxLength={200}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Do you like the new AdamX?"
            className="w-full h-10 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="poll-description"
              className="font-medium text-zinc-700 dark:text-zinc-300"
            >
              Context Note (optional)
            </label>
            <span className="font-mono tabular-nums text-zinc-400">
              {description.length}/300
            </span>
          </div>
          <textarea
            id="poll-description"
            rows={2}
            maxLength={300}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add any details voters should know before choosing..."
            className="w-full p-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        {/* Voting Choices */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              Choices ({optionInputs.length}/6)
            </span>
            {optionInputs.length < 6 && (
              <button
                type="button"
                onClick={handleAddOptionField}
                className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Choice
              </button>
            )}
          </div>

          <div className="space-y-2">
            {optionInputs.map((optVal, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-6 text-right font-mono text-xs tabular-nums text-zinc-400 shrink-0">
                  {idx + 1}.
                </span>
                <input
                  type="text"
                  required={idx < 2}
                  maxLength={100}
                  value={optVal}
                  onChange={(e) => handleOptionChange(idx, e.target.value)}
                  placeholder={`Option ${idx + 1}`}
                  className="flex-1 h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
                {optionInputs.length > 2 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveOptionField(idx)}
                    aria-label={`Remove option ${idx + 1}`}
                    className="p-2 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Optional Conditional Follow-Up Questions */}
        <div className="space-y-2.5 pt-3 border-t border-zinc-200/80 dark:border-zinc-800/80">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Follow-Up Written Questions ({followUps.length}/4)
              </span>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Ask open-ended questions for everyone or only when a specific choice (like &ldquo;No&rdquo;) is selected.
              </p>
            </div>
            {followUps.length < 4 && (
              <button
                type="button"
                onClick={handleAddFollowUp}
                className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                Add Follow-Up
              </button>
            )}
          </div>

          {followUps.length > 0 && (
            <div className="space-y-3">
              {followUps.map((fu, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={180}
                      value={fu.prompt}
                      onChange={(e) =>
                        handleUpdateFollowUp(idx, { prompt: e.target.value })
                      }
                      placeholder={
                        idx === 0
                          ? "If no, why don't you like it?"
                          : 'What can we do to improve it?'
                      }
                      className="flex-1 h-9 px-3 rounded-lg text-sm bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveFollowUp(idx)}
                      aria-label={`Remove follow-up ${idx + 1}`}
                      className="p-2 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor={`fu-target-${idx}`}
                        className="text-zinc-500 dark:text-zinc-400 whitespace-nowrap"
                      >
                        Show when voter picks:
                      </label>
                      <select
                        id={`fu-target-${idx}`}
                        value={fu.showForOptionId}
                        onChange={(e) =>
                          handleUpdateFollowUp(idx, {
                            showForOptionId: e.target.value,
                          })
                        }
                        className="h-8 px-2.5 rounded-md text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-emerald-500"
                      >
                        <option value="all">Any choice</option>
                        {optionInputs.map((opt, optIdx) => {
                          const label = opt.trim() || `Option ${optIdx + 1}`;
                          return (
                            <option key={optIdx} value={String(optIdx)}>
                              Only &ldquo;{label}&rdquo;
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <label className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={fu.required}
                        onChange={(e) =>
                          handleUpdateFollowUp(idx, {
                            required: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-zinc-300 dark:border-zinc-700 accent-emerald-600"
                      />
                      <span>Required answer</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Metadata & Behavior Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="space-y-1.5">
            <label
              htmlFor="poll-category"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Category
            </label>
            <select
              id="poll-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as PollCategory)}
              className="w-full h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="general">General</option>
              <option value="games">Games</option>
              <option value="features">Features</option>
              <option value="community">Community</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="poll-duration"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Auto-Close Timer
            </label>
            <select
              id="poll-duration"
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full h-9 px-3 rounded-lg text-sm bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
            >
              {DURATION_PRESETS.map((preset) => (
                <option key={preset.minutes} value={preset.minutes}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-1 text-xs text-zinc-700 dark:text-zinc-300">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allowVoteChange}
              onChange={(e) => setAllowVoteChange(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 accent-emerald-600"
            />
            <span>Allow voters to switch choices &amp; edit feedback</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 accent-emerald-600"
            />
            <span>Pin poll to top</span>
          </label>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800/80">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap"
        >
          {submitting ? 'Publishing...' : 'Publish Live Poll'}
        </button>
      </div>
    </form>
  );
}
