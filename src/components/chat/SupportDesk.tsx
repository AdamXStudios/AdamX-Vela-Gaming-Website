import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Bug,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Gamepad2,
  Globe,
  Headphones,
  ImagePlus,
  Inbox,
  KeyRound,
  LifeBuoy,
  ListChecks,
  Loader2,
  Monitor,
  Radar,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { emailToKey, normalizeEmail } from '../../lib/adamxService';
import {
  buildDiagnosticReportText,
  captureScreenOrTabScreenshot,
  captureWorkspaceScreenshot,
  collectClientDiagnostics,
  getLatestAutoErrorScreenshot,
  screenshotFromFileOrBlob,
  subscribeDiagnostics,
  type CapturedScreenshot,
  type ClientDiagnosticsSnapshot,
  type SupportRepairActionId,
} from '../../lib/supportDiagnostics';
import {
  createSupportTicket,
  deleteSupportTicket,
  fetchServerDiagnostics,
  fetchSupportTickets,
  formatRelativeSupportTime,
  postSupportTicketMessage,
  sendSupportBotMessage,
  subscribeSupportStream,
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_STATUS_LABELS,
  SUPPORT_URGENCY_LABELS,
  updateSupportTicket,
  type BotChatMessage,
  type ServerDiagnosticsResponse,
  type SupportCategory,
  type SupportTicket,
  type SupportTicketStatus,
  type SupportTriageDraft,
  type SupportUrgency,
  type UrlDoctorResponse,
} from '../../lib/supportService';
import { SupportSmartToolsPanel } from './SupportSmartToolsPanel';

export type SupportWorkspaceTab = 'assistant' | 'my-tickets' | 'staff-queue';

interface SupportDeskProps {
  mode: 'public' | 'admin';
  currentUserEmail: string;
  currentUserName: string;
  isVerifiedModerator: boolean;
  activeTab: SupportWorkspaceTab;
  onChangeTab: (tab: SupportWorkspaceTab) => void;
  onFlashToast: (kind: 'ok' | 'err', text: string) => void;
  onExecuteRepairAction?: (actionId: SupportRepairActionId) => Promise<string> | string;
}

const STARTER_OPTIONS: Array<{
  id: string;
  label: string;
  subtitle: string;
  category: SupportCategory;
  prompt: string;
  urgency?: SupportUrgency;
  escalateDirect?: boolean;
}> = [
  {
    id: 'proxy',
    label: 'Site or proxy not loading',
    subtitle: 'Blank screen, login issue, or blocked page',
    category: 'proxy_site',
    prompt: 'A website is not loading properly in the adamx proxy.',
  },
  {
    id: 'games',
    label: 'Game issue or broken game',
    subtitle: 'Stuck loading, controls, or missing save',
    category: 'games',
    prompt: 'One of the games in adamx is not working properly.',
  },
  {
    id: 'account',
    label: 'Account, whitelist, or appeal',
    subtitle: 'Access request, role question, or chat restriction',
    category: 'account_whitelist',
    prompt: 'I need help with my account, whitelist access, or a restriction.',
    urgency: 'high',
  },
  {
    id: 'stealth',
    label: 'Panic disguise or setup help',
    subtitle: 'about:blank stealth, Panic Key, or themes',
    category: 'stealth_setup',
    prompt: 'I have a question about Panic Disguise, about:blank stealth, or Setup.',
  },
  {
    id: 'bug',
    label: 'Report a bug or chat/poll issue',
    subtitle: 'Something broke or looks off in adamx',
    category: 'bug_report',
    prompt: 'I want to report a bug or issue in adamx.',
  },
  {
    id: 'human',
    label: 'Talk to a human Admin / Mod',
    subtitle: 'Skip bot troubleshooting & hand off with summary',
    category: 'other',
    prompt: 'I would like to talk to a human admin or moderator.',
    escalateDirect: true,
  },
];

const INITIAL_TRIAGE: SupportTriageDraft = {
  category: 'other',
  urgency: 'normal',
  accountOrItem: '',
  summary: '',
};

function makeGreetingMessage(displayName: string): BotChatMessage {
  const safeName = displayName.trim() || 'there';
  return {
    id: 'bot_greeting',
    sender: 'bot',
    text: `Hi ${safeName}! I'm the adamx AI Support Engineer. I automatically watch for app & network errors, inspect screenshots of broken pages or games, test blocked websites live, and run one-click repairs for you. Snap a screenshot, pick an option below, or tell me what's going wrong.`,
    createdAt: Date.now(),
  };
}

function getCategoryIcon(category: SupportCategory) {
  switch (category) {
    case 'proxy_site':
      return Globe;
    case 'games':
      return Gamepad2;
    case 'account_whitelist':
      return KeyRound;
    case 'stealth_setup':
      return Shield;
    case 'bug_report':
      return Bug;
    default:
      return LifeBuoy;
  }
}

function getStatusAccent(status: SupportTicketStatus): {
  dot: string;
  text: string;
  surface: string;
} {
  if (status === 'in_progress') {
    return {
      dot: 'bg-sky-500',
      text: 'text-sky-700 dark:text-sky-300',
      surface: 'bg-sky-500/10 border-sky-500/25',
    };
  }
  if (status === 'resolved') {
    return {
      dot: 'bg-emerald-500',
      text: 'text-emerald-700 dark:text-emerald-300',
      surface: 'bg-emerald-500/10 border-emerald-500/25',
    };
  }
  return {
    dot: 'bg-amber-500',
    text: 'text-amber-700 dark:text-amber-300',
    surface: 'bg-amber-500/10 border-amber-500/25',
  };
}

function getUrgencyColor(urgency: SupportUrgency): string {
  switch (urgency) {
    case 'urgent':
      return 'text-rose-600 dark:text-rose-400';
    case 'high':
      return 'text-amber-600 dark:text-amber-400';
    case 'low':
      return 'text-zinc-500 dark:text-zinc-400';
    default:
      return 'text-zinc-700 dark:text-zinc-300';
  }
}

