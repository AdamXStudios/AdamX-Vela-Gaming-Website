import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { StaffVerificationBridge } from './staffServer.ts';
import {
  extractAuthTokenFromRequest,
  verifyFirebaseIdToken,
} from './firebaseAuthServer.ts';

export type PollCategory = 'general' | 'games' | 'features' | 'community';
export type PollStatus = 'open' | 'closed';

export interface PollOption {
  id: string;
  label: string;
}

export interface PollFollowUpQuestion {
  id: string;
  prompt: string;
  showForOptionId: string; // 'all' or specific optionId like 'opt_2'
  required: boolean;
}

export interface PollFeedbackItem {
  questionId: string;
  prompt: string;
  answer: string;
}

export interface SerializedPoll {
  id: string;
  question: string;
  description: string;
  category: PollCategory;
  options: PollOption[];
  followUpQuestions: PollFollowUpQuestion[];
  status: PollStatus;
  effectiveStatus: PollStatus;
  pinned: boolean;
  allowVoteChange: boolean;
  closesAt: number;
  createdByUid: string;
  createdByName: string;
  createdByRole: 'Admin' | 'Mod';
  createdAt: number;
  updatedAt: number;
  optionCounts: Record<string, number>;
  totalVotes: number;
  feedbackCount: number;
  myVoteOptionId: string | null;
  myResponses: PollFeedbackItem[];
}

export interface AdminPollVoteDetail {
  voterKey: string;
  voterName: string;
  optionId: string;
  optionLabel: string;
  createdAt: number;
  updatedAt: number;
  responses: PollFeedbackItem[];
}

export interface AdminPollResult extends SerializedPoll {
  votes: AdminPollVoteDetail[];
}

interface InternalVoteEntry {
  optionId: string;
  createdAt: number;
  updatedAt: number;
}

interface InternalFeedbackEntry {
  voterKey: string;
  voterName: string;
  optionId: string;
  responses: PollFeedbackItem[];
  createdAt: number;
  updatedAt: number;
}

interface InternalPoll {
  id: string;
  question: string;
  description: string;
  category: PollCategory;
  options: PollOption[];
  followUpQuestions: PollFollowUpQuestion[];
  status: PollStatus;
  pinned: boolean;
  allowVoteChange: boolean;
  closesAt: number;
  createdByUid: string;
  createdByName: string;
  createdByRole: 'Admin' | 'Mod';
  createdAt: number;
  updatedAt: number;
  votes: Map<string, InternalVoteEntry>; // voterKey -> vote
  feedback: Map<string, InternalFeedbackEntry>; // voterKey -> private written feedback
}

interface SsePollClient {
  id: string;
  res: Response;
  voterKey: string;
  heartbeat: ReturnType<typeof setInterval>;
}

export interface PollsServerDeps {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  staffBridge?: StaffVerificationBridge;
}

const BOOTSTRAPPED_ADMIN_EMAIL = 'adamfavipad@gmail.com';
const MAX_POLLS = 100;
const MAX_SSE_CLIENTS = 250;
const VALID_CATEGORIES = new Set<PollCategory>(['general', 'games', 'features', 'community']);

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function emailToKey(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9]/g, '_');
}

function isValidEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidDocId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function makePollId(): string {
  return `poll_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function parseJsonBody(req: Request): Record<string, unknown> | null {
  try {
    if (Buffer.isBuffer(req.body)) {
      const txt = req.body.toString('utf-8').trim();
      return txt ? (JSON.parse(txt) as Record<string, unknown>) : {};
    }
    if (typeof req.body === 'string') {
      const txt = req.body.trim();
      return txt ? (JSON.parse(txt) as Record<string, unknown>) : {};
    }
    if (req.body && typeof req.body === 'object') {
      return req.body as Record<string, unknown>;
    }
    return {};
  } catch {
    return null;
  }
}

function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const obj = val as Record<string, unknown>;
  if ('stringValue' in obj) return String(obj.stringValue ?? '');
  if ('booleanValue' in obj) return Boolean(obj.booleanValue);
  if ('integerValue' in obj) return Number(obj.integerValue);
  if ('doubleValue' in obj) return Number(obj.doubleValue);
  if ('timestampValue' in obj) {
    const ms = Date.parse(String(obj.timestampValue || ''));
    return Number.isFinite(ms) ? ms : 0;
  }
  if ('nullValue' in obj) return null;
  if ('arrayValue' in obj) {
    const arr = (obj.arrayValue as { values?: unknown[] } | undefined)?.values;
    return Array.isArray(arr) ? arr.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in obj) {
    const fields = (obj.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields;
    const out: Record<string, unknown> = {};
    if (fields && typeof fields === 'object') {
      for (const [k, v] of Object.entries(fields)) {
        out[k] = decodeFirestoreValue(v);
      }
    }
    return out;
  }
  return undefined;
}

function decodeDocFields(docObj: { name?: string; fields?: Record<string, unknown> }): {
  id: string;
  data: Record<string, unknown>;
} {
  const id = String(docObj.name || '').split('/').pop() || '';
  const data: Record<string, unknown> = {};
  if (docObj.fields && typeof docObj.fields === 'object') {
    for (const [k, v] of Object.entries(docObj.fields)) {
      data[k] = decodeFirestoreValue(v);
    }
  }
  return { id, data };
}

function encodePollOptionsFirestore(options: PollOption[]): Record<string, unknown> {
  return {
    arrayValue: {
      values: options.map((opt) => ({
        mapValue: {
          fields: {
            id: { stringValue: opt.id },
            label: { stringValue: opt.label },
          },
        },
      })),
    },
  };
}

function encodeFollowUpQuestionsFirestore(
  questions: PollFollowUpQuestion[]
): Record<string, unknown> {
  if (questions.length === 0) {
    return { arrayValue: {} };
  }
  return {
    arrayValue: {
      values: questions.map((q) => ({
        mapValue: {
          fields: {
            id: { stringValue: q.id },
            prompt: { stringValue: q.prompt },
            showForOptionId: { stringValue: q.showForOptionId },
            required: { booleanValue: q.required },
          },
        },
      })),
    },
  };
}

function encodeFeedbackResponsesFirestore(
  responses: PollFeedbackItem[]
): Record<string, unknown> {
  if (responses.length === 0) {
    return { arrayValue: {} };
  }
  return {
    arrayValue: {
      values: responses.map((item) => ({
        mapValue: {
          fields: {
            questionId: { stringValue: item.questionId },
            prompt: { stringValue: item.prompt },
            answer: { stringValue: item.answer },
          },
        },
      })),
    },
  };
}

function parseFollowUpQuestionsList(
  raw: unknown,
  validOptionIds: Set<string>
): PollFollowUpQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: PollFollowUpQuestion[] = [];
  const seenPrompts = new Set<string>();
  for (let i = 0; i < raw.length && out.length < 4; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const prompt = String(rec.prompt || '').trim().slice(0, 180);
    if (prompt.length < 3) continue;
    const dedupe = prompt.toLowerCase();
    if (seenPrompts.has(dedupe)) continue;
    seenPrompts.add(dedupe);

    const rawId = String(rec.id || '').trim();
    const id = isValidDocId(rawId) && rawId.length <= 32 ? rawId : `fu_${out.length + 1}`;
    const rawTarget = String(rec.showForOptionId || 'all').trim();
    const showForOptionId =
      rawTarget === 'all' || validOptionIds.has(rawTarget) ? rawTarget : 'all';

    out.push({
      id,
      prompt,
      showForOptionId,
      required: Boolean(rec.required),
    });
  }
  return out;
}

function parseFeedbackResponsesList(raw: unknown): PollFeedbackItem[] {
  if (!Array.isArray(raw)) return [];
  const out: PollFeedbackItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const questionId = String(rec.questionId || '').trim();
    const prompt = String(rec.prompt || '').trim().slice(0, 180);
    const answer = String(rec.answer || '').trim().slice(0, 600);
    if (!isValidDocId(questionId) || questionId.length > 32) continue;
    if (prompt.length < 3 || !answer) continue;
    out.push({ questionId, prompt, answer });
    if (out.length >= 4) break;
  }
  return out;
}

export function attachLivePollsServer(app: Express, deps: PollsServerDeps) {
  const firestoreRestDocBase = deps.projectId
    ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(deps.projectId)}/databases/${encodeURIComponent(deps.databaseId)}/documents`
    : '';
  const firestoreDocNamePrefix = deps.projectId
    ? `projects/${deps.projectId}/databases/${deps.databaseId}/documents`
    : '';

  const pollsById = new Map<string, InternalPoll>();
  const localOnlyPollIds = new Set<string>();
  const localDeletedPollIds = new Set<string>();
  const sseClients = new Map<string, SsePollClient>();
  let hydrated = false;
  let lastHydratedAt = 0;
  let inflightHydrate: Promise<void> | null = null;

  async function fetchFsDoc(
    docPath: string,
    authToken?: string
  ): Promise<{ exists: boolean; id: string; data: Record<string, unknown> | null }> {
    const id = docPath.split('/').pop() || '';
    if (!firestoreRestDocBase) return { exists: false, id, data: null };
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch(`${firestoreRestDocBase}/${docPath}`, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (resp.status === 404 || !resp.ok) {
        return { exists: false, id, data: null };
      }
      const json = (await resp.json()) as { name?: string; fields?: Record<string, unknown> };
      const decoded = decodeDocFields(json);
      return { exists: true, id: decoded.id || id, data: decoded.data };
    } catch {
      return { exists: false, id, data: null };
    }
  }

  async function runFsStructuredQuery(
    parentSubpath: string,
    structuredQuery: Record<string, unknown>,
    authToken?: string
  ): Promise<{ ok: boolean; docs: Array<{ id: string; data: Record<string, unknown> }> }> {
    if (!firestoreRestDocBase) return { ok: false, docs: [] };
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const baseUrl = parentSubpath
        ? `${firestoreRestDocBase}/${parentSubpath}:runQuery`
        : `${firestoreRestDocBase}:runQuery`;
      const resp = await fetch(baseUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ structuredQuery }),
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        return { ok: false, docs: [] };
      }
      const rows = (await resp.json()) as Array<{
        document?: { name?: string; fields?: Record<string, unknown> };
      }>;
      if (!Array.isArray(rows)) return { ok: true, docs: [] };
      const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const row of rows) {
        if (row && row.document) {
          const decoded = decodeDocFields(row.document);
          if (decoded.id) docs.push(decoded);
        }
      }
      return { ok: true, docs };
    } catch {
      return { ok: false, docs: [] };
    }
  }

  async function listPollsFromFs(
    authToken?: string
  ): Promise<{ ok: boolean; docs: Array<{ id: string; data: Record<string, unknown> }> }> {
    // Matches firestore.rules: allow list: if existing().status in ['open', 'closed'] || isModerator();
    return runFsStructuredQuery(
      '',
      {
        from: [{ collectionId: 'polls' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'IN',
            value: {
              arrayValue: {
                values: [{ stringValue: 'open' }, { stringValue: 'closed' }],
              },
            },
          },
        },
        limit: MAX_POLLS,
      },
      authToken
    );
  }

  async function listPollSubcollectionFromFs(
    pollId: string,
    subcollection: 'votes' | 'feedback',
    authToken?: string
  ): Promise<{ ok: boolean; docs: Array<{ id: string; data: Record<string, unknown> }> }> {
    // Matches firestore.rules: allow list: if ... && existing().pollId == pollId;
    return runFsStructuredQuery(
      `polls/${encodeURIComponent(pollId)}`,
      {
        from: [{ collectionId: subcollection }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'pollId' },
            op: 'EQUAL',
            value: { stringValue: pollId },
          },
        },
        limit: 300,
      },
      authToken
    );
  }

  async function commitFsWrites(
    writes: unknown[],
    authToken?: string
  ): Promise<{ ok: boolean; status: number; detail?: string }> {
    if (!firestoreRestDocBase || writes.length === 0) {
      return { ok: true, status: 200 };
    }
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch(`${firestoreRestDocBase}:commit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ writes }),
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        return { ok: false, status: resp.status, detail: text.slice(0, 240) };
      }
      return { ok: true, status: resp.status };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        detail: err instanceof Error ? err.message : 'Network error',
      };
    }
  }

  function parseInternalPoll(
    id: string,
    data: Record<string, unknown>,
    existingVotes?: Map<string, InternalVoteEntry>,
    existingFeedback?: Map<string, InternalFeedbackEntry>
  ): InternalPoll | null {
    const question = String(data.question || '').trim();
    if (!isValidDocId(id) || question.length < 3) return null;

    const rawOptions = Array.isArray(data.options) ? data.options : [];
    const options: PollOption[] = [];
    for (const item of rawOptions) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const optId = String(rec.id || '').trim();
      const label = String(rec.label || '').trim();
      if (isValidDocId(optId) && label.length >= 1) {
        options.push({ id: optId.slice(0, 32), label: label.slice(0, 100) });
      }
    }
    if (options.length < 2) return null;

    const boundedOptions = options.slice(0, 6);
    const validOptionIds = new Set(boundedOptions.map((o) => o.id));
    const followUpQuestions = parseFollowUpQuestionsList(
      data.followUpQuestions,
      validOptionIds
    );

    const rawCat = String(data.category || 'general') as PollCategory;
    const category: PollCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'general';
    const status: PollStatus = data.status === 'closed' ? 'closed' : 'open';
    const closesAt =
      typeof data.closesAt === 'number' && Number.isFinite(data.closesAt) && data.closesAt > 0
        ? data.closesAt
        : 0;
    const createdByRole = data.createdByRole === 'Mod' ? 'Mod' : 'Admin';
    const createdAt = typeof data.createdAt === 'number' && data.createdAt > 0 ? data.createdAt : Date.now();
    const updatedAt = typeof data.updatedAt === 'number' && data.updatedAt > 0 ? data.updatedAt : createdAt;

    return {
      id,
      question: question.slice(0, 200),
      description: String(data.description || '').slice(0, 300),
      category,
      options: boundedOptions,
      followUpQuestions,
      status,
      pinned: Boolean(data.pinned),
      allowVoteChange: data.allowVoteChange !== false,
      closesAt,
      createdByUid: String(data.createdByUid || 'staff').slice(0, 128),
      createdByName: String(data.createdByName || 'Staff').slice(0, 120),
      createdByRole,
      createdAt,
      updatedAt,
      votes: existingVotes ?? new Map<string, InternalVoteEntry>(),
      feedback: existingFeedback ?? new Map<string, InternalFeedbackEntry>(),
    };
  }

  function serializePoll(poll: InternalPoll, voterKey: string, nowMs = Date.now()): SerializedPoll {
    const optionCounts: Record<string, number> = {};
    for (const opt of poll.options) {
      optionCounts[opt.id] = 0;
    }
    let totalVotes = 0;
    for (const vote of poll.votes.values()) {
      if (Object.prototype.hasOwnProperty.call(optionCounts, vote.optionId)) {
        optionCounts[vote.optionId] += 1;
        totalVotes += 1;
      }
    }
    const isExpired = poll.closesAt > 0 && poll.closesAt <= nowMs;
    const effectiveStatus: PollStatus = poll.status === 'closed' || isExpired ? 'closed' : 'open';
    const myVote = voterKey ? poll.votes.get(voterKey) ?? null : null;
    const myFb = voterKey ? poll.feedback.get(voterKey) ?? null : null;

    let feedbackCount = 0;
    for (const fb of poll.feedback.values()) {
      if (fb.responses.length > 0) feedbackCount += 1;
    }

    return {
      id: poll.id,
      question: poll.question,
      description: poll.description,
      category: poll.category,
      options: poll.options,
      followUpQuestions: poll.followUpQuestions,
      status: poll.status,
      effectiveStatus,
      pinned: poll.pinned,
      allowVoteChange: poll.allowVoteChange,
      closesAt: poll.closesAt,
      createdByUid: poll.createdByUid,
      createdByName: poll.createdByName,
      createdByRole: poll.createdByRole,
      createdAt: poll.createdAt,
      updatedAt: poll.updatedAt,
      optionCounts,
      totalVotes,
      feedbackCount,
      myVoteOptionId: myVote ? myVote.optionId : null,
      myResponses: myFb ? myFb.responses : [],
    };
  }

  function serializeAdminPollResult(
    poll: InternalPoll,
    voterKey: string,
    nowMs = Date.now()
  ): AdminPollResult {
    const base = serializePoll(poll, voterKey, nowMs);
    const labelByOptionId = new Map(poll.options.map((o) => [o.id, o.label]));

    const allKeys = new Set<string>([
      ...poll.votes.keys(),
      ...poll.feedback.keys(),
    ]);

    const votes: AdminPollVoteDetail[] = [];
    for (const key of allKeys) {
      const vote = poll.votes.get(key);
      const fb = poll.feedback.get(key);
      const optionId = vote?.optionId || fb?.optionId || '';
      if (!optionId) continue;
      votes.push({
        voterKey: key,
        voterName: fb?.voterName || '',
        optionId,
        optionLabel: labelByOptionId.get(optionId) || optionId,
        createdAt: vote?.createdAt || fb?.createdAt || poll.createdAt,
        updatedAt: Math.max(vote?.updatedAt || 0, fb?.updatedAt || 0) || poll.updatedAt,
        responses: fb?.responses || [],
      });
    }

    votes.sort((a, b) => b.updatedAt - a.updatedAt);
    return { ...base, votes };
  }

  function buildSerializedList(voterKey: string): SerializedPoll[] {
    const nowMs = Date.now();
    return Array.from(pollsById.values())
      .map((p) => serializePoll(p, voterKey, nowMs))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.effectiveStatus !== b.effectiveStatus) {
          return a.effectiveStatus === 'open' ? -1 : 1;
        }
        return b.createdAt - a.createdAt;
      });
  }

  function broadcastPollsUpdate(): void {
    const serverNow = Date.now();
    for (const [id, client] of sseClients.entries()) {
      try {
        const payload = JSON.stringify({
          type: 'polls_snapshot',
          polls: buildSerializedList(client.voterKey),
          serverNow,
        });
        client.res.write(`event: polls\ndata: ${payload}\n\n`);
      } catch {
        clearInterval(client.heartbeat);
        sseClients.delete(id);
      }
    }
  }

  async function hydrateFromFirestore(force = false): Promise<void> {
    const now = Date.now();
    if (!force && hydrated && now - lastHydratedAt < 15 * 60_000) return;
    if (inflightHydrate) return inflightHydrate;

    inflightHydrate = (async () => {
      try {
        const pollsQuery = await listPollsFromFs();
        if (!pollsQuery.ok) {
          // Never wipe or overwrite cached polls when Firestore query fails
          return;
        }

        const docs = pollsQuery.docs;
        const voteFetches = await Promise.all(
          docs.map(async (d) => {
            const votesQuery = await listPollSubcollectionFromFs(d.id, 'votes');
            const voteMap = new Map<string, InternalVoteEntry>();
            if (votesQuery.ok) {
              for (const vd of votesQuery.docs) {
                const vk = String(vd.data.voterKey || vd.id || '').trim();
                const optId = String(vd.data.optionId || '').trim();
                const createdAt =
                  typeof vd.data.createdAt === 'number' && vd.data.createdAt > 0
                    ? vd.data.createdAt
                    : now;
                const updatedAt =
                  typeof vd.data.updatedAt === 'number' && vd.data.updatedAt > 0
                    ? vd.data.updatedAt
                    : createdAt;
                if (vk && optId) {
                  voteMap.set(vk, { optionId: optId, createdAt, updatedAt });
                }
              }
            }
            return { doc: d, votesOk: votesQuery.ok, voteMap };
          })
        );

        const prevCount = pollsById.size;
        const nextIds = new Set<string>();
        let changed = false;

        for (const { doc: d, votesOk, voteMap } of voteFetches) {
          const existing = pollsById.get(d.id);
          if (!votesOk && existing) {
            for (const [k, v] of existing.votes.entries()) {
              voteMap.set(k, v);
            }
          } else if (existing) {
            // Preserve very recent in-memory votes in case of read-after-write lag
            for (const [k, v] of existing.votes.entries()) {
              const fetched = voteMap.get(k);
              if (!fetched && now - v.updatedAt <= 10_000) {
                voteMap.set(k, v);
              }
            }
          }

          if (localDeletedPollIds.has(d.id)) {
            continue;
          }
          const parsed = parseInternalPoll(
            d.id,
            d.data,
            voteMap,
            existing?.feedback
          );
          if (parsed) {
            if (existing && localOnlyPollIds.has(d.id) && existing.updatedAt >= parsed.updatedAt) {
              nextIds.add(parsed.id);
              continue;
            }
            if (
              !existing ||
              existing.updatedAt !== parsed.updatedAt ||
              existing.status !== parsed.status ||
              existing.votes.size !== parsed.votes.size
            ) {
              changed = true;
            }
            pollsById.set(parsed.id, parsed);
            nextIds.add(parsed.id);
          }
        }

        // Only prune polls not in Firestore when the Firestore query succeeded
        for (const existingId of Array.from(pollsById.keys())) {
          if (!nextIds.has(existingId) && !localOnlyPollIds.has(existingId)) {
            const p = pollsById.get(existingId);
            if (!p || now - p.updatedAt > 10_000) {
              pollsById.delete(existingId);
              changed = true;
            }
          }
        }

        hydrated = true;
        lastHydratedAt = Date.now();

        if ((changed || pollsById.size !== prevCount) && sseClients.size > 0) {
          broadcastPollsUpdate();
        }
      } catch {
        // Keep existing in-memory cache if Firestore is temporarily unreachable
      } finally {
        inflightHydrate = null;
      }
    })();

    return inflightHydrate;
  }

  async function hydrateFeedbackForStaff(staffAuthToken: string): Promise<void> {
    if (!staffAuthToken || !firestoreRestDocBase) return;
    const pollIds = Array.from(pollsById.keys());
    await Promise.all(
      pollIds.map(async (pollId) => {
        const poll = pollsById.get(pollId);
        if (!poll) return;
        const fbQuery = await listPollSubcollectionFromFs(
          pollId,
          'feedback',
          staffAuthToken
        );
        if (!fbQuery.ok) return;
        for (const fd of fbQuery.docs) {
          const vk = String(fd.data.voterKey || fd.id || '').trim();
          const optionId = String(fd.data.optionId || '').trim();
          if (!vk || !optionId) continue;
          const responses = parseFeedbackResponsesList(fd.data.responses);
          const createdAt =
            typeof fd.data.createdAt === 'number' && fd.data.createdAt > 0
              ? fd.data.createdAt
              : poll.createdAt;
          const updatedAt =
            typeof fd.data.updatedAt === 'number' && fd.data.updatedAt > 0
              ? fd.data.updatedAt
              : createdAt;
          const existingFb = poll.feedback.get(vk);
          if (!existingFb || updatedAt >= existingFb.updatedAt) {
            poll.feedback.set(vk, {
              voterKey: vk,
              voterName: String(fd.data.voterName || '').slice(0, 120),
              optionId,
              responses,
              createdAt,
              updatedAt,
            });
          }
        }
      })
    );
  }

  async function verifyStaffCaller(req: Request): Promise<{
    uid: string;
    email: string;
    name: string;
    role: 'Admin' | 'Mod';
    firestoreAuthToken: string;
  } | null> {
    const token = extractAuthTokenFromRequest(req);
    if (!token) return null;

    if (token.startsWith('dlg.') && deps.staffBridge) {
      const delegated = deps.staffBridge.verifyDelegatedToken(token);
      if (!delegated) return null;
      return {
        uid: delegated.relayActorUid || delegated.uid,
        email: delegated.email,
        name: delegated.email.split('@')[0],
        role: delegated.role,
        firestoreAuthToken: delegated.relayToken,
      };
    }

    const verified = await verifyFirebaseIdToken(token, {
      projectId: deps.projectId,
      apiKey: deps.apiKey,
    });
    if (!verified || !verified.emailVerified) return null;

    if (verified.email === BOOTSTRAPPED_ADMIN_EMAIL) {
      return {
        uid: verified.uid,
        email: verified.email,
        name: verified.name || verified.email.split('@')[0],
        role: 'Admin',
        firestoreAuthToken: token,
      };
    }

    const key = emailToKey(verified.email);
    const adminDoc = await fetchFsDoc(`admins/${key}`, token);
    if (
      adminDoc.exists &&
      adminDoc.data &&
      (adminDoc.data.role === 'admin' || adminDoc.data.role === 'moderator')
    ) {
      return {
        uid: verified.uid,
        email: verified.email,
        name: verified.name || verified.email.split('@')[0],
        role: adminDoc.data.role === 'admin' ? 'Admin' : 'Mod',
        firestoreAuthToken: token,
      };
    }

    return null;
  }

  async function verifyVoter(
    req: Request,
    rawEmail: string
  ): Promise<{
    ok: boolean;
    status: number;
    error?: string;
    email: string;
    voterKey: string;
    voterName: string;
    firestoreAuthToken?: string;
  }> {
    const email = normalizeEmail(rawEmail);
    const voterKey = emailToKey(email);
    if (!isValidEmail(email) || !isValidDocId(voterKey)) {
      return {
        ok: false,
        status: 400,
        error: 'Valid email is required to vote.',
        email: '',
        voterKey: '',
        voterName: '',
      };
    }

    if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
      const token = extractAuthTokenFromRequest(req);
      const verified = await verifyFirebaseIdToken(token, {
        projectId: deps.projectId,
        apiKey: deps.apiKey,
      });
      if (!verified || !verified.emailVerified || verified.email !== BOOTSTRAPPED_ADMIN_EMAIL) {
        return {
          ok: false,
          status: 401,
          error: 'Sign in with Google as Owner to vote with this account.',
          email,
          voterKey,
          voterName: '',
        };
      }
      return {
        ok: true,
        status: 200,
        email,
        voterKey,
        voterName: verified.name || email.split('@')[0],
        firestoreAuthToken: token,
      };
    }

    const [wlDoc, userDoc, settingsDoc] = await Promise.all([
      fetchFsDoc(`whitelist/${voterKey}`),
      fetchFsDoc(`users/${voterKey}`),
      fetchFsDoc('siteConfig/settings'),
    ]);

    const rawWl: (Record<string, unknown> & { id: string }) | null =
      wlDoc.exists && wlDoc.data ? { id: wlDoc.id, ...wlDoc.data } : null;
    const rawUser: (Record<string, unknown> & { id: string }) | null =
      userDoc.exists && userDoc.data ? { id: userDoc.id, ...userDoc.data } : null;
    const rawSettings: Record<string, unknown> | null =
      settingsDoc.exists && settingsDoc.data ? settingsDoc.data : null;

    const overlaid = deps.staffBridge
      ? deps.staffBridge.applyOverlayToAccessCheck({
          email,
          emailKey: voterKey,
          whitelist: rawWl,
          user: rawUser,
          copyStrike: null,
          siteSettings: rawSettings,
          announcement: null,
          domainFilters: null,
          spotlight: null,
        })
      : {
          email,
          emailKey: voterKey,
          whitelist: rawWl,
          user: rawUser,
          copyStrike: null,
          siteSettings: rawSettings,
          announcement: null,
          domainFilters: null,
          spotlight: null,
        };

    const effectiveUser = overlaid.user;
    const effectiveWl = overlaid.whitelist;
    const effectiveSettings = overlaid.siteSettings;

    if (effectiveUser) {
      const bans = effectiveUser.bans as Record<string, unknown> | undefined;
      const exp = Number(effectiveUser.banExpiresAt || 0);
      const banActive = Boolean(bans?.full) && (exp === 0 || exp > Date.now());
      if (banActive) {
        return {
          ok: false,
          status: 403,
          error: 'Your account is currently restricted from voting.',
          email,
          voterKey,
          voterName: '',
        };
      }
    }

    const requireWhitelist = effectiveSettings
      ? effectiveSettings.requireWhitelist !== false
      : true;
    const isWhitelisted = Boolean(effectiveWl && effectiveWl.active === true);
    const isStaffProfile =
      Boolean(effectiveUser) &&
      (effectiveUser!.role === 'admin' || effectiveUser!.role === 'moderator');

    if (requireWhitelist && !isWhitelisted && !isStaffProfile) {
      return {
        ok: false,
        status: 403,
        error: 'Only approved adamx members can vote in live polls.',
        email,
        voterKey,
        voterName: '',
      };
    }

    const profileName =
      (effectiveUser && typeof effectiveUser.displayName === 'string'
        ? effectiveUser.displayName.trim()
        : '') ||
      (effectiveWl && typeof effectiveWl.displayName === 'string'
        ? effectiveWl.displayName.trim()
        : '') ||
      email.split('@')[0];

    return {
      ok: true,
      status: 200,
      email,
      voterKey,
      voterName: profileName.slice(0, 120),
    };
  }

  // Kick off initial hydration in background
  void hydrateFromFirestore(true);

  // 1. GET /api/polls — Public list of live & closed polls with aggregated counts & caller's own vote
  app.get('/api/polls', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const rawEmail = typeof req.query.email === 'string' ? req.query.email : '';
    const email = normalizeEmail(rawEmail);
    const voterKey = email && isValidEmail(email) ? emailToKey(email) : '';
    const forceRefresh = req.query.refresh === '1';

    await hydrateFromFirestore(forceRefresh);

    res.json({
      ok: true,
      polls: buildSerializedList(voterKey),
      serverNow: Date.now(),
    });
  });

  // 2. GET /api/polls/admin/results — Staff-only full poll results, individual ballots & written feedback
  app.get('/api/polls/admin/results', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const staff = await verifyStaffCaller(req);
    if (!staff) {
      res.status(403).json({
        ok: false,
        error: 'Verified Admin or Moderator session required to view detailed poll results.',
      });
      return;
    }

    const forceRefresh = req.query.refresh === '1';
    await hydrateFromFirestore(forceRefresh);
    await hydrateFeedbackForStaff(staff.firestoreAuthToken);

    const nowMs = Date.now();
    const staffKey = emailToKey(staff.email);
    const results: AdminPollResult[] = Array.from(pollsById.values())
      .map((p) => serializeAdminPollResult(p, staffKey, nowMs))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.effectiveStatus !== b.effectiveStatus) {
          return a.effectiveStatus === 'open' ? -1 : 1;
        }
        return b.createdAt - a.createdAt;
      });

    res.json({
      ok: true,
      results,
      serverNow: nowMs,
    });
  });

  // 3. GET /api/polls/stream — Real-time Server-Sent Events stream for instant live poll updates
  app.get('/api/polls/stream', async (req: Request, res: Response) => {
    if (sseClients.size >= MAX_SSE_CLIENTS) {
      res.status(503).json({ ok: false, error: 'Too many live poll connections' });
      return;
    }

    const rawEmail = typeof req.query.email === 'string' ? req.query.email : '';
    const email = normalizeEmail(rawEmail);
    const voterKey = email && isValidEmail(email) ? emailToKey(email) : '';

    await hydrateFromFirestore(false);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const clientId = crypto.randomBytes(8).toString('hex');
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(clientId);
      }
    }, 25_000);

    sseClients.set(clientId, { id: clientId, res, voterKey, heartbeat });

    const initialPayload = JSON.stringify({
      type: 'polls_snapshot',
      polls: buildSerializedList(voterKey),
      serverNow: Date.now(),
    });
    res.write(`event: polls\ndata: ${initialPayload}\n\n`);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(clientId);
    });
  });

  // 4. POST /api/polls — Create a new live poll with optional conditional follow-up questions (verified staff only)
  app.post('/api/polls', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const staff = await verifyStaffCaller(req);
    if (!staff) {
      res.status(403).json({ ok: false, error: 'Verified Admin or Moderator session required to create polls.' });
      return;
    }

    const body = parseJsonBody(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
      return;
    }

    const question = String(body.question || '').trim();
    if (question.length < 3 || question.length > 200) {
      res.status(400).json({ ok: false, error: 'Poll question must be between 3 and 200 characters.' });
      return;
    }

    const description = String(body.description || '').trim().slice(0, 300);
    const rawCategory = String(body.category || 'general') as PollCategory;
    const category: PollCategory = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'general';

    const rawOptions = Array.isArray(body.options) ? body.options : [];
    const cleanedLabels: string[] = [];
    const seenLabels = new Set<string>();
    for (const raw of rawOptions) {
      const label =
        typeof raw === 'string'
          ? raw.trim()
          : raw && typeof raw === 'object'
          ? String((raw as Record<string, unknown>).label || '').trim()
          : '';
      if (!label) continue;
      const truncated = label.slice(0, 100);
      const dedupeKey = truncated.toLowerCase();
      if (seenLabels.has(dedupeKey)) continue;
      seenLabels.add(dedupeKey);
      cleanedLabels.push(truncated);
      if (cleanedLabels.length >= 6) break;
    }

    if (cleanedLabels.length < 2) {
      res.status(400).json({ ok: false, error: 'Please provide at least 2 distinct poll options.' });
      return;
    }

    const options: PollOption[] = cleanedLabels.map((label, idx) => ({
      id: `opt_${idx + 1}`,
      label,
    }));
    const validOptionIds = new Set(options.map((o) => o.id));

    // Normalize optional follow-up questions (supports showForOptionId = 'all', 'opt_N', or numeric option index '0'..'5')
    const rawFollowUps = Array.isArray(body.followUpQuestions)
      ? body.followUpQuestions
      : [];
    const normalizedRawFollowUps = rawFollowUps.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const rec = item as Record<string, unknown>;
      let target = String(rec.showForOptionId || 'all').trim();
      if (/^[0-5]$/.test(target)) {
        const idx = Number(target);
        target = options[idx] ? options[idx].id : 'all';
      }
      return { ...rec, showForOptionId: target };
    });
    const followUpQuestions = parseFollowUpQuestionsList(
      normalizedRawFollowUps,
      validOptionIds
    );

    const pinned = Boolean(body.pinned);
    const allowVoteChange = body.allowVoteChange !== false;
    const durationMinutesRaw = Number(body.durationMinutes ?? 0);
    const durationMinutes =
      Number.isFinite(durationMinutesRaw) && durationMinutesRaw > 0
        ? Math.min(durationMinutesRaw, 30 * 24 * 60)
        : 0;
    const now = Date.now();
    const closesAt = durationMinutes > 0 ? now + Math.round(durationMinutes * 60 * 1000) : 0;

    const actorName = String(body.actorName || staff.name || staff.email.split('@')[0])
      .trim()
      .slice(0, 120) || 'Staff';

    const pollId = makePollId();
    const poll: InternalPoll = {
      id: pollId,
      question,
      description,
      category,
      options,
      followUpQuestions,
      status: 'open',
      pinned,
      allowVoteChange,
      closesAt,
      createdByUid: staff.uid,
      createdByName: actorName,
      createdByRole: staff.role,
      createdAt: now,
      updatedAt: now,
      votes: new Map<string, InternalVoteEntry>(),
      feedback: new Map<string, InternalFeedbackEntry>(),
    };

    if (firestoreDocNamePrefix && staff.firestoreAuthToken) {
      const commitRes = await commitFsWrites(
        [
          {
            update: {
              name: `${firestoreDocNamePrefix}/polls/${pollId}`,
              fields: {
                question: { stringValue: poll.question },
                description: { stringValue: poll.description },
                category: { stringValue: poll.category },
                options: encodePollOptionsFirestore(poll.options),
                followUpQuestions: encodeFollowUpQuestionsFirestore(poll.followUpQuestions),
                status: { stringValue: poll.status },
                pinned: { booleanValue: poll.pinned },
                allowVoteChange: { booleanValue: poll.allowVoteChange },
                closesAt: { integerValue: String(poll.closesAt) },
                createdByUid: { stringValue: poll.createdByUid },
                createdByName: { stringValue: poll.createdByName },
                createdByRole: { stringValue: poll.createdByRole },
              },
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ],
        staff.firestoreAuthToken
      );

      if (!commitRes.ok) {
        res.status(commitRes.status === 403 ? 403 : 502).json({
          ok: false,
          error:
            commitRes.status === 403
              ? 'Permission denied while saving poll. Ensure your staff verification is active.'
              : 'Unable to save poll to database. Please try again.',
        });
        return;
      }
    }

    if (!staff.firestoreAuthToken) {
      localOnlyPollIds.add(pollId);
    }
    localDeletedPollIds.delete(pollId);
    pollsById.set(pollId, poll);
    broadcastPollsUpdate();

    const voterKey = emailToKey(staff.email);
    res.status(201).json({
      ok: true,
      poll: serializePoll(poll, voterKey),
    });
  });

  // 5. PATCH /api/polls/:pollId — Pin/unpin, close/reopen, or edit poll settings (verified staff only)
  app.patch('/api/polls/:pollId', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const staff = await verifyStaffCaller(req);
    if (!staff) {
      res.status(403).json({ ok: false, error: 'Verified Admin or Moderator session required.' });
      return;
    }

    const pollId = String(req.params.pollId || '').trim();
    if (!isValidDocId(pollId)) {
      res.status(400).json({ ok: false, error: 'Invalid poll ID.' });
      return;
    }

    await hydrateFromFirestore(false);
    const existing = pollsById.get(pollId);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Poll not found.' });
      return;
    }

    const body = parseJsonBody(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
      return;
    }

    const nextQuestion =
      typeof body.question === 'string' ? body.question.trim() : existing.question;
    if (nextQuestion.length < 3 || nextQuestion.length > 200) {
      res.status(400).json({ ok: false, error: 'Question must be between 3 and 200 characters.' });
      return;
    }
    const nextDescription =
      typeof body.description === 'string'
        ? body.description.trim().slice(0, 300)
        : existing.description;
    const rawCat =
      typeof body.category === 'string' ? (body.category as PollCategory) : existing.category;
    const nextCategory: PollCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : existing.category;
    const nextStatus: PollStatus =
      body.status === 'closed'
        ? 'closed'
        : body.status === 'open'
        ? 'open'
        : existing.status;
    const nextPinned =
      typeof body.pinned === 'boolean' ? body.pinned : existing.pinned;
    const nextAllowVoteChange =
      typeof body.allowVoteChange === 'boolean'
        ? body.allowVoteChange
        : existing.allowVoteChange;

    let nextClosesAt = existing.closesAt;
    if (typeof body.closesAt === 'number' && Number.isFinite(body.closesAt) && body.closesAt >= 0) {
      nextClosesAt = Math.round(body.closesAt);
    } else if (nextStatus === 'open' && existing.closesAt > 0 && existing.closesAt <= Date.now()) {
      nextClosesAt = 0;
    }

    if (firestoreDocNamePrefix && staff.firestoreAuthToken) {
      const commitRes = await commitFsWrites(
        [
          {
            update: {
              name: `${firestoreDocNamePrefix}/polls/${pollId}`,
              fields: {
                question: { stringValue: nextQuestion },
                description: { stringValue: nextDescription },
                category: { stringValue: nextCategory },
                status: { stringValue: nextStatus },
                pinned: { booleanValue: nextPinned },
                allowVoteChange: { booleanValue: nextAllowVoteChange },
                closesAt: { integerValue: String(nextClosesAt) },
              },
            },
            updateMask: {
              fieldPaths: [
                'question',
                'description',
                'category',
                'status',
                'pinned',
                'allowVoteChange',
                'closesAt',
              ],
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
        staff.firestoreAuthToken
      );

      if (!commitRes.ok) {
        res.status(commitRes.status === 403 ? 403 : 502).json({
          ok: false,
          error: 'Unable to update poll in database.',
        });
        return;
      }
    }

    existing.question = nextQuestion;
    existing.description = nextDescription;
    existing.category = nextCategory;
    existing.status = nextStatus;
    existing.pinned = nextPinned;
    existing.allowVoteChange = nextAllowVoteChange;
    existing.closesAt = nextClosesAt;
    existing.updatedAt = Date.now();
    if (!staff.firestoreAuthToken) {
      localOnlyPollIds.add(pollId);
    }

    broadcastPollsUpdate();
    res.json({ ok: true, poll: serializePoll(existing, emailToKey(staff.email)) });
  });

  // 6. DELETE /api/polls/:pollId — Remove a poll, its vote ballots & its feedback subdocs (verified staff only)
  app.delete('/api/polls/:pollId', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const staff = await verifyStaffCaller(req);
    if (!staff) {
      res.status(403).json({ ok: false, error: 'Verified Admin or Moderator session required.' });
      return;
    }

    const pollId = String(req.params.pollId || '').trim();
    if (!isValidDocId(pollId)) {
      res.status(400).json({ ok: false, error: 'Invalid poll ID.' });
      return;
    }

    await hydrateFromFirestore(false);
    const existing = pollsById.get(pollId);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Poll not found.' });
      return;
    }

    if (firestoreDocNamePrefix && staff.firestoreAuthToken) {
      const feedbackQuery = await listPollSubcollectionFromFs(
        pollId,
        'feedback',
        staff.firestoreAuthToken
      );
      const feedbackKeys = new Set<string>([
        ...existing.feedback.keys(),
        ...feedbackQuery.docs.map((d) => d.id),
      ]);

      const writes: unknown[] = [];
      for (const voterKey of existing.votes.keys()) {
        if (isValidDocId(voterKey)) {
          writes.push({
            delete: `${firestoreDocNamePrefix}/polls/${pollId}/votes/${voterKey}`,
          });
        }
      }
      for (const voterKey of feedbackKeys) {
        if (isValidDocId(voterKey)) {
          writes.push({
            delete: `${firestoreDocNamePrefix}/polls/${pollId}/feedback/${voterKey}`,
          });
        }
      }
      writes.push({
        delete: `${firestoreDocNamePrefix}/polls/${pollId}`,
      });

      const commitRes = await commitFsWrites(writes, staff.firestoreAuthToken);
      if (!commitRes.ok) {
        res.status(commitRes.status === 403 ? 403 : 502).json({
          ok: false,
          error: 'Unable to delete poll from database.',
        });
        return;
      }
    }

    if (!staff.firestoreAuthToken) {
      localDeletedPollIds.add(pollId);
    }
    localOnlyPollIds.delete(pollId);
    pollsById.delete(pollId);
    broadcastPollsUpdate();
    res.json({ ok: true, pollId });
  });

  // 7. POST /api/polls/:pollId/vote — Cast/switch a vote & optionally submit follow-up answers in real time
  app.post('/api/polls/:pollId/vote', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const pollId = String(req.params.pollId || '').trim();
    if (!isValidDocId(pollId)) {
      res.status(400).json({ ok: false, error: 'Invalid poll ID.' });
      return;
    }

    const body = parseJsonBody(req);
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
      return;
    }

    const optionId = String(body.optionId || '').trim();
    if (!isValidDocId(optionId) || optionId.length > 32) {
      res.status(400).json({ ok: false, error: 'Invalid poll option.' });
      return;
    }

    const voter = await verifyVoter(req, String(body.email || ''));
    if (!voter.ok) {
      res.status(voter.status).json({ ok: false, error: voter.error });
      return;
    }

    await hydrateFromFirestore(false);
    const poll = pollsById.get(pollId);
    if (!poll) {
      res.status(404).json({ ok: false, error: 'Poll not found.' });
      return;
    }

    const now = Date.now();
    if (poll.status === 'closed' || (poll.closesAt > 0 && poll.closesAt <= now)) {
      res.status(409).json({ ok: false, error: 'This poll is closed and no longer accepting votes.' });
      return;
    }

    const validOption = poll.options.some((o) => o.id === optionId);
    if (!validOption) {
      res.status(400).json({ ok: false, error: 'Selected option does not exist on this poll.' });
      return;
    }

    // Validate follow-up answers matching the chosen option
    const applicableQuestions = poll.followUpQuestions.filter(
      (q) => q.showForOptionId === 'all' || q.showForOptionId === optionId
    );
    const rawAnswersMap = new Map<string, string>();
    if (Array.isArray(body.responses)) {
      for (const item of body.responses) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const qId = String(rec.questionId || '').trim();
        const ans = String(rec.answer || '').trim().slice(0, 600);
        if (qId) rawAnswersMap.set(qId, ans);
      }
    }

    const cleanedResponses: PollFeedbackItem[] = [];
    for (const q of applicableQuestions) {
      const answer = (rawAnswersMap.get(q.id) || '').trim();
      if (q.required && !answer) {
        res.status(400).json({
          ok: false,
          error: `Please answer: "${q.prompt}"`,
        });
        return;
      }
      if (answer) {
        cleanedResponses.push({
          questionId: q.id,
          prompt: q.prompt,
          answer,
        });
      }
    }

    const previousVote = poll.votes.get(voter.voterKey) ?? null;
    const previousFeedback = poll.feedback.get(voter.voterKey) ?? null;
    const isSameOption = previousVote?.optionId === optionId;
    const feedbackProvided = cleanedResponses.length > 0;
    const shouldWriteFeedback = feedbackProvided || Boolean(previousFeedback);

    if (previousVote && !poll.allowVoteChange) {
      // Allow adding initial feedback once if they hadn't submitted feedback yet, otherwise lock
      if (!isSameOption || previousFeedback) {
        res.status(409).json({
          ok: false,
          error: 'Vote changes are locked on this poll.',
        });
        return;
      }
    }

    const resolvedVoterName =
      String(body.voterName || voter.voterName || voter.email.split('@')[0])
        .trim()
        .slice(0, 120) || 'Member';

    if (firestoreDocNamePrefix) {
      const buildVoteWrites = (useFeedbackUpdate: boolean): unknown[] => {
        const writes: unknown[] = [];

        if (!isSameOption) {
          const voteDocName = `${firestoreDocNamePrefix}/polls/${pollId}/votes/${voter.voterKey}`;
          writes.push(
            previousVote
              ? {
                  update: {
                    name: voteDocName,
                    fields: {
                      optionId: { stringValue: optionId },
                    },
                  },
                  updateMask: {
                    fieldPaths: ['optionId'],
                  },
                  updateTransforms: [
                    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                  ],
                }
              : {
                  update: {
                    name: voteDocName,
                    fields: {
                      pollId: { stringValue: pollId },
                      voterKey: { stringValue: voter.voterKey },
                      optionId: { stringValue: optionId },
                    },
                  },
                  updateTransforms: [
                    { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                  ],
                }
          );
        }

        if (shouldWriteFeedback) {
          const fbDocName = `${firestoreDocNamePrefix}/polls/${pollId}/feedback/${voter.voterKey}`;
          writes.push(
            useFeedbackUpdate
              ? {
                  update: {
                    name: fbDocName,
                    fields: {
                      voterName: { stringValue: resolvedVoterName },
                      optionId: { stringValue: optionId },
                      responses: encodeFeedbackResponsesFirestore(cleanedResponses),
                    },
                  },
                  updateMask: {
                    fieldPaths: ['voterName', 'optionId', 'responses'],
                  },
                  updateTransforms: [
                    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                  ],
                }
              : {
                  update: {
                    name: fbDocName,
                    fields: {
                      pollId: { stringValue: pollId },
                      voterKey: { stringValue: voter.voterKey },
                      voterName: { stringValue: resolvedVoterName },
                      optionId: { stringValue: optionId },
                      responses: encodeFeedbackResponsesFirestore(cleanedResponses),
                    },
                  },
                  updateTransforms: [
                    { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                  ],
                }
          );
        }

        return writes;
      };

      const initialWrites = buildVoteWrites(Boolean(previousFeedback));
      if (initialWrites.length > 0) {
        let commitRes = await commitFsWrites(initialWrites, voter.firestoreAuthToken);
        // If server restarted and feedback doc already exists in Firestore, retry using update mask
        if (
          !commitRes.ok &&
          commitRes.status === 403 &&
          shouldWriteFeedback &&
          !previousFeedback
        ) {
          commitRes = await commitFsWrites(buildVoteWrites(true), voter.firestoreAuthToken);
        }
        if (!commitRes.ok && commitRes.status !== 429 && commitRes.status !== 403) {
          res.status(502).json({
            ok: false,
            error: 'Unable to record your vote right now. Please try again.',
          });
          return;
        }
        if (!commitRes.ok && (commitRes.status === 429 || commitRes.status === 403)) {
          console.warn('[pollsServer] Delivering server-approved poll vote live in memory (Firestore status:', commitRes.status, ')');
        }
      }
    }

    poll.votes.set(voter.voterKey, {
      optionId,
      createdAt: previousVote?.createdAt || now,
      updatedAt: now,
    });

    if (shouldWriteFeedback) {
      poll.feedback.set(voter.voterKey, {
        voterKey: voter.voterKey,
        voterName: resolvedVoterName,
        optionId,
        responses: cleanedResponses,
        createdAt: previousFeedback?.createdAt || now,
        updatedAt: now,
      });
    }

    broadcastPollsUpdate();

    res.json({
      ok: true,
      poll: serializePoll(poll, voter.voterKey, Date.now()),
    });
  });

  return {
    hydrateFromFirestore,
    broadcastPollsUpdate,
  };
}