export function SupportDesk({
  mode,
  currentUserEmail,
  currentUserName,
  isVerifiedModerator,
  activeTab,
  onChangeTab,
  onFlashToast,
  onExecuteRepairAction,
}: SupportDeskProps) {
  const normalizedEmail = normalizeEmail(currentUserEmail);
  const ownUserKey = normalizedEmail ? emailToKey(normalizedEmail) : '';
  const displayName = currentUserName || normalizedEmail.split('@')[0] || 'Member';

  // --- Bot Triage Session State ---
  const [botMessages, setBotMessages] = useState<BotChatMessage[]>(() => [
    makeGreetingMessage(displayName),
  ]);
  const [botDraft, setBotDraft] = useState('');
  const [botThinking, setBotThinking] = useState(false);
  const [botError, setBotError] = useState<string | null>(null);
  const [triage, setTriage] = useState<SupportTriageDraft>(INITIAL_TRIAGE);
  const [readyToLog, setReadyToLog] = useState(false);
  const [needsHandoff, setNeedsHandoff] = useState(false);
  const [handoffReason, setHandoffReason] = useState('');
  const [recommendedNextSteps, setRecommendedNextSteps] = useState('');
  const [creatingTicket, setCreatingTicket] = useState(false);

  // --- Vision Screenshot, Autonomous Diagnostics & Interactive Checklist State ---
  const [pendingScreenshot, setPendingScreenshot] = useState<CapturedScreenshot | null>(null);
  const [capturingShot, setCapturingShot] = useState(false);
  const [lightboxShotUrl, setLightboxShotUrl] = useState<string | null>(null);
  const [clientDiag, setClientDiag] = useState<ClientDiagnosticsSnapshot>(() =>
    collectClientDiagnostics()
  );
  const [serverDiag, setServerDiag] = useState<ServerDiagnosticsResponse | null>(null);
  const [scanningDiag, setScanningDiag] = useState(false);
  const [autoErrorShot, setAutoErrorShot] = useState<CapturedScreenshot | null>(() =>
    getLatestAutoErrorScreenshot()
  );
  const [rightSidebarTab, setRightSidebarTab] = useState<'tools' | 'triage'>('tools');
  const [busyActionId, setBusyActionId] = useState<SupportRepairActionId | null>(null);
  const [completedSteps, setCompletedSteps] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // --- Live Ticket State ---
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [sseConnected, setSseConnected] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicketStatus | 'escalated'>('all');
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [updatingTicket, setUpdatingTicket] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');

  const botEndRef = useRef<HTMLDivElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const defaultTabAppliedRef = useRef(false);

  // In Admin Panel mode, jump verified staff straight into Staff Queue once
  useEffect(() => {
    if (!defaultTabAppliedRef.current && mode === 'admin' && isVerifiedModerator) {
      defaultTabAppliedRef.current = true;
      onChangeTab('staff-queue');
    }
  }, [mode, isVerifiedModerator, onChangeTab]);

  // If staff verification is revoked while on staff-queue, move back to assistant
  useEffect(() => {
    if (!isVerifiedModerator && activeTab === 'staff-queue') {
      onChangeTab('assistant');
    }
  }, [isVerifiedModerator, activeTab, onChangeTab]);

  // Hydrate & subscribe to live support tickets via scoped SSE (with automatic polling fallback for school firewalls)
  const upsertTicketInList = useCallback((incoming: SupportTicket) => {
    setTickets((prev) => {
      const rest = prev.filter((t) => t.id !== incoming.id);
      return [incoming, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }, []);

  const refreshTickets = useCallback(async (forceRefresh = true) => {
    if (!normalizedEmail) return;
    try {
      const list = await fetchSupportTickets({
        email: normalizedEmail,
        scope: isVerifiedModerator ? 'all' : 'mine',
        includeStaffToken: isVerifiedModerator,
        refresh: forceRefresh,
      });
      setTickets(list);
    } catch {
      // Keep current ticket cache
    } finally {
      setTicketsLoading(false);
    }
  }, [normalizedEmail, isVerifiedModerator]);

  useEffect(() => {
    if (!normalizedEmail) return;
    setTicketsLoading(true);
    void refreshTickets(true);

    const unsub = subscribeSupportStream({
      email: normalizedEmail,
      isStaff: isVerifiedModerator,
      onSnapshot: (list) => {
        setTickets(list);
        setTicketsLoading(false);
      },
      onTicketUpserted: upsertTicketInList,
      onTicketDeleted: (deletedId) => {
        setTickets((prev) => prev.filter((t) => t.id !== deletedId));
        setSelectedTicketId((prev) => (prev === deletedId ? null : prev));
      },
      onConnectionChange: setSseConnected,
    });

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshTickets(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      unsub();
    };
  }, [normalizedEmail, isVerifiedModerator, refreshTickets, upsertTicketInList]);

  // Silent REST polling fallback when school networks block or buffer EventSource (SSE) streams
  useEffect(() => {
    if (!normalizedEmail || sseConnected) return;
    const pollMs = activeTab === 'assistant' ? 15_000 : 5_000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshTickets(false);
      }
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [normalizedEmail, sseConnected, activeTab, refreshTickets]);

  useEffect(() => {
    botEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [botMessages.length, botThinking]);

  const myTickets = useMemo(
    () => tickets.filter((t) => t.userKey === ownUserKey),
    [tickets, ownUserKey]
  );

  const openMyCount = useMemo(
    () => myTickets.filter((t) => t.status !== 'resolved').length,
    [myTickets]
  );

  const openStaffCount = useMemo(
    () => tickets.filter((t) => t.status !== 'resolved').length,
    [tickets]
  );

  const visibleTicketList = useMemo(() => {
    const base = activeTab === 'staff-queue' && isVerifiedModerator ? tickets : myTickets;
    if (statusFilter === 'all') return base;
    if (statusFilter === 'escalated') {
      return base.filter((t) => t.escalatedToHuman && t.status !== 'resolved');
    }
    return base.filter((t) => t.status === statusFilter);
  }, [activeTab, isVerifiedModerator, tickets, myTickets, statusFilter]);

  const selectedTicket = useMemo(() => {
    if (!selectedTicketId) return visibleTicketList[0] ?? null;
    return (
      visibleTicketList.find((t) => t.id === selectedTicketId) ??
      tickets.find((t) => t.id === selectedTicketId) ??
      visibleTicketList[0] ??
      null
    );
  }, [selectedTicketId, visibleTicketList, tickets]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedTicket?.messages.length, selectedTicket?.id]);

  // --- Autonomous Diagnostics Subscription & Server Health Scan ---
  const runFullDiagnosticsScan = useCallback(async () => {
    setScanningDiag(true);
    setClientDiag(collectClientDiagnostics());
    setAutoErrorShot(getLatestAutoErrorScreenshot());
    try {
      const serverRes = await fetchServerDiagnostics(normalizedEmail);
      setServerDiag(serverRes);
    } catch {
      // Keep prior server snapshot if offline
    } finally {
      setScanningDiag(false);
    }
  }, [normalizedEmail]);

  useEffect(() => {
    void runFullDiagnosticsScan();
    const unsubDiag = subscribeDiagnostics(() => {
      setClientDiag(collectClientDiagnostics());
      setAutoErrorShot(getLatestAutoErrorScreenshot());
    });
    return unsubDiag;
  }, [runFullDiagnosticsScan]);

  // --- One-Click Self-Repair Action Runner ---
  const handleRunRepairAction = useCallback(
    async (actionId: SupportRepairActionId) => {
      if (busyActionId) return;
      setBusyActionId(actionId);
      try {
        let outcome = '';
        if (onExecuteRepairAction) {
          outcome = await onExecuteRepairAction(actionId);
        } else {
          if (actionId === 'reset_proxy_session') {
            await fetch('/api/proxy-session/reset', { method: 'POST', credentials: 'same-origin' });
            outcome = 'Proxy session & cookies reset cleanly.';
          } else if (actionId === 'clear_stale_cache') {
            if ('caches' in window) {
              const keys = await caches.keys().catch(() => []);
              await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
            }
            outcome = 'Cleared browser caches while keeping your login safe.';
          } else if (actionId === 'resync_access') {
            if (normalizedEmail) {
              await fetch(`/api/access-check?email=${encodeURIComponent(normalizedEmail)}`, {
                cache: 'no-store',
              }).catch(() => null);
            }
            outcome = 'Re-synced account access and settings.';
          } else if (actionId === 'reload_app') {
            window.setTimeout(() => window.location.reload(), 300);
            outcome = 'Reloading adamx cleanly...';
          } else {
            outcome = 'Open the main Support tab outside Admin Panel to run this workspace shortcut.';
          }
        }
        onFlashToast('ok', outcome || 'Repair action completed.');
        void runFullDiagnosticsScan();
      } catch (err) {
        onFlashToast(
          'err',
          err instanceof Error ? err.message : 'Could not run that repair action.'
        );
      } finally {
        setBusyActionId(null);
      }
    },
    [busyActionId, normalizedEmail, onExecuteRepairAction, onFlashToast, runFullDiagnosticsScan]
  );

  // --- Error Screenshot Capture Handlers ---
  const handleSnapWorkspace = useCallback(async () => {
    if (capturingShot) return;
    setCapturingShot(true);
    try {
      const shot = await captureWorkspaceScreenshot({
        source: 'workspace',
        label: 'App Error Snapshot',
      });
      setPendingScreenshot(shot);
      onFlashToast('ok', 'Captured app screenshot! Hit Send to let AI inspect it.');
    } catch (err) {
      onFlashToast(
        'err',
        err instanceof Error ? err.message : 'Could not capture workspace screenshot.'
      );
    } finally {
      setCapturingShot(false);
    }
  }, [capturingShot, onFlashToast]);

  const handleSnapScreen = useCallback(async () => {
    if (capturingShot) return;
    setCapturingShot(true);
    try {
      const shot = await captureScreenOrTabScreenshot();
      setPendingScreenshot(shot);
      onFlashToast('ok', 'Captured live tab/screen! Hit Send to let AI inspect it.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Screen capture canceled.';
      if (!/cancel|abort|permission/i.test(msg)) {
        onFlashToast('err', msg);
      }
    } finally {
      setCapturingShot(false);
    }
  }, [capturingShot, onFlashToast]);

  const handleUploadScreenshotFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onFlashToast('err', 'Please pick an image screenshot (PNG, JPG, or WebP).');
      return;
    }
    setCapturingShot(true);
    try {
      const shot = await screenshotFromFileOrBlob(file, 'upload', file.name.slice(0, 60));
      setPendingScreenshot(shot);
      onFlashToast('ok', 'Screenshot attached! Hit Send so AI can diagnose it.');
    } catch (err) {
      onFlashToast(
        'err',
        err instanceof Error ? err.message : 'Could not load that image.'
      );
    } finally {
      setCapturingShot(false);
    }
  };

  const handleComposerPaste = async (e: ClipboardEvent<HTMLInputElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (!imgItem) return;
    const blob = imgItem.getAsFile();
    if (!blob) return;
    e.preventDefault();
    setCapturingShot(true);
    try {
      const shot = await screenshotFromFileOrBlob(blob, 'paste', 'Pasted Error Screenshot');
      setPendingScreenshot(shot);
      onFlashToast('ok', 'Pasted screenshot attached! Press Send to diagnose it.');
    } catch {
      onFlashToast('err', 'Could not read the pasted image.');
    } finally {
      setCapturingShot(false);
    }
  };

  // --- Bot Interaction Handlers ---

  const submitToBot = async (
    text: string,
    overrideTriage?: Partial<SupportTriageDraft>,
    directEscalate = false,
    explicitScreenshot?: CapturedScreenshot | null
  ) => {
    const activeShot = explicitScreenshot !== undefined ? explicitScreenshot : pendingScreenshot;
    const cleaned =
      text.trim() ||
      (activeShot ? 'Inspect this error screenshot and tell me what broke and how to fix it.' : '');
    if (!cleaned || botThinking || !normalizedEmail) return;

    setBotError(null);
    const nextTriage: SupportTriageDraft = {
      ...triage,
      ...overrideTriage,
    };
    setTriage(nextTriage);

    const freshClientDiag = collectClientDiagnostics();
    setClientDiag(freshClientDiag);

    const userEntry: BotChatMessage = {
      id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sender: 'user',
      text: cleaned,
      createdAt: Date.now(),
      screenshotDataUrl: activeShot?.dataUrl,
      screenshotLabel: activeShot?.label,
    };

    const historyForApi = botMessages
      .filter((m) => m.id !== 'bot_greeting')
      .map((m) => ({ sender: m.sender, text: m.text }));

    setBotMessages((prev) => [...prev, userEntry]);
    setBotDraft('');
    if (explicitScreenshot === undefined) {
      setPendingScreenshot(null);
    }
    setBotThinking(true);

    try {
      const res = await sendSupportBotMessage({
        email: normalizedEmail,
        username: displayName,
        message: cleaned,
        history: historyForApi,
        triage: nextTriage,
        screenshot: activeShot
          ? {
              base64: activeShot.base64,
              mimeType: activeShot.mimeType,
              label: activeShot.label,
            }
          : null,
        diagnostics: freshClientDiag,
        includeStaffToken: isVerifiedModerator,
      });

      setTriage(res.triage);
      setReadyToLog(res.readyToCreateTicket);
      if (res.needsHumanHandoff || directEscalate) {
        setNeedsHandoff(true);
        setHandoffReason(
          res.handoffReason || 'Requested human staff assistance with full triage context.'
        );
      }
      if (res.recommendedNextSteps) {
        setRecommendedNextSteps(res.recommendedNextSteps);
      }

      setBotMessages((prev) => [
        ...prev,
        {
          id: `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sender: 'bot',
          text: res.reply,
          createdAt: Date.now(),
          visualDiagnosis: res.visualDiagnosis,
          detectedIssues: res.detectedIssues,
          actionSteps: res.actionSteps,
          recommendedActions: res.recommendedActions,
          quickReplies: res.suggestedQuickReplies,
          handoffSuggested: res.needsHumanHandoff || directEscalate,
          handoffReason: res.handoffReason,
          resolvedByBot: res.issueResolvedByBot,
        },
      ]);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not reach the AI Support Assistant right now.';
      setBotError(message);
      setReadyToLog(true);
      if (!nextTriage.summary) {
        setTriage((prev) => ({ ...prev, summary: cleaned.slice(0, 600) }));
      }
    } finally {
      setBotThinking(false);
    }
  };

  const handleDiagnoseAllProblems = async () => {
    const fresh = collectClientDiagnostics();
    setClientDiag(fresh);
    let shotToSend = pendingScreenshot || autoErrorShot;
    if (!shotToSend) {
      try {
        shotToSend = await captureWorkspaceScreenshot({
          source: 'workspace',
          label: 'Auto-Diagnostic Snapshot',
        });
      } catch {
        shotToSend = null;
      }
    }
    const serverAlerts = (serverDiag?.checks || [])
      .filter((c) => c.status !== 'ok')
      .map((c) => `${c.label}: ${c.detail}`);
    const prompt = [
      'Run a complete root-cause diagnosis on all auto-detected problems in my session and give me exact one-click fixes.',
      serverAlerts.length > 0 ? `Server alerts: ${serverAlerts.join(' | ')}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    void submitToBot(prompt, { urgency: 'high' }, false, shotToSend);
  };

  const handleAskAiAboutUrl = (result: UrlDoctorResponse) => {
    const prompt = `I tested ${result.url} with the Live Website Doctor. Result: verdict=${result.verdict}, HTTP ${result.statusCode} in ${result.latencyMs}ms. ${result.explanation} What is the best way to get this site working in adamx?`;
    void submitToBot(prompt, {
      category: 'proxy_site',
      accountOrItem: result.host,
    });
  };

  const handleBotSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitToBot(botDraft);
  };

  const handleResetAssistant = () => {
    setBotMessages([makeGreetingMessage(displayName)]);
    setBotDraft('');
    setPendingScreenshot(null);
    setCompletedSteps({});
    setBotError(null);
    setTriage(INITIAL_TRIAGE);
    setReadyToLog(false);
    setNeedsHandoff(false);
    setHandoffReason('');
    setRecommendedNextSteps('');
  };

  const handleLogTicket = async (escalate: boolean) => {
    if (creatingTicket || !normalizedEmail) return;

    const fallbackSummary =
      triage.summary.trim() ||
      botMessages
        .filter((m) => m.sender === 'user')
        .map((m) => m.text)
        .join(' — ')
        .slice(0, 600);

    if (fallbackSummary.length < 3) {
      onFlashToast('err', 'Tell the assistant what seems to be the problem first (or fill in the summary).');
      return;
    }

    setCreatingTicket(true);
    try {
      const freshDiag = collectClientDiagnostics();
      const serverSummary = serverDiag
        ? serverDiag.checks.map((c) => `[${c.status.toUpperCase()}] ${c.label}: ${c.detail}`).join('; ')
        : undefined;
      const diagReport = buildDiagnosticReportText({
        userEmail: normalizedEmail,
        userName: displayName,
        client: freshDiag,
        serverSummary,
        triageSummary: fallbackSummary,
      });

      const transcript = [
        ...botMessages
          .filter((m) => m.id !== 'bot_greeting')
          .map((m) => ({
            sender: m.sender,
            text: m.visualDiagnosis
              ? `${m.text}\n[Visual Diagnosis: ${m.visualDiagnosis}]`
              : m.text,
          })),
        {
          sender: 'bot' as const,
          text: `[Auto-Attached Diagnostic Bundle]\n${diagReport.slice(0, 950)}`,
        },
      ];

      const created = await createSupportTicket({
        email: normalizedEmail,
        username: displayName,
        category: triage.category,
        urgency: escalate && triage.urgency === 'low' ? 'normal' : triage.urgency,
        accountOrItem: triage.accountOrItem,
        summary: fallbackSummary,
        escalatedToHuman: escalate,
        escalationReason: escalate
          ? handoffReason || 'User requested human Admin/Moderator handoff.'
          : '',
        nextSteps: recommendedNextSteps || undefined,
        transcript,
        includeStaffToken: isVerifiedModerator,
      });

      upsertTicketInList(created);
      setSelectedTicketId(created.id);
      handleResetAssistant();
      onChangeTab('my-tickets');
      onFlashToast(
        'ok',
        escalate
          ? `Ticket ${created.ticketNumber} escalated to human staff with diagnostics attached.`
          : `Ticket ${created.ticketNumber} logged with auto-diagnostics attached.`
      );
    } catch (err) {
      onFlashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to create support ticket.'
      );
    } finally {
      setCreatingTicket(false);
    }
  };

  // --- Ticket Thread Handlers ---

  const handleSendTicketReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyDraft.trim() || sendingReply) return;

    setSendingReply(true);
    try {
      const res = await postSupportTicketMessage({
        ticketId: selectedTicket.id,
        email: normalizedEmail,
        username: displayName,
        text: replyDraft.trim(),
        includeStaffToken: isVerifiedModerator,
      });
      upsertTicketInList(res.ticket);
      setReplyDraft('');
    } catch (err) {
      onFlashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to send reply.'
      );
    } finally {
      setSendingReply(false);
    }
  };

  const handleStaffStatusChange = async (
    ticket: SupportTicket,
    nextStatus: SupportTicketStatus,
    claim = false
  ) => {
    if (!isVerifiedModerator || updatingTicket) return;
    setUpdatingTicket(true);
    try {
      const updated = await updateSupportTicket({
        ticketId: ticket.id,
        includeStaffToken: true,
        actorName: displayName,
        status: nextStatus,
        claim,
        nextSteps:
          nextStatus === 'resolved' && resolutionNote.trim()
            ? resolutionNote.trim()
            : undefined,
      });
      upsertTicketInList(updated);
      if (nextStatus === 'resolved') setResolutionNote('');
      onFlashToast(
        'ok',
        `${updated.ticketNumber} updated to ${SUPPORT_STATUS_LABELS[nextStatus]}.`
      );
    } catch (err) {
      onFlashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to update ticket status.'
      );
    } finally {
      setUpdatingTicket(false);
    }
  };

  const handleMemberTicketAction = async (
    ticket: SupportTicket,
    action: 'escalate' | 'resolve'
  ) => {
    if (updatingTicket) return;
    setUpdatingTicket(true);
    try {
      const updated = await updateSupportTicket({
        ticketId: ticket.id,
        email: normalizedEmail,
        username: displayName,
        actorName: displayName,
        includeStaffToken: isVerifiedModerator,
        action,
        escalationReason:
          action === 'escalate'
            ? 'Member requested direct human Admin/Moderator review.'
            : undefined,
      });
      upsertTicketInList(updated);
      onFlashToast(
        'ok',
        action === 'escalate'
          ? `${updated.ticketNumber} escalated to human staff.`
          : `${updated.ticketNumber} marked as resolved.`
      );
    } catch (err) {
      onFlashToast(
        'err',
        err instanceof Error ? err.message : 'Could not update ticket.'
      );
    } finally {
      setUpdatingTicket(false);
    }
  };

  const handleDeleteTicket = async (ticket: SupportTicket) => {
    if (!isVerifiedModerator || updatingTicket) return;
    setUpdatingTicket(true);
    try {
      await deleteSupportTicket(ticket.id);
      setTickets((prev) => prev.filter((t) => t.id !== ticket.id));
      if (selectedTicketId === ticket.id) setSelectedTicketId(null);
      onFlashToast('ok', `Removed ticket ${ticket.ticketNumber}.`);
    } catch (err) {
      onFlashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to remove ticket.'
      );
    } finally {
      setUpdatingTicket(false);
    }
  };

  const showStarterButtons = botMessages.length === 1;
  const lastBotMsg = [...botMessages].reverse().find((m) => m.sender === 'bot');

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#FAFAFA] dark:bg-[#0A0C10]">
      {/* #support Workspace Switcher Bar */}
      <div className="px-3.5 py-2 border-b border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#11141B] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => onChangeTab('assistant')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeTab === 'assistant'
                ? 'bg-emerald-600 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>Help Assistant</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              onChangeTab('my-tickets');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeTab === 'my-tickets'
                ? 'bg-emerald-600 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Inbox className="h-3.5 w-3.5" />
            <span>My Tickets</span>
            {openMyCount > 0 && (
              <span
                className={`font-mono tabular-nums text-[10px] px-1.5 py-0.2 rounded ${
                  activeTab === 'my-tickets'
                    ? 'bg-white/20 text-white'
                    : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                }`}
              >
                {openMyCount}
              </span>
            )}
          </button>

          {isVerifiedModerator && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                onChangeTab('staff-queue');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                activeTab === 'staff-queue'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Headphones className="h-3.5 w-3.5" />
              <span>Staff Queue</span>
              {openStaffCount > 0 && (
                <span
                  className={`font-mono tabular-nums text-[10px] px-1.5 py-0.2 rounded ${
                    activeTab === 'staff-queue'
                      ? 'bg-white/20 text-white'
                      : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {openStaffCount}
                </span>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
          {activeTab === 'assistant' && (
            <button
              type="button"
              onClick={handleResetAssistant}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors"
            >
              <RotateCcw className="h-3 w-3" />
              <span>New Session</span>
            </button>
          )}
          {(activeTab === 'my-tickets' || activeTab === 'staff-queue') && (
            <button
              type="button"
              onClick={() => void refreshTickets()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>

      {/* VIEW 1: AI SUPPORT ENGINEER, VISION & SMART TOOLS */}
      {activeTab === 'assistant' && (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Hidden image input for screenshot uploads */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => void handleUploadScreenshotFile(e)}
            className="hidden"
          />

          {/* Conversation Column */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            {/* Autonomous Live Problem Banner (appears automatically if errors are spotted) */}
            {(clientDiag.detectedProblems.length > 0 ||
              (serverDiag?.checks || []).some((c) => c.status !== 'ok')) && (
              <div className="px-4 py-2.5 border-b border-amber-500/30 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0 text-xs text-amber-900 dark:text-amber-100">
                  <Radar className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="font-medium truncate">
                    Auto-Scanner spotted{' '}
                    {clientDiag.detectedProblems.length +
                      (serverDiag?.checks || []).filter((c) => c.status !== 'ok').length}{' '}
                    live issue
                    {clientDiag.detectedProblems.length +
                      (serverDiag?.checks || []).filter((c) => c.status !== 'ok').length ===
                    1
                      ? ''
                      : 's'}{' '}
                    in your session
                    {clientDiag.detectedProblems[0]
                      ? `: ${clientDiag.detectedProblems[0].title}`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={botThinking}
                  onClick={() => void handleDiagnoseAllProblems()}
                  className="h-7 px-3 rounded-lg text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Auto-Diagnose & Fix</span>
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
              {botMessages.map((msg) => {
                const isBot = msg.sender === 'bot';
                return (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-2.5 ${
                      isBot ? 'justify-start' : 'justify-end'
                    }`}
                  >
                    {isBot && (
                      <div className="h-7 w-7 rounded-lg bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 flex items-center justify-center shrink-0 mt-0.5">
                        <Bot className="h-3.5 w-3.5" />
                      </div>
                    )}

                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed space-y-2.5 ${
                        isBot
                          ? 'bg-white dark:bg-[#11141B] border border-zinc-200/90 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {isBot && (
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            adamx AI Support Engineer
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                            Vision & Auto-Repair
                          </span>
                        </div>
                      )}

                      {/* Attached Error Screenshot (in user bubble) */}
                      {msg.screenshotDataUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxShotUrl(msg.screenshotDataUrl || null)}
                          className="block group relative overflow-hidden rounded-xl border border-white/25 text-left"
                        >
                          <img
                            src={msg.screenshotDataUrl}
                            alt={msg.screenshotLabel || 'Attached error screenshot'}
                            className="max-h-48 w-auto object-contain bg-black/30"
                          />
                          <div className="px-2 py-1 text-[10px] font-mono bg-black/55 text-white/90 flex items-center justify-between gap-2">
                            <span className="truncate">{msg.screenshotLabel || 'Screenshot'}</span>
                            <span className="shrink-0 opacity-80">Click to zoom</span>
                          </div>
                        </button>
                      )}

                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>

                      {/* Visual Screenshot Diagnosis */}
                      {isBot && msg.visualDiagnosis && (
                        <div className="rounded-xl p-2.5 bg-sky-500/8 border border-sky-500/25 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                            <Eye className="h-3.5 w-3.5 shrink-0" />
                            <span>What I Saw in Your Screenshot</span>
                          </div>
                          <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                            {msg.visualDiagnosis}
                          </p>
                        </div>
                      )}

                      {/* Auto-Detected Root Causes */}
                      {isBot && msg.detectedIssues && msg.detectedIssues.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                            Root Causes Spotted
                          </div>
                          <div className="space-y-1">
                            {msg.detectedIssues.map((issue, idx) => (
                              <div
                                key={`${msg.id}_iss_${idx}`}
                                className="rounded-lg px-2.5 py-2 bg-zinc-50 dark:bg-[#0D1017] border border-zinc-200/80 dark:border-zinc-800/80 flex items-start gap-2 text-xs"
                              >
                                {issue.severity === 'critical' ? (
                                  <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0 mt-0.5" />
                                ) : issue.severity === 'warning' ? (
                                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-sky-500 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0">
                                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                                    {issue.title}
                                  </div>
                                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                                    {issue.cause}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Interactive Guided Fix Checklist */}
                      {isBot && msg.actionSteps && msg.actionSteps.length > 0 && (
                        <div className="rounded-xl p-2.5 bg-zinc-50 dark:bg-[#0D1017] border border-zinc-200/90 dark:border-zinc-800 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                              <ListChecks className="h-3.5 w-3.5 text-emerald-500" />
                              <span>Interactive Fix Checklist</span>
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                              {
                                msg.actionSteps.filter((_, i) => completedSteps[`${msg.id}_${i}`])
                                  .length
                              }
                              /{msg.actionSteps.length} done
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {msg.actionSteps.map((st, idx) => {
                              const stepKey = `${msg.id}_${idx}`;
                              const checked = Boolean(completedSteps[stepKey]);
                              return (
                                <div
                                  key={stepKey}
                                  className="flex items-start justify-between gap-2 text-xs"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCompletedSteps((prev) => ({
                                        ...prev,
                                        [stepKey]: !prev[stepKey],
                                      }))
                                    }
                                    className="flex items-start gap-2 text-left min-w-0 flex-1 group"
                                  >
                                    <span
                                      className={`mt-0.5 h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                        checked
                                          ? 'bg-emerald-600 border-emerald-600 text-white'
                                          : 'border-zinc-300 dark:border-zinc-700 group-hover:border-emerald-500'
                                      }`}
                                    >
                                      {checked && <Check className="h-2.5 w-2.5" />}
                                    </span>
                                    <span className="min-w-0">
                                      <span
                                        className={`block font-medium ${
                                          checked
                                            ? 'line-through text-zinc-400'
                                            : 'text-zinc-800 dark:text-zinc-100'
                                        }`}
                                      >
                                        {st.step}
                                      </span>
                                      <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                                        {st.detail}
                                      </span>
                                    </span>
                                  </button>
                                  {st.actionId && (
                                    <button
                                      type="button"
                                      disabled={busyActionId === st.actionId}
                                      onClick={() => {
                                        setCompletedSteps((prev) => ({ ...prev, [stepKey]: true }));
                                        void handleRunRepairAction(st.actionId!);
                                      }}
                                      className="h-6 px-2 rounded-md text-[10px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shrink-0 transition-colors"
                                    >
                                      Run Fix
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* One-Click Executable Repair & Navigation Actions */}
                      {isBot && msg.recommendedActions && msg.recommendedActions.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {msg.recommendedActions.map((act) => {
                            const isBusy = busyActionId === act.id;
                            return (
                              <button
                                key={`${msg.id}_${act.id}`}
                                type="button"
                                disabled={isBusy}
                                title={act.description}
                                onClick={() => void handleRunRepairAction(act.id)}
                                className="h-8 px-3 rounded-lg text-xs font-semibold bg-emerald-600/12 hover:bg-emerald-600 hover:text-white text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Wrench className="h-3.5 w-3.5" />
                                )}
                                <span>{act.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {msg.resolvedByBot && (
                        <div className="pt-1 flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Glad that sorted it out! You can start a new session anytime.</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Initial Interactive Problem Buttons */}
              {showStarterButtons && !botThinking && (
                <div className="pl-9.5 space-y-2.5 pt-1">
                  {/* Superpower Instant Actions */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={capturingShot}
                      onClick={async () => {
                        try {
                          setCapturingShot(true);
                          const shot = await captureWorkspaceScreenshot({
                            source: 'workspace',
                            label: 'Instant Error Snapshot',
                          });
                          setCapturingShot(false);
                          void submitToBot(
                            'I snapped my current screen. Inspect the screenshot and live error logs to tell me if anything is broken.',
                            { category: 'bug_report' },
                            false,
                            shot
                          );
                        } catch {
                          setCapturingShot(false);
                          onFlashToast('err', 'Could not capture screenshot.');
                        }
                      }}
                      className="text-left rounded-xl p-3 border border-emerald-500/35 bg-emerald-500/8 hover:bg-emerald-500/14 transition-all flex items-start gap-2.5"
                    >
                      <div className="h-7 w-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                        <Camera className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          Snap & Diagnose Error Screenshot
                        </div>
                        <div className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                          AI visually inspects your screen + error logs
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDiagnoseAllProblems()}
                      className="text-left rounded-xl p-3 border border-sky-500/35 bg-sky-500/8 hover:bg-sky-500/14 transition-all flex items-start gap-2.5"
                    >
                      <div className="h-7 w-7 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                        <Radar className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          Auto-Scan My Workspace
                        </div>
                        <div className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                          Find proxy, network, cache & app issues automatically
                        </div>
                      </div>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {STARTER_OPTIONS.map((opt) => {
                      const Icon = getCategoryIcon(opt.category);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            void submitToBot(
                              opt.prompt,
                              {
                                category: opt.category,
                                urgency: opt.urgency ?? 'normal',
                              },
                              Boolean(opt.escalateDirect)
                            )
                          }
                          className={`group text-left rounded-xl p-3 border transition-all flex items-start gap-2.5 ${
                            opt.escalateDirect
                              ? 'bg-amber-500/8 border-amber-500/30 hover:border-amber-500/60 dark:bg-amber-500/10'
                              : 'bg-white dark:bg-[#11141B] border-zinc-200/90 dark:border-zinc-800 hover:border-emerald-500/50 hover:bg-emerald-500/[0.03]'
                          }`}
                        >
                          <div
                            className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                              opt.escalateDirect
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300 group-hover:text-emerald-600 dark:group-hover:text-emerald-400'
                            }`}
                          >
                            {opt.escalateDirect ? (
                              <Headphones className="h-3.5 w-3.5" />
                            ) : (
                              <Icon className="h-3.5 w-3.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {opt.label}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {opt.subtitle}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Contextual Quick-Reply Buttons after each Bot Turn */}
              {!showStarterButtons &&
                !botThinking &&
                lastBotMsg?.quickReplies &&
                lastBotMsg.quickReplies.length > 0 && (
                  <div className="pl-9.5 flex flex-wrap gap-1.5">
                    {lastBotMsg.quickReplies.map((label) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => void submitToBot(label)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

              {/* Smooth Human Handoff Card */}
              {needsHandoff && !botThinking && (
                <div className="ml-9.5 rounded-xl border border-amber-500/35 bg-amber-500/8 dark:bg-amber-500/10 p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <Headphones className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Ready for Human Staff Handoff
                      </div>
                      <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                        {handoffReason ||
                          'A human Admin or Moderator is best suited to help with this.'}{' '}
                        Your full triage summary, visual findings, and diagnostic report will be attached automatically.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={creatingTicket}
                      onClick={() => void handleLogTicket(true)}
                      className="h-8 px-3.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white inline-flex items-center gap-1.5 transition-colors"
                    >
                      {creatingTicket ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      )}
                      <span>Hand Off to Human Staff</span>
                    </button>
                    <button
                      type="button"
                      disabled={creatingTicket}
                      onClick={() => void handleLogTicket(false)}
                      className="h-8 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/50 transition-colors"
                    >
                      Log Standard Ticket
                    </button>
                  </div>
                </div>
              )}

              {/* Thinking Indicator */}
              {botThinking && (
                <div className="flex items-center gap-2.5">
                  <div className="h-7 w-7 rounded-lg bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 flex items-center justify-center shrink-0">
                    <Bot className="h-3.5 w-3.5" />
                  </div>
                  <div className="rounded-xl px-3.5 py-2 bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 inline-flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                    <span>Deep-analyzing diagnostics, screenshots & building repair plan...</span>
                  </div>
                </div>
              )}

              {/* Real API Error Notice */}
              {botError && (
                <div className="ml-9.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p>{botError}</p>
                    <button
                      type="button"
                      disabled={creatingTicket}
                      onClick={() => void handleLogTicket(true)}
                      className="font-semibold underline hover:opacity-80"
                    >
                      Log ticket directly for human staff
                    </button>
                  </div>
                </div>
              )}

              <div ref={botEndRef} />
            </div>

            {/* Natural Language + Vision Screenshot Input Bar */}
            <div className="p-3 border-t border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#11141B] shrink-0 space-y-2">
              {pendingScreenshot && (
                <div className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-zinc-100 dark:bg-[#0D1017] border border-emerald-500/40">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={pendingScreenshot.dataUrl}
                      alt={pendingScreenshot.label}
                      className="h-11 w-16 object-cover rounded-lg border border-zinc-200 dark:border-zinc-800 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {pendingScreenshot.label}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                        {pendingScreenshot.width}x{pendingScreenshot.height} · Ready for AI Vision
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingScreenshot(null)}
                    title="Remove screenshot"
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              <form onSubmit={handleBotSubmit} className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  disabled={botThinking || capturingShot}
                  onClick={() => void handleSnapWorkspace()}
                  title="Snap App Error Screenshot"
                  className="h-10 w-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#0D1017] hover:border-emerald-500/60 text-zinc-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-45"
                >
                  {capturingShot ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Camera className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={botThinking || capturingShot}
                  onClick={() => void handleSnapScreen()}
                  title="Capture Any Browser Tab or Screen"
                  className="h-10 w-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#0D1017] hover:border-sky-500/60 text-zinc-600 dark:text-zinc-300 hover:text-sky-600 dark:hover:text-sky-400 inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-45"
                >
                  <Monitor className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={botThinking || capturingShot}
                  onClick={() => fileInputRef.current?.click()}
                  title="Upload Screenshot Image"
                  className="h-10 w-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#0D1017] hover:border-emerald-500/60 text-zinc-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-45"
                >
                  <ImagePlus className="h-4 w-4" />
                </button>

                <input
                  type="text"
                  value={botDraft}
                  onChange={(e) => setBotDraft(e.target.value)}
                  onPaste={(e) => void handleComposerPaste(e)}
                  disabled={botThinking}
                  maxLength={1000}
                  placeholder={
                    pendingScreenshot
                      ? 'Add a note about this screenshot or press Send...'
                      : 'Describe the issue, paste a screenshot (Ctrl+V), or ask for a fix...'
                  }
                  className="flex-1 min-w-0 h-10 px-3.5 rounded-xl text-sm bg-zinc-100 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={botThinking || (!botDraft.trim() && !pendingScreenshot)}
                  className="h-10 px-4 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          </div>

          {/* Right Smart Diagnostics & Live Triage Panel */}
          <aside className="w-full lg:w-84 max-h-[44vh] lg:max-h-none shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-200 dark:border-zinc-800/80 bg-[#F4F5F7] dark:bg-[#0D1017] flex flex-col min-h-0">
            {/* Sidebar Mode Switcher */}
            <div className="p-2.5 border-b border-zinc-200 dark:border-zinc-800/80 shrink-0">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-zinc-200/70 dark:bg-[#11141B] border border-zinc-200/80 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setRightSidebarTab('tools')}
                  className={`h-7 rounded-md text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    rightSidebarTab === 'tools'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <Radar className="h-3 w-3 text-emerald-500" />
                  <span>Smart Tools</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightSidebarTab('triage')}
                  className={`h-7 rounded-md text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    rightSidebarTab === 'triage'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <Sparkles className="h-3 w-3 text-emerald-500" />
                  <span>Ticket Triage</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {rightSidebarTab === 'tools' ? (
                <SupportSmartToolsPanel
                  currentUserEmail={normalizedEmail}
                  currentUserName={displayName}
                  isVerifiedModerator={isVerifiedModerator}
                  clientDiag={clientDiag}
                  serverDiag={serverDiag}
                  scanningDiag={scanningDiag}
                  autoErrorShot={autoErrorShot}
                  capturingShot={capturingShot}
                  busyActionId={busyActionId}
                  triageSummary={triage.summary}
                  onRescanDiagnostics={() => void runFullDiagnosticsScan()}
                  onSnapWorkspace={() => void handleSnapWorkspace()}
                  onSnapScreen={() => void handleSnapScreen()}
                  onTriggerUpload={() => fileInputRef.current?.click()}
                  onUseAutoErrorShot={() => {
                    if (autoErrorShot) {
                      void submitToBot(
                        'Inspect this auto-captured error screenshot and diagnose what went wrong.',
                        { category: 'bug_report', urgency: 'high' },
                        false,
                        autoErrorShot
                      );
                    }
                  }}
                  onDiagnoseAllProblems={() => void handleDiagnoseAllProblems()}
                  onRunRepairAction={(actionId) => void handleRunRepairAction(actionId)}
                  onAskAiAboutUrl={handleAskAiAboutUrl}
                  onFlashToast={onFlashToast}
                />
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Live Triage Summary</span>
                    </div>
                    <span className="text-[11px] font-mono text-zinc-500">
                      {readyToLog ? 'Ready' : 'Gathering'}
                    </span>
                  </div>

                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    Automatically filled as you chat — full diagnostic telemetry attaches automatically when logged.
                  </p>

                  {/* Category Selector */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                      Issue Type
                    </label>
                    <select
                      value={triage.category}
                      onChange={(e) =>
                        setTriage((prev) => ({
                          ...prev,
                          category: e.target.value as SupportCategory,
                        }))
                      }
                      className="w-full h-8 px-2.5 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    >
                      {(Object.keys(SUPPORT_CATEGORY_LABELS) as SupportCategory[]).map((cat) => (
                        <option key={cat} value={cat}>
                          {SUPPORT_CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Affected Site / Game / Account / Order */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                      Site, Game, Account, or Order Info
                    </label>
                    <input
                      type="text"
                      value={triage.accountOrItem}
                      onChange={(e) =>
                        setTriage((prev) => ({ ...prev, accountOrItem: e.target.value }))
                      }
                      maxLength={240}
                      placeholder="e.g. Gladihoppers, site URL, or email"
                      className="w-full h-8 px-2.5 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    />
                  </div>

                  {/* Urgency Selector */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                      Urgency
                    </label>
                    <div className="grid grid-cols-4 gap-1 bg-white dark:bg-[#11141B] p-1 rounded-lg border border-zinc-200 dark:border-zinc-800">
                      {(['low', 'normal', 'high', 'urgent'] as SupportUrgency[]).map((urg) => (
                        <button
                          key={urg}
                          type="button"
                          onClick={() => setTriage((prev) => ({ ...prev, urgency: urg }))}
                          className={`py-1 rounded text-[11px] font-medium transition-colors ${
                            triage.urgency === urg
                              ? urg === 'urgent'
                                ? 'bg-rose-600 text-white'
                                : urg === 'high'
                                ? 'bg-amber-500 text-zinc-950'
                                : 'bg-emerald-600 text-white'
                              : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                          }`}
                        >
                          {SUPPORT_URGENCY_LABELS[urg]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Problem Summary */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                      Handoff Summary
                    </label>
                    <textarea
                      rows={3}
                      value={triage.summary}
                      onChange={(e) =>
                        setTriage((prev) => ({ ...prev, summary: e.target.value }))
                      }
                      maxLength={800}
                      placeholder="Summary builds automatically as you chat..."
                      className="w-full p-2.5 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 resize-none"
                    />
                  </div>

                  {/* Ticket & Handoff Action Buttons */}
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={creatingTicket}
                      onClick={() => void handleLogTicket(false)}
                      className="w-full h-9 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {creatingTicket ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Inbox className="h-3.5 w-3.5" />
                      )}
                      <span>Log Support Ticket</span>
                    </button>

                    <button
                      type="button"
                      disabled={creatingTicket}
                      onClick={() => void handleLogTicket(true)}
                      className="w-full h-9 px-3 rounded-lg text-xs font-semibold bg-white dark:bg-[#11141B] border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Headphones className="h-3.5 w-3.5" />
                      <span>Escalate to Human Staff</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </aside>

          {/* Screenshot Zoom Lightbox */}
          {lightboxShotUrl && (
            <div
              role="dialog"
              aria-modal="true"
              onClick={() => setLightboxShotUrl(null)}
              className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative max-w-5xl max-h-[90vh] rounded-2xl overflow-hidden border border-zinc-700 bg-[#0A0C10]"
              >
                <button
                  type="button"
                  onClick={() => setLightboxShotUrl(null)}
                  aria-label="Close screenshot preview"
                  className="absolute top-3 right-3 h-8 w-8 rounded-lg bg-black/70 hover:bg-black text-white flex items-center justify-center transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
                <img
                  src={lightboxShotUrl}
                  alt="Zoomed error screenshot"
                  className="max-w-full max-h-[88vh] object-contain"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 2 & 3: MY TICKETS / STAFF QUEUE */}
      {(activeTab === 'my-tickets' || activeTab === 'staff-queue') && (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Ticket List Rail */}
          <div className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-200 dark:border-zinc-800/80 bg-[#F4F5F7] dark:bg-[#0D1017] flex flex-col max-h-60 lg:max-h-none min-h-0">
            {/* Status Filter Bar */}
            <div className="p-2.5 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center gap-1 overflow-x-auto shrink-0">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'open', label: 'Open' },
                  { id: 'in_progress', label: 'In Progress' },
                  { id: 'resolved', label: 'Resolved' },
                  ...(activeTab === 'staff-queue'
                    ? [{ id: 'escalated', label: 'Escalated' }]
                    : []),
                ] as Array<{ id: 'all' | SupportTicketStatus | 'escalated'; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                    statusFilter === f.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Ticket Rows */}
            <div className="flex-1 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
              {ticketsLoading ? (
                <div className="p-6 text-center text-xs text-zinc-500">
                  Loading tickets...
                </div>
              ) : visibleTicketList.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    {activeTab === 'staff-queue'
                      ? 'No tickets in this queue view'
                      : 'No support tickets yet'}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    {activeTab === 'staff-queue'
                      ? 'New member tickets and escalations appear here live.'
                      : 'Use the Help Assistant to troubleshoot or log a tracked ticket.'}
                  </p>
                  {activeTab === 'my-tickets' && (
                    <button
                      type="button"
                      onClick={() => onChangeTab('assistant')}
                      className="mt-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                    >
                      Open Help Assistant
                    </button>
                  )}
                </div>
              ) : (
                visibleTicketList.map((ticket) => {
                  const selected = selectedTicket?.id === ticket.id;
                  const accent = getStatusAccent(ticket.status);
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => setSelectedTicketId(ticket.id)}
                      className={`w-full text-left p-3 transition-colors space-y-1.5 ${
                        selected
                          ? 'bg-white dark:bg-[#141821] ring-1 ring-inset ring-emerald-500/35'
                          : 'hover:bg-white/60 dark:hover:bg-[#11141B]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`h-2 w-2 rounded-full shrink-0 ${accent.dot}`} />
                          <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                            {ticket.ticketNumber}
                          </span>
                          {ticket.escalatedToHuman && ticket.status !== 'resolved' && (
                            <span className="text-[10px] font-mono font-semibold text-amber-600 dark:text-amber-400">
                              · Staff Requested
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-zinc-400 tabular-nums shrink-0">
                          {formatRelativeSupportTime(ticket.updatedAt)}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-800 dark:text-zinc-200 line-clamp-2 leading-snug">
                        {ticket.summary}
                      </p>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                        <span className="truncate">
                          {activeTab === 'staff-queue' ? `${ticket.userName} · ` : ''}
                          {SUPPORT_CATEGORY_LABELS[ticket.category]}
                        </span>
                        <span className={`font-medium shrink-0 ${getUrgencyColor(ticket.urgency)}`}>
                          {SUPPORT_URGENCY_LABELS[ticket.urgency]}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Ticket Detail & Live Thread */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            {!selectedTicket ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
                <LifeBuoy className="h-7 w-7 text-zinc-400" />
                <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                  Select a ticket to view status and replies
                </p>
                <p className="text-xs text-zinc-500 max-w-sm">
                  Every ticket keeps the AI triage summary pinned at the top so nobody has to repeat themselves.
                </p>
              </div>
            ) : (
              <>
                {/* Ticket Header & Pinned Triage Context */}
                <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#11141B] space-y-2.5 shrink-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-mono text-sm font-bold text-zinc-900 dark:text-zinc-50 tabular-nums">
                        {selectedTicket.ticketNumber}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                          getStatusAccent(selectedTicket.status).surface
                        } ${getStatusAccent(selectedTicket.status).text}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            getStatusAccent(selectedTicket.status).dot
                          }`}
                        />
                        {SUPPORT_STATUS_LABELS[selectedTicket.status]}
                      </span>
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        {SUPPORT_CATEGORY_LABELS[selectedTicket.category]} ·{' '}
                        <span className={getUrgencyColor(selectedTicket.urgency)}>
                          {SUPPORT_URGENCY_LABELS[selectedTicket.urgency]} priority
                        </span>
                        {selectedTicket.assignedStaffName
                          ? ` · Assigned to ${selectedTicket.assignedStaffName}`
                          : ''}
                      </span>
                    </div>

                    {/* Action Controls (Member vs Verified Staff) */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isVerifiedModerator && activeTab === 'staff-queue' ? (
                        <>
                          {selectedTicket.status !== 'in_progress' && (
                            <button
                              type="button"
                              disabled={updatingTicket}
                              onClick={() =>
                                void handleStaffStatusChange(selectedTicket, 'in_progress', true)
                              }
                              className="h-7 px-2.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center gap-1 transition-colors"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>Claim & In Progress</span>
                            </button>
                          )}
                          {selectedTicket.status !== 'resolved' ? (
                            <button
                              type="button"
                              disabled={updatingTicket}
                              onClick={() =>
                                void handleStaffStatusChange(selectedTicket, 'resolved')
                              }
                              className="h-7 px-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1 transition-colors"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Mark Resolved</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={updatingTicket}
                              onClick={() =>
                                void handleStaffStatusChange(selectedTicket, 'open')
                              }
                              className="h-7 px-2.5 rounded-lg text-xs font-medium bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors"
                            >
                              Reopen
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={updatingTicket}
                            onClick={() => void handleDeleteTicket(selectedTicket)}
                            title="Delete ticket"
                            className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      ) : (
                        selectedTicket.status !== 'resolved' && (
                          <>
                            {!selectedTicket.escalatedToHuman && (
                              <button
                                type="button"
                                disabled={updatingTicket}
                                onClick={() =>
                                  void handleMemberTicketAction(selectedTicket, 'escalate')
                                }
                                className="h-7 px-2.5 rounded-lg text-xs font-semibold bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 inline-flex items-center gap-1 transition-colors"
                              >
                                <Headphones className="h-3.5 w-3.5" />
                                <span>Escalate to Human</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={updatingTicket}
                              onClick={() =>
                                void handleMemberTicketAction(selectedTicket, 'resolve')
                              }
                              className="h-7 px-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1 transition-colors"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Mark Resolved</span>
                            </button>
                          </>
                        )
                      )}
                    </div>
                  </div>

                  {/* Pinned Triage Context Box */}
                  <div className="rounded-xl bg-zinc-50 dark:bg-[#0D1017] border border-zinc-200/80 dark:border-zinc-800 p-3 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                      <span>
                        Member:{' '}
                        <strong className="text-zinc-800 dark:text-zinc-200">
                          {selectedTicket.userName}
                        </strong>
                      </span>
                      {selectedTicket.accountOrItem && (
                        <span>
                          Item / Account:{' '}
                          <strong className="text-zinc-800 dark:text-zinc-200">
                            {selectedTicket.accountOrItem}
                          </strong>
                        </span>
                      )}
                      {selectedTicket.escalatedToHuman && (
                        <span className="text-amber-600 dark:text-amber-400 font-medium inline-flex items-center gap-1">
                          <ShieldAlert className="h-3 w-3" />
                          Escalated
                          {selectedTicket.escalationReason
                            ? `: ${selectedTicket.escalationReason}`
                            : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-zinc-800 dark:text-zinc-100 leading-relaxed">
                      <span className="font-semibold">Summary: </span>
                      {selectedTicket.summary}
                    </p>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400 flex items-start gap-1.5 pt-0.5">
                      <Clock className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.2" />
                      <span>
                        <strong className="text-zinc-700 dark:text-zinc-300">Next steps:</strong>{' '}
                        {selectedTicket.nextSteps}
                      </span>
                    </p>
                  </div>

                  {/* Optional Staff Resolution Note Input */}
                  {isVerifiedModerator &&
                    activeTab === 'staff-queue' &&
                    selectedTicket.status !== 'resolved' && (
                      <input
                        type="text"
                        value={resolutionNote}
                        onChange={(e) => setResolutionNote(e.target.value)}
                        maxLength={400}
                        placeholder="Optional resolution note / next steps before clicking Mark Resolved..."
                        className="w-full h-8 px-3 rounded-lg text-xs bg-zinc-100 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                      />
                    )}
                </div>

                {/* Live Ticket Messages Thread */}
                <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-2.5">
                  {selectedTicket.messages.map((msg) => {
                    if (msg.senderType === 'system') {
                      return (
                        <div
                          key={msg.id}
                          className="rounded-lg px-3 py-2 bg-zinc-200/60 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-600 dark:text-zinc-300 flex items-center justify-between gap-2"
                        >
                          <span>{msg.text}</span>
                          <span className="font-mono text-[10px] text-zinc-400 shrink-0 tabular-nums">
                            {formatRelativeSupportTime(msg.createdAt)}
                          </span>
                        </div>
                      );
                    }

                    const isStaffMsg = msg.senderType === 'staff';
                    const isBotMsg = msg.senderType === 'bot';

                    return (
                      <div
                        key={msg.id}
                        className={`rounded-xl px-3.5 py-2.5 border ${
                          isStaffMsg
                            ? 'bg-emerald-500/10 border-emerald-500/35'
                            : isBotMsg
                            ? 'bg-zinc-100/80 dark:bg-[#0F131B] border-zinc-200/80 dark:border-zinc-800'
                            : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-semibold ${
                                isStaffMsg
                                  ? 'text-emerald-700 dark:text-emerald-300'
                                  : 'text-zinc-900 dark:text-zinc-100'
                              }`}
                            >
                              {msg.senderName}
                            </span>
                            <span className="text-zinc-400">·</span>
                            <span
                              className={`font-mono text-[10px] uppercase ${
                                isStaffMsg
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : isBotMsg
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : 'text-zinc-500'
                              }`}
                            >
                              {msg.senderRole}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                            {formatRelativeSupportTime(msg.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm text-zinc-800 dark:text-zinc-200 mt-1 leading-relaxed whitespace-pre-wrap break-words">
                          {msg.text}
                        </p>
                      </div>
                    );
                  })}
                  <div ref={threadEndRef} />
                </div>

                {/* Live Reply Composer */}
                <div className="p-3 border-t border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#11141B] shrink-0">
                  {selectedTicket.status === 'resolved' &&
                  !(isVerifiedModerator && activeTab === 'staff-queue') ? (
                    <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
                      <span>This ticket is resolved. Need more help?</span>
                      <button
                        type="button"
                        onClick={() => onChangeTab('assistant')}
                        className="px-3 py-1.5 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                      >
                        Start New Check-In
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleSendTicketReply} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        disabled={sendingReply}
                        maxLength={1500}
                        placeholder={
                          isVerifiedModerator && activeTab === 'staff-queue'
                            ? `Reply to ${selectedTicket.userName} as staff...`
                            : `Add a reply to ${selectedTicket.ticketNumber}...`
                        }
                        className="flex-1 h-10 px-3.5 rounded-xl text-sm bg-zinc-100 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                      />
                      <button
                        type="submit"
                        disabled={sendingReply || !replyDraft.trim()}
                        className="h-10 px-4 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>{sendingReply ? 'Sending' : 'Reply'}</span>
                      </button>
                    </form>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
