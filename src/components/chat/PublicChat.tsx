import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  AtSign,
  Ban,
  Bell,
  BellOff,
  Bot,
  Check,
  Clock,
  CornerUpLeft,
  Filter,
  Gift,
  Hash,
  History,
  Lock,
  Megaphone,
  MessageSquare,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import { emailToKey, normalizeEmail } from '../../lib/adamxService';
import {
  applyAutoMod,
  applyChatSanction,
  ChatApiError,
  clearChannelMessages,
  deleteChatMessage,
  fetchLiveChatState,
  formatChatClock,
  formatCountdown,
  getChatAuthToken,
  getChatWebSocketUrl,
  isSanctionActive,
  liftChatSanction,
  notifyLeaveChat,
  saveChatConfig,
  sendChatMessage,
  testAiAutoModMessage,
  togglePinChatMessage,
  warnChatUser,
  type ChatMentionAlert,
} from '../../lib/chatService';
import {
  getBrowserNotificationStatus,
  isAlertTargetingUser,
  isMessageMentioningUser,
  isPingSoundEnabled,
  playPingNotificationSound,
  requestBrowserNotificationPermission,
  setPingSoundEnabled,
  showBrowserMentionNotification,
  splitTextWithMentions,
} from '../../lib/chatMentions';
import type { UserRecord } from '../../types';
import { isPermanentSlsOwnerEmail } from '../../lib/slsOwner';
import { isRainbowOwnerIdentity } from '../../lib/ownerBadge';
import { SlsOwnerBadge } from '../SlsOwnerBadge';
import { RainbowOwnerBadge } from '../RainbowOwnerBadge';
import {
  CHAT_CHANNELS,
  DEFAULT_CHAT_CONFIG,
  MUTE_DURATIONS,
  type AiAutoModSensitivity,
  type AiAutoModStats,
  type AiAutoModTestResult,
  type AutoModAction,
  type ChatChannelId,
  type ChatConfig,
  type ChatMessage,
  type ChatModLog,
  type ChatRole,
  type ChatSanction,
  type ChatTargetUser,
  type LiveChatPresenceUser,
  type MuteDurationKey,
  type SlowModeSeconds,
} from './chatTypes';

interface PublicChatProps {
  mode: 'public' | 'admin';
  currentUserEmail: string;
  currentUserName: string;
  currentUserRole: ChatRole;
  isVerifiedModerator: boolean;
  hasAdminOrModRole?: boolean;
  onVerifyModerator?: () => void;
  onOpenVerifyOptions?: () => void;
  signingIn?: boolean;
  authError?: string | null;
  authUid?: string | null;
  registeredUsers?: UserRecord[];
  slsOwnerPreviewActive?: boolean;
  slsBadgeEquipped?: boolean;
  onToggleSlsBadge?: () => void;
  onOpenSlsWelcome?: () => void;
  requestedChannel?: ChatChannelId | null;
  onRequestedChannelHandled?: () => void;
}

type SendMode = 'normal' | 'admin' | 'system';

interface MentionCandidate {
  id: string;
  userKey: string;
  email: string;
  username: string;
  handle: string;
  role: ChatRole;
  online: boolean;
  isEveryone?: boolean;
}

export function PublicChat({
  mode,
  currentUserEmail,
  currentUserName,
  currentUserRole,
  isVerifiedModerator,
  hasAdminOrModRole = false,
  onVerifyModerator,
  onOpenVerifyOptions,
  signingIn = false,
  authError = null,
  authUid,
  registeredUsers = [],
  slsOwnerPreviewActive = false,
  slsBadgeEquipped = true,
  onToggleSlsBadge,
  onOpenSlsWelcome,
  requestedChannel = null,
  onRequestedChannelHandled,
}: PublicChatProps) {
  const normalizedOwnEmail = normalizeEmail(currentUserEmail);
  const ownUserKey = normalizedOwnEmail ? emailToKey(normalizedOwnEmail) : '';

  const visibleChannels = useMemo(
    () =>
      CHAT_CHANNELS.filter((ch) => (!ch.staffOnly ? true : isVerifiedModerator)),
    [isVerifiedModerator]
  );

  const [activeChannel, setActiveChannel] = useState<ChatChannelId>('general');
  const [chatConfig, setChatConfig] = useState<ChatConfig>(DEFAULT_CHAT_CONFIG);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(true);
  const [ownSanction, setOwnSanction] = useState<ChatSanction | null>(null);
  const [allSanctions, setAllSanctions] = useState<ChatSanction[]>([]);
  const [modLogs, setModLogs] = useState<ChatModLog[]>([]);
  const [livePresence, setLivePresence] = useState<LiveChatPresenceUser[]>([]);
  const [wsConnected, setWsConnected] = useState(false);

  const isSelfGeneralAccount =
    normalizedOwnEmail === '500705@bsd48.org' ||
    ownUserKey === '500705_bsd48_org';

  // Composer & search state
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendMode, setSendMode] = useState<SendMode>(
    (mode === 'admin' || isSelfGeneralAccount) && isVerifiedModerator
      ? 'admin'
      : 'normal'
  );
  const generalDefaultAppliedRef = useRef<boolean>(
    isSelfGeneralAccount && isVerifiedModerator
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [pinsExpanded, setPinsExpanded] = useState(true);
  const [showModSidePanel, setShowModSidePanel] = useState(mode === 'admin');
  const [showMobileMembers, setShowMobileMembers] = useState(false);

  useEffect(() => {
    if (
      isSelfGeneralAccount &&
      isVerifiedModerator &&
      !generalDefaultAppliedRef.current
    ) {
      generalDefaultAppliedRef.current = true;
      setSendMode('admin');
    }
  }, [isSelfGeneralAccount, isVerifiedModerator]);

  // Slow mode local cooldown tracking (synced with server authoritative slow mode)
  const [lastSentAt, setLastSentAt] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Moderation UI states
  const [statusToast, setStatusToast] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<ChatTargetUser | null>(
    null
  );
  const [sanctionReason, setSanctionReason] = useState('');
  const [sanctionBusy, setSanctionBusy] = useState(false);
  const [newBannedWord, setNewBannedWord] = useState('');
  const [configBusy, setConfigBusy] = useState(false);
  const [rightTab, setRightTab] = useState<'sanctions' | 'automod' | 'logs'>(
    'sanctions'
  );
  const [aiAutoModStats, setAiAutoModStats] = useState<AiAutoModStats | null>(null);
  const [aiRulesDraft, setAiRulesDraft] = useState('');
  const [aiTestInput, setAiTestInput] = useState('');
  const [aiTestBusy, setAiTestBusy] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<AiAutoModTestResult | null>(null);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const draftInputRef = useRef<HTMLInputElement | null>(null);
  const messageElRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const highlightTimerRef = useRef<number | null>(null);
  const prevMsgCountRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const activeChannelRef = useRef<ChatChannelId>(activeChannel);
  const typingSentRef = useRef<boolean>(false);
  const typingIdleTimerRef = useRef<number | null>(null);
  const pendingMentionsRef = useRef<Set<string>>(new Set());
  const seenWsPingIdsRef = useRef<Set<string>>(new Set());

  // Message reply & jump-to-original state
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  // @Mention autocomplete & ping notification state
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionAnchorStart, setMentionAnchorStart] = useState<number>(-1);
  const [mentionActiveIdx, setMentionActiveIdx] = useState<number>(0);
  const [pingSoundOn, setPingSoundOn] = useState<boolean>(() => isPingSoundEnabled());
  const [desktopNotifPerm, setDesktopNotifPerm] = useState<
    'granted' | 'denied' | 'default' | 'unsupported'
  >(() => getBrowserNotificationStatus());
  const [inChatPingBanner, setInChatPingBanner] = useState<ChatMentionAlert | null>(null);
  const inChatPingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    activeChannelRef.current = activeChannel;
    setReplyingTo(null);
    setHighlightedMsgId(null);
  }, [activeChannel]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!requestedChannel) return;
    if (requestedChannel === 'staff-only' && !isVerifiedModerator) {
      onRequestedChannelHandled?.();
      return;
    }
    setActiveChannel(requestedChannel);
    setInChatPingBanner((prev) =>
      prev && prev.channelId === requestedChannel ? null : prev
    );
    onRequestedChannelHandled?.();
  }, [requestedChannel, isVerifiedModerator, onRequestedChannelHandled]);

  useEffect(() => {
    return () => {
      if (inChatPingTimerRef.current !== null) {
        window.clearTimeout(inChatPingTimerRef.current);
      }
    };
  }, []);

  const flashToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setStatusToast({ kind, text });
    window.setTimeout(() => {
      setStatusToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  // Ensure non-moderators cannot stay on staff-only channel
  useEffect(() => {
    if (!isVerifiedModerator && activeChannel === 'staff-only') {
      setActiveChannel('general');
    }
  }, [isVerifiedModerator, activeChannel]);

  // Real-time ticker for mute countdowns & slow-mode cooldown
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const applyServerSnapshot = useCallback(
    (snap: {
      channelId?: ChatChannelId;
      config?: ChatConfig;
      messages?: ChatMessage[];
      ownSanction?: ChatSanction | null;
      presence?: LiveChatPresenceUser[];
      allSanctions?: ChatSanction[];
      modLogs?: ChatModLog[];
      aiAutoModStats?: AiAutoModStats;
    }) => {
      if (snap.config) {
        const mergedCfg: ChatConfig = {
          ...DEFAULT_CHAT_CONFIG,
          ...snap.config,
        };
        setChatConfig(mergedCfg);
        setAiRulesDraft(mergedCfg.aiAutoModCustomRules || '');
      }
      if (
        Array.isArray(snap.messages) &&
        (!snap.channelId || snap.channelId === activeChannelRef.current)
      ) {
        setMessages(snap.messages);
        setMessagesLoading(false);
      }
      if ('ownSanction' in snap) {
        setOwnSanction(snap.ownSanction ?? null);
      }
      if (Array.isArray(snap.presence)) {
        setLivePresence(snap.presence);
      }
      if (Array.isArray(snap.allSanctions)) {
        setAllSanctions(snap.allSanctions);
      }
      if (Array.isArray(snap.modLogs)) {
        setModLogs(snap.modLogs);
      }
      if (snap.aiAutoModStats) {
        setAiAutoModStats(snap.aiAutoModStats);
      }
    },
    []
  );

  // 1. Primary Real-Time WebSocket Engine (/api/ws-chat) with Auto-Reconnect + Full State Sync
  useEffect(() => {
    if (!normalizedOwnEmail) return;
    let disposed = false;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const cleanupSocket = () => {
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (wsRef.current) {
        try {
          wsRef.current.onopen = null;
          wsRef.current.onmessage = null;
          wsRef.current.onclose = null;
          wsRef.current.onerror = null;
          wsRef.current.close();
        } catch {
          // Ignore close errors
        }
        wsRef.current = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      cleanupSocket();

      let ws: WebSocket;
      try {
        ws = new WebSocket(getChatWebSocketUrl());
      } catch {
        setWsConnected(false);
        return;
      }
      wsRef.current = ws;

      let retriedAuthJoin = false;
      const sendJoinFrame = async (forceRefresh: boolean) => {
        const shouldAttachToken = isVerifiedModerator || Boolean(authUid);
        const idToken = shouldAttachToken
          ? await getChatAuthToken(forceRefresh)
          : '';
        if (disposed || ws.readyState !== WebSocket.OPEN) return;
        ws.send(
          JSON.stringify({
            type: 'chat:join',
            email: normalizedOwnEmail,
            username: currentUserName || normalizedOwnEmail.split('@')[0],
            channelId: activeChannelRef.current,
            idToken,
          })
        );
      };

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        reconnectAttempt = 0;

        void sendJoinFrame(false);

        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'chat:ping' }));
          }
        }, 20_000);
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(String(event.data || '{}')) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(data.type || '');
        if (type === 'chat:init') {
          setWsConnected(true);
          applyServerSnapshot({
            channelId: data.channelId as ChatChannelId | undefined,
            config: data.config as ChatConfig | undefined,
            messages: data.messages as ChatMessage[] | undefined,
            ownSanction: (data.ownSanction as ChatSanction | null) ?? null,
            presence: data.presence as LiveChatPresenceUser[] | undefined,
            allSanctions: data.allSanctions as ChatSanction[] | undefined,
            modLogs: data.modLogs as ChatModLog[] | undefined,
            aiAutoModStats: data.aiAutoModStats as AiAutoModStats | undefined,
          });
          return;
        }

        if (type === 'chat:channel_messages') {
          if (data.channelId === activeChannelRef.current && Array.isArray(data.messages)) {
            setMessages(data.messages as ChatMessage[]);
            setMessagesLoading(false);
          }
          return;
        }

        if (type === 'chat:message:created') {
          const incoming = data.message as ChatMessage | undefined;
          if (!incoming || incoming.channelId !== activeChannelRef.current) return;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming].sort((a, b) => a.createdAt - b.createdAt);
          });
          setMessagesLoading(false);
          return;
        }

        if (type === 'chat:message:updated') {
          const msgId = String(data.messageId || '');
          const patch = data.patch as Partial<ChatMessage> | undefined;
          if (!msgId || !patch || data.channelId !== activeChannelRef.current) return;
          setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, ...patch } : m))
          );
          return;
        }

        if (type === 'chat:message:deleted') {
          const msgId = String(data.messageId || '');
          if (!msgId || data.channelId !== activeChannelRef.current) return;
          setMessages((prev) => prev.filter((m) => m.id !== msgId));
          setReplyingTo((curr) => (curr && curr.id === msgId ? null : curr));
          return;
        }

        if (type === 'chat:channel:cleared') {
          if (data.channelId !== activeChannelRef.current) return;
          const alertMsg = data.alertMessage as ChatMessage | undefined;
          setMessages(alertMsg ? [alertMsg] : []);
          setReplyingTo(null);
          setMessagesLoading(false);
          return;
        }

        if (type === 'chat:config:updated') {
          const nextCfg = data.config as ChatConfig | undefined;
          if (nextCfg) {
            const mergedCfg: ChatConfig = { ...DEFAULT_CHAT_CONFIG, ...nextCfg };
            setChatConfig(mergedCfg);
            setAiRulesDraft(mergedCfg.aiAutoModCustomRules || '');
          }
          return;
        }

        if (type === 'chat:automod:stats') {
          const stats = data.aiAutoModStats as AiAutoModStats | undefined;
          if (stats && isVerifiedModerator) {
            setAiAutoModStats(stats);
          }
          return;
        }

        if (type === 'chat:sanction:updated') {
          const sanction = data.sanction as ChatSanction | undefined;
          if (!sanction) return;
          if (sanction.userKey === ownUserKey) {
            setOwnSanction(sanction);
          }
          if (isVerifiedModerator) {
            setAllSanctions((prev) => {
              const filtered = prev.filter((s) => s.userKey !== sanction.userKey);
              return [sanction, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
            });
          }
          return;
        }

        if (type === 'chat:sanction:removed') {
          const removedKey = String(data.userKey || '');
          if (!removedKey) return;
          if (removedKey === ownUserKey) {
            setOwnSanction(null);
          }
          if (isVerifiedModerator) {
            setAllSanctions((prev) => prev.filter((s) => s.userKey !== removedKey));
          }
          return;
        }

        if (type === 'chat:modlog:created') {
          const log = data.log as ChatModLog | undefined;
          if (!log || !isVerifiedModerator) return;
          setModLogs((prev) => {
            if (prev.some((l) => l.id === log.id)) return prev;
            return [log, ...prev].slice(0, 120);
          });
          return;
        }

        if (type === 'chat:mention:alert') {
          const alert = data.alert as ChatMentionAlert | undefined;
          if (!alert?.id || seenWsPingIdsRef.current.has(alert.id)) return;
          seenWsPingIdsRef.current.add(alert.id);
          if (seenWsPingIdsRef.current.size > 100) {
            const first = seenWsPingIdsRef.current.values().next().value;
            if (first) seenWsPingIdsRef.current.delete(first);
          }
          if (
            !isAlertTargetingUser(
              alert,
              normalizedOwnEmail,
              ownUserKey,
              isVerifiedModerator
            )
          ) {
            return;
          }
          playPingNotificationSound();
          if (typeof document !== 'undefined' && document.hidden) {
            showBrowserMentionNotification({
              title: `${alert.senderUsername} pinged you in #${alert.channelId}`,
              body: alert.preview,
              tag: alert.id,
              onClick: () => {
                if (alert.channelId !== activeChannelRef.current) {
                  setActiveChannel(alert.channelId);
                }
              },
            });
          }
          // Show an inline banner when pinged in another channel or while scrolled up
          if (alert.channelId !== activeChannelRef.current) {
            setInChatPingBanner(alert);
            if (inChatPingTimerRef.current !== null) {
              window.clearTimeout(inChatPingTimerRef.current);
            }
            inChatPingTimerRef.current = window.setTimeout(() => {
              setInChatPingBanner(null);
              inChatPingTimerRef.current = null;
            }, 9000);
          }
          return;
        }

        if (type === 'chat:mod_sync') {
          if (isVerifiedModerator) {
            if (Array.isArray(data.allSanctions)) {
              setAllSanctions(data.allSanctions as ChatSanction[]);
            }
            if (Array.isArray(data.modLogs)) {
              setModLogs(data.modLogs as ChatModLog[]);
            }
          }
          return;
        }

        if (type === 'chat:error') {
          setMessagesLoading(false);
          if (
            !retriedAuthJoin &&
            (isVerifiedModerator || Boolean(authUid)) &&
            typeof data.message === 'string' &&
            data.message.toLowerCase().includes('verify with google')
          ) {
            retriedAuthJoin = true;
            void sendJoinFrame(true);
            return;
          }
          if (typeof data.message === 'string' && data.message) {
            flashToast('err', data.message);
          }
          return;
        }

        if (type === 'chat:presence') {
          if (Array.isArray(data.users)) {
            setLivePresence(data.users as LiveChatPresenceUser[]);
          }
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsConnected(false);
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        const delay = Math.min(1000 * 2 ** reconnectAttempt, 10_000);
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      };
    };

    // Initial HTTP hydrate for instant first paint (uses server memory cache — 0 forced Firestore scans)
    const activeUsername = currentUserName || normalizedOwnEmail.split('@')[0];
    void fetchLiveChatState({
      channelId: activeChannelRef.current,
      email: normalizedOwnEmail,
      username: activeUsername,
      includeModToken: isVerifiedModerator || Boolean(authUid),
      refresh: false,
    })
      .then((snap) => {
        if (!disposed) applyServerSnapshot(snap);
      })
      .catch(() => {
        if (!disposed) setMessagesLoading(false);
      });

    connect();

    const onOnlineOrVisible = () => {
      if (disposed || document.visibilityState === 'hidden') return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        void fetchLiveChatState({
          channelId: activeChannelRef.current,
          email: normalizedOwnEmail,
          username: activeUsername,
          includeModToken: isVerifiedModerator || Boolean(authUid),
          refresh: false,
        })
          .then((snap) => {
            if (!disposed) applyServerSnapshot(snap);
          })
          .catch(() => {});
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        reconnectAttempt = 0;
        connect();
      }
    };

    const onPageHide = () => {
      notifyLeaveChat(normalizedOwnEmail);
    };

    window.addEventListener('online', onOnlineOrVisible);
    window.addEventListener('focus', onOnlineOrVisible);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onOnlineOrVisible);

    return () => {
      disposed = true;
      window.removeEventListener('online', onOnlineOrVisible);
      window.removeEventListener('focus', onOnlineOrVisible);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onOnlineOrVisible);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (typingIdleTimerRef.current !== null) {
        window.clearTimeout(typingIdleTimerRef.current);
      }
      cleanupSocket();
      notifyLeaveChat(normalizedOwnEmail);
    };
  }, [
    normalizedOwnEmail,
    ownUserKey,
    currentUserName,
    isVerifiedModerator,
    authUid,
    applyServerSnapshot,
    flashToast,
  ]);

  // 2. Live channel switch over WebSocket (with 1.8s HTTP safety fallback so loading never stalls)
  useEffect(() => {
    if (!normalizedOwnEmail) return;
    if (!isVerifiedModerator && activeChannel === 'staff-only') return;

    let cancelled = false;
    const loadViaHttp = () => {
      void fetchLiveChatState({
        channelId: activeChannel,
        email: normalizedOwnEmail,
        username: currentUserName || normalizedOwnEmail.split('@')[0],
        includeModToken: isVerifiedModerator,
        refresh: false,
      })
        .then((snap) => {
          if (!cancelled) applyServerSnapshot(snap);
        })
        .catch(() => {
          if (!cancelled) setMessagesLoading(false);
        });
    };

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      setMessagesLoading(true);
      ws.send(JSON.stringify({ type: 'chat:switch_channel', channelId: activeChannel }));
      const fallbackTimer = window.setTimeout(() => {
        if (!cancelled) loadViaHttp();
      }, 1800);
      return () => {
        cancelled = true;
        window.clearTimeout(fallbackTimer);
      };
    }

    setMessagesLoading(true);
    loadViaHttp();

    return () => {
      cancelled = true;
    };
  }, [
    activeChannel,
    normalizedOwnEmail,
    currentUserName,
    isVerifiedModerator,
    applyServerSnapshot,
  ]);

  // 4. Automatic HTTP live fallback whenever WebSocket isn't confirmed connected (e.g. strict HTTP-only proxies)
  useEffect(() => {
    if (wsConnected || !normalizedOwnEmail) return;
    let cancelled = false;
    const poll = () => {
      if (document.visibilityState === 'hidden') return;
      void fetchLiveChatState({
        channelId: activeChannelRef.current,
        email: normalizedOwnEmail,
        username: currentUserName || normalizedOwnEmail.split('@')[0],
        includeModToken: isVerifiedModerator,
        refresh: false,
      })
        .then((snap) => {
          if (!cancelled) applyServerSnapshot(snap);
        })
        .catch(() => {
          // Ignore transient poll failure
        });
    };
    const id = window.setInterval(poll, 12_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [
    wsConnected,
    normalizedOwnEmail,
    currentUserName,
    isVerifiedModerator,
    applyServerSnapshot,
  ]);

  // Auto-scroll when new messages arrive in the active channel
  useEffect(() => {
    if (messages.length > prevMsgCountRef.current) {
      feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length, activeChannel]);

  const activeSanctions = useMemo(
    () => allSanctions.filter((s) => isSanctionActive(s, nowMs)),
    [allSanctions, nowMs]
  );

  const sanctionByUserKey = useMemo(() => {
    const map = new Map<string, ChatSanction>();
    for (const s of activeSanctions) {
      map.set(s.userKey, s);
    }
    return map;
  }, [activeSanctions]);

  const ownActiveSanction = useMemo(
    () => (isSanctionActive(ownSanction, nowMs) ? ownSanction : null),
    [ownSanction, nowMs]
  );

  // Slow mode remaining seconds for non-staff
  const slowModeRemaining = useMemo(() => {
    if (isVerifiedModerator || chatConfig.slowModeSeconds <= 0 || !lastSentAt) {
      return 0;
    }
    const elapsedSec = (nowMs - lastSentAt) / 1000;
    return Math.max(0, Math.ceil(chatConfig.slowModeSeconds - elapsedSec));
  }, [isVerifiedModerator, chatConfig.slowModeSeconds, lastSentAt, nowMs]);

  const isOwnerChatAccount =
    currentUserRole === 'Owner' ||
    isRainbowOwnerIdentity(normalizedOwnEmail, ownUserKey);

  const canSendNow =
    Boolean(normalizedOwnEmail) &&
    (isOwnerChatAccount ||
      (!ownActiveSanction &&
        (isVerifiedModerator || (!chatConfig.locked && slowModeRemaining === 0))));

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.pinned),
    [messages]
  );

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        m.username.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  const typingUsersInChannel = useMemo(
    () =>
      livePresence.filter(
        (p) =>
          p.typing &&
          p.channelId === activeChannel &&
          p.userKey !== ownUserKey
      ),
    [livePresence, activeChannel, ownUserKey]
  );

  // Strictly live participants who are actually in the chat right now (WS + active HTTP fallback)
  const activeChatMembers = useMemo(() => {
    const map = new Map<
      string,
      {
        userKey: string;
        email: string;
        username: string;
        role: ChatRole;
        channelId: ChatChannelId;
        typing: boolean;
      }
    >();

    for (const p of livePresence) {
      if (!isVerifiedModerator && p.channelId === 'staff-only') continue;
      map.set(p.userKey, {
        userKey: p.userKey,
        email: p.email,
        username: p.username,
        role: p.role,
        channelId: p.channelId,
        typing: Boolean(p.typing),
      });
    }

    // Always include yourself while viewing the chat (even during initial connect handshake)
    if (normalizedOwnEmail && ownUserKey) {
      const existingSelf = map.get(ownUserKey);
      const selfIsRainbowOwner = isRainbowOwnerIdentity(
        normalizedOwnEmail,
        ownUserKey
      );
      map.set(ownUserKey, {
        userKey: ownUserKey,
        email: normalizedOwnEmail,
        username:
          existingSelf?.username ||
          currentUserName ||
          normalizedOwnEmail.split('@')[0],
        role: selfIsRainbowOwner
          ? 'Owner'
          : isVerifiedModerator
          ? currentUserRole
          : 'User',
        channelId: activeChannel,
        typing: false,
      });
    }

    const roleOrder: Record<ChatRole, number> = {
      Owner: 0,
      Admin: 1,
      Mod: 2,
      User: 3,
    };
    return Array.from(map.values()).sort((a, b) => {
      if (a.userKey === ownUserKey) return -1;
      if (b.userKey === ownUserKey) return 1;
      const roleA: ChatRole = isRainbowOwnerIdentity(a.email, a.userKey)
        ? 'Owner'
        : a.role;
      const roleB: ChatRole = isRainbowOwnerIdentity(b.email, b.userKey)
        ? 'Owner'
        : b.role;
      if (roleOrder[roleA] !== roleOrder[roleB]) {
        return roleOrder[roleA] - roleOrder[roleB];
      }
      return a.username.localeCompare(b.username);
    });
  }, [
    livePresence,
    isVerifiedModerator,
    normalizedOwnEmail,
    ownUserKey,
    currentUserName,
    currentUserRole,
    activeChannel,
  ]);

  const membersInCurrentChannel = useMemo(
    () => activeChatMembers.filter((m) => m.channelId === activeChannel),
    [activeChatMembers, activeChannel]
  );

  // Directory of everyone you can @ping (online chat members, recent chatters, registered users, + @everyone)
  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    const map = new Map<string, MentionCandidate>();

    const upsert = (
      userKey: string,
      email: string,
      username: string,
      role: ChatRole,
      online: boolean
    ) => {
      const cleanEmail = normalizeEmail(email);
      const cleanKey = String(userKey || (cleanEmail ? emailToKey(cleanEmail) : ''))
        .trim()
        .toLowerCase();
      if (!cleanKey || cleanKey === ownUserKey) return;
      const existing = map.get(cleanKey);
      const finalName =
        String(username || '').trim() ||
        existing?.username ||
        cleanEmail.split('@')[0] ||
        cleanKey;
      const handleBase = finalName.includes(' ')
        ? cleanEmail.split('@')[0] || finalName.replace(/\s+/g, '')
        : finalName;
      map.set(cleanKey, {
        id: cleanKey,
        userKey: cleanKey,
        email: cleanEmail || existing?.email || '',
        username: finalName,
        handle: handleBase.replace(/^@+/, ''),
        role:
          isRainbowOwnerIdentity(cleanEmail || existing?.email, cleanKey)
            ? 'Owner'
            : existing?.role === 'Owner'
            ? 'Owner'
            : role !== 'User'
            ? role
            : existing?.role || 'User',
        online: online || Boolean(existing?.online),
      });
    };

    for (const m of activeChatMembers) {
      upsert(m.userKey, m.email, m.username, m.role, true);
    }
    for (const msg of messages) {
      if (!msg.isSystemAlert) {
        upsert(msg.userKey, msg.email, msg.username, msg.role, false);
      }
    }
    for (const u of registeredUsers) {
      const uRole: ChatRole = isRainbowOwnerIdentity(u.email)
        ? 'Owner'
        : u.role === 'admin'
        ? 'Admin'
        : u.role === 'moderator'
        ? 'Mod'
        : 'User';
      upsert(emailToKey(u.email), u.email, u.displayName || u.email.split('@')[0], uRole, false);
    }

    const sortedUsers = Array.from(map.values()).sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.username.localeCompare(b.username);
    });

    const everyoneItem: MentionCandidate = {
      id: 'everyone',
      userKey: 'everyone',
      email: '',
      username: 'everyone',
      handle: 'everyone',
      role: 'User',
      online: true,
      isEveryone: true,
    };

    return [everyoneItem, ...sortedUsers];
  }, [activeChatMembers, messages, registeredUsers, ownUserKey]);

  const filteredMentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.trim().toLowerCase();
    if (!q) return mentionCandidates.slice(0, 8);
    return mentionCandidates
      .filter((c) => {
        if (c.isEveryone) {
          return 'everyone'.includes(q) || 'all'.includes(q) || 'here'.includes(q);
        }
        return (
          c.username.toLowerCase().includes(q) ||
          c.handle.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [mentionCandidates, mentionQuery]);

  const syncMentionStateFromInput = useCallback((value: string, cursorPos: number | null) => {
    const pos = typeof cursorPos === 'number' ? cursorPos : value.length;
    const beforeCursor = value.slice(0, pos);
    const match = /(?:^|[\s([{"'])@([a-zA-Z0-9._-]{0,40})$/.exec(beforeCursor);
    if (match) {
      const atIndex = beforeCursor.lastIndexOf('@');
      setMentionQuery(match[1]);
      setMentionAnchorStart(atIndex);
      setMentionActiveIdx(0);
    } else {
      setMentionQuery(null);
      setMentionAnchorStart(-1);
    }
  }, []);

  const insertMentionCandidate = useCallback(
    (candidate: MentionCandidate) => {
      const tokenText = candidate.isEveryone
        ? '@everyone'
        : `@${candidate.handle || candidate.username}`;
      pendingMentionsRef.current.add(candidate.isEveryone ? 'everyone' : candidate.userKey);

      setDraft((prev) => {
        const input = draftInputRef.current;
        const cursor = input?.selectionStart ?? prev.length;
        if (mentionAnchorStart >= 0 && mentionAnchorStart <= cursor) {
          const before = prev.slice(0, mentionAnchorStart);
          const after = prev.slice(cursor);
          const sep = after.startsWith(' ') ? '' : ' ';
          return `${before}${tokenText}${sep}${after}`;
        }
        const trimmedEnd = prev.length > 0 && !/\s$/.test(prev) ? `${prev} ` : prev;
        return `${trimmedEnd}${tokenText} `;
      });
      setMentionQuery(null);
      setMentionAnchorStart(-1);
      setMentionActiveIdx(0);
      window.setTimeout(() => {
        draftInputRef.current?.focus();
      }, 0);
    },
    [mentionAnchorStart]
  );

  const quickPingUser = useCallback(
    (target: { userKey: string; email?: string; username: string }) => {
      if (!target.userKey || target.userKey === ownUserKey) return;
      const cleanEmail = normalizeEmail(target.email || '');
      const handleBase = target.username.includes(' ')
        ? cleanEmail.split('@')[0] || target.username.replace(/\s+/g, '')
        : target.username;
      const tokenText = `@${handleBase.replace(/^@+/, '')}`;
      pendingMentionsRef.current.add(target.userKey);
      setDraft((prev) => {
        if (prev.toLowerCase().includes(tokenText.toLowerCase())) {
          return prev;
        }
        const prefix = prev.length > 0 && !/\s$/.test(prev) ? `${prev} ` : prev;
        return `${prefix}${tokenText} `;
      });
      setMentionQuery(null);
      setMentionAnchorStart(-1);
      window.setTimeout(() => {
        draftInputRef.current?.focus();
      }, 0);
    },
    [ownUserKey]
  );

  const handleTogglePingSound = useCallback(async () => {
    const next = !pingSoundOn;
    setPingSoundOn(next);
    setPingSoundEnabled(next);
    if (next) {
      playPingNotificationSound();
      if (getBrowserNotificationStatus() === 'default') {
        const perm = await requestBrowserNotificationPermission();
        setDesktopNotifPerm(perm);
      }
      flashToast('ok', 'Ping notifications & sound enabled.');
    } else {
      flashToast('ok', 'Ping sound muted (visual notifications stay on).');
    }
  }, [pingSoundOn, flashToast]);

  const membersInOtherChannels = useMemo(
    () => activeChatMembers.filter((m) => m.channelId !== activeChannel),
    [activeChatMembers, activeChannel]
  );

  const channelMemberCounts = useMemo(() => {
    const counts: Record<ChatChannelId, number> = {
      general: 0,
      support: 0,
      'staff-only': 0,
    };
    for (const m of activeChatMembers) {
      counts[m.channelId] = (counts[m.channelId] || 0) + 1;
    }
    return counts;
  }, [activeChatMembers]);

  const currentChannelObj =
    CHAT_CHANNELS.find((c) => c.id === activeChannel) || CHAT_CHANNELS[0];

  const notifyTyping = useCallback((isTyping: boolean) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (typingSentRef.current !== isTyping) {
      typingSentRef.current = isTyping;
      ws.send(JSON.stringify({ type: 'chat:typing', typing: isTyping }));
    }
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    if (isTyping) {
      typingIdleTimerRef.current = window.setTimeout(() => {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'chat:typing', typing: false }));
        }
        typingSentRef.current = false;
        typingIdleTimerRef.current = null;
      }, 2800);
    }
  }, []);

  // --- Handlers ---

  const startReplyTo = useCallback(
    (msg: ChatMessage) => {
      if (msg.isSystemAlert) return;
      setReplyingTo(msg);
      if (isVerifiedModerator && sendMode === 'system') {
        setSendMode('normal');
      }
      window.setTimeout(() => {
        draftInputRef.current?.focus();
      }, 0);
    },
    [isVerifiedModerator, sendMode]
  );

  const jumpToMessage = useCallback(
    (messageId: string) => {
      const targetEl = messageElRefs.current[messageId];
      if (!targetEl) {
        flashToast('err', 'Original message is no longer in this feed.');
        return;
      }
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(messageId);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedMsgId((curr) => (curr === messageId ? null : curr));
        highlightTimerRef.current = null;
      }, 2200);
    },
    [flashToast]
  );

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const raw = draft.trim();
    if (!raw || sending || !normalizedOwnEmail) return;

    if (!isOwnerChatAccount && ownActiveSanction) {
      flashToast(
        'err',
        ownActiveSanction.type === 'ban'
          ? 'You are banned from public chat.'
          : `You are muted (${formatCountdown(ownActiveSanction.expiresAt, nowMs)}).`
      );
      return;
    }

    if (!isVerifiedModerator) {
      if (chatConfig.locked) {
        flashToast('err', 'Chat is currently locked by moderators.');
        return;
      }
      if (slowModeRemaining > 0) {
        flashToast(
          'err',
          `Slow mode active — wait ${slowModeRemaining}s before sending.`
        );
        return;
      }
    }

    // Immediate client pre-check for Auto-Mod block mode (also enforced authoritatively on server)
    if (!isVerifiedModerator && chatConfig.bannedWords.length > 0) {
      const check = applyAutoMod(
        raw,
        chatConfig.bannedWords,
        chatConfig.autoModAction
      );
      if (check.blocked) {
        flashToast(
          'err',
          'Message blocked by Auto-Mod (matched filtered term).'
        );
        return;
      }
    }

    const effectiveSendMode: SendMode = isVerifiedModerator
      ? sendMode
      : 'normal';
    const replyTargetId =
      effectiveSendMode !== 'system' && replyingTo ? replyingTo.id : undefined;

    setSending(true);
    notifyTyping(false);
    setMentionQuery(null);
    setMentionAnchorStart(-1);
    const explicitMentions = Array.from(pendingMentionsRef.current);
    try {
      const res = await sendChatMessage({
        channelId: activeChannel,
        email: normalizedOwnEmail,
        username: currentUserName || normalizedOwnEmail.split('@')[0],
        text: raw,
        sendMode: effectiveSendMode,
        includeModToken: isVerifiedModerator,
        mentions: explicitMentions,
        replyToMessageId: replyTargetId,
      });
      pendingMentionsRef.current.clear();
      setDraft('');
      setReplyingTo(null);
      setLastSentAt(Date.now());
      // Idempotently insert sent message immediately (WS broadcast deduplicates by id)
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message].sort((a, b) => a.createdAt - b.createdAt);
      });
      if (res.aiAutoMod?.verdict === 'warn') {
        flashToast('err', `AI AutoMod warning: ${res.aiAutoMod.reason}`);
      } else if (res.aiAutoMod?.verdict === 'censor') {
        flashToast('ok', `AI AutoMod filtered your message: ${res.aiAutoMod.reason}`);
      } else if (res.censored) {
        flashToast('ok', 'Message sent (Auto-Mod censored restricted words).');
      }
    } catch (err) {
      if (err instanceof ChatApiError) {
        if (err.sanction) {
          setOwnSanction(err.sanction);
        }
        if (err.retryAfterSeconds && chatConfig.slowModeSeconds > 0) {
          setLastSentAt(
            Date.now() - (chatConfig.slowModeSeconds - err.retryAfterSeconds) * 1000
          );
        }
        flashToast('err', err.message);
      } else {
        flashToast(
          'err',
          'Could not send message. Make sure your account is whitelisted and chat is unlocked.'
        );
      }
    } finally {
      setSending(false);
    }
  };

  const buildBaseConfigPayload = (
    overrides: Partial<Omit<ChatConfig, 'updatedBy' | 'updatedAt'>>
  ): Omit<ChatConfig, 'updatedBy' | 'updatedAt'> => ({
    locked: chatConfig.locked,
    slowModeSeconds: chatConfig.slowModeSeconds,
    bannedWords: chatConfig.bannedWords,
    autoModAction: chatConfig.autoModAction,
    aiAutoModEnabled: chatConfig.aiAutoModEnabled,
    aiAutoModSensitivity: chatConfig.aiAutoModSensitivity,
    aiAutoModAutoMute: chatConfig.aiAutoModAutoMute,
    aiAutoModCustomRules: chatConfig.aiAutoModCustomRules,
    ...overrides,
  });

  const handleToggleLock = async () => {
    if (!isVerifiedModerator || !authUid || configBusy) return;
    setConfigBusy(true);
    try {
      const nextLocked = !chatConfig.locked;
      const updated = await saveChatConfig({
        config: buildBaseConfigPayload({ locked: nextLocked }),
        actorName: currentUserName || normalizedOwnEmail,
        logAction: nextLocked ? 'Locked chat' : 'Unlocked chat',
        logDetail: nextLocked
          ? 'Froze public chat for all non-staff users'
          : 'Re-opened public chat for whitelisted users',
        logSeverity: nextLocked ? 'warning' : 'info',
      });
      setChatConfig(updated);
      flashToast(
        'ok',
        nextLocked ? 'Chat locked (staff only)' : 'Chat unlocked for members'
      );
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to update chat lock status.'
      );
    } finally {
      setConfigBusy(false);
    }
  };

  const handleChangeSlowMode = async (seconds: SlowModeSeconds) => {
    if (!isVerifiedModerator || !authUid || configBusy) return;
    setConfigBusy(true);
    try {
      const updated = await saveChatConfig({
        config: buildBaseConfigPayload({ slowModeSeconds: seconds }),
        actorName: currentUserName || normalizedOwnEmail,
        logAction: seconds === 0 ? 'Disabled Slow Mode' : `Slow Mode ${seconds}s`,
        logDetail:
          seconds === 0
            ? 'Removed message cooldown'
            : `Limited member messages to 1 every ${seconds} seconds`,
        logSeverity: 'info',
      });
      setChatConfig(updated);
      flashToast(
        'ok',
        seconds === 0 ? 'Slow mode turned off' : `Slow mode set to ${seconds}s`
      );
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to update slow mode.'
      );
    } finally {
      setConfigBusy(false);
    }
  };

  const handleChangeAutoModAction = async (nextAction: AutoModAction) => {
    if (!isVerifiedModerator || !authUid || configBusy) return;
    setConfigBusy(true);
    try {
      const updated = await saveChatConfig({
        config: buildBaseConfigPayload({ autoModAction: nextAction }),
        actorName: currentUserName || normalizedOwnEmail,
        logAction: 'Updated Auto-Mod mode',
        logDetail:
          nextAction === 'block'
            ? 'Messages with banned words are now blocked'
            : 'Messages with banned words are now censored with ***',
        logSeverity: 'info',
      });
      setChatConfig(updated);
      flashToast(
        'ok',
        nextAction === 'block'
          ? 'Auto-Mod now blocks matched messages'
          : 'Auto-Mod now censors matched words (***)'
      );
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to update Auto-Mod mode.'
      );
    } finally {
      setConfigBusy(false);
    }
  };

  const handleToggleAiAutoMod = async () => {
    if (!isVerifiedModerator || !authUid || configBusy) return;
    setConfigBusy(true);
    try {
      const nextEnabled = !chatConfig.aiAutoModEnabled;
      const updated = await saveChatConfig({
        config: buildBaseConfigPayload({ aiAutoModEnabled: nextEnabled }),
        actorName: currentUserName || normalizedOwnEmail,
        logAction: nextEnabled ? 'Enabled AI AutoMod' : 'Disabled AI AutoMod',
        logDetail: nextEnabled
          ? `Autonomous AI moderation active (${chatConfig.aiAutoModSensitivity} sensitivity)`
          : 'Paused autonomous AI moderation in public chat',
        logSeverity: nextEnabled ? 'info' : 'warning',
      });
      setChatConfig(updated);
      flashToast(
        'ok',
        nextEnabled
          ? 'AI AutoMod is now actively moderating public chat'
          : 'AI AutoMod paused'
      );
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to toggle AI AutoMod.'
      );
    } finally {
      setConfigBusy(false);
    }
  };

  const handleChangeAiSensitivity = async (sensitivity: AiAutoModSensitivity) => {
    if (!isVerifiedModerator || !authUid || configBusy) return;
    setConfigBusy(true);
    try {
      const updated = await saveChatConfig({
        config: buildBaseConfigPayload({ aiAutoModSensitivity: sensitivity }),
        actorName: currentUserName || normalizedOwnEmail,
        logAction: `AI AutoMod sensitivity: ${sensitivity}`,
        logDetail: `Set autonomous AI moderation strictness to ${sensitivity}`,
        logSeverity: 'info',
      });
      setChatConfig(updated);
      flashToast('ok', `AI AutoMod set to ${sensitivity} mode`);
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to update AI sensitivity.'
      );
    } finally {
      setConfigBusy(false);
    }
  };

  const handleToggleAiAutoMute = async () => {
    if (!isVerifiedModerator || !authUid || configBusy) return;
    setConfigBusy(true);
    try {
      const nextAutoMute = !chatConfig.aiAutoModAutoMute;
      const updated = await saveChatConfig({
        config: buildBaseConfigPayload({ aiAutoModAutoMute: nextAutoMute }),
        actorName: currentUserName || normalizedOwnEmail,
        logAction: nextAutoMute
          ? 'Enabled AI Auto-Mute'
          : 'Disabled AI Auto-Mute',
        logDetail: nextAutoMute
          ? 'AI AutoMod will automatically mute severe or repeat offenders'
          : 'AI AutoMod will block/warn without issuing automatic mutes',
        logSeverity: 'info',
      });
      setChatConfig(updated);
      flashToast(
        'ok',
        nextAutoMute
          ? 'AI Auto-Mute enabled for repeat/severe offenders'
          : 'AI Auto-Mute disabled (block & warn only)'
      );
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to update AI Auto-Mute.'
      );
    } finally {
      setConfigBusy(false);
    }
  };

  const handleSaveAiCustomRules = async (e: FormEvent) => {
    e.preventDefault();
    if (!isVerifiedModerator || !authUid || configBusy) return;
    const cleaned = aiRulesDraft.trim().slice(0, 400);
    setConfigBusy(true);
    try {
      const updated = await saveChatConfig({
        config: buildBaseConfigPayload({ aiAutoModCustomRules: cleaned }),
        actorName: currentUserName || normalizedOwnEmail,
        logAction: 'Updated AI AutoMod rules',
        logDetail: cleaned
          ? `Custom AI rules: "${cleaned.slice(0, 120)}"`
          : 'Cleared custom AI AutoMod rules',
        logSeverity: 'info',
      });
      setChatConfig(updated);
      setAiRulesDraft(updated.aiAutoModCustomRules || '');
      flashToast('ok', 'Saved custom AI AutoMod rules');
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to save custom AI rules.'
      );
    } finally {
      setConfigBusy(false);
    }
  };

  const handleRunAiAutoModTest = async (e: FormEvent) => {
    e.preventDefault();
    const sample = aiTestInput.trim();
    if (!sample || !isVerifiedModerator || !authUid || aiTestBusy) return;
    setAiTestBusy(true);
    try {
      const result = await testAiAutoModMessage({
        text: sample,
        channelId: activeChannel === 'support' ? 'support' : 'general',
      });
      setAiTestResult(result);
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'AI AutoMod test failed.'
      );
    } finally {
      setAiTestBusy(false);
    }
  };

  const handleAddBannedWord = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = newBannedWord.trim().toLowerCase();
    if (!cleaned || !isVerifiedModerator || !authUid || configBusy) return;
    if (chatConfig.bannedWords.includes(cleaned)) {
      flashToast('err', `"${cleaned}" is already in the filter.`);
      return;
    }
    setConfigBusy(true);
    try {
      const updated = await saveChatConfig({
        config: buildBaseConfigPayload({
          bannedWords: [...chatConfig.bannedWords, cleaned],
        }),
        actorName: currentUserName || normalizedOwnEmail,
        logAction: 'Added Auto-Mod filter',
        logDetail: `Added banned term "${cleaned}"`,
        logSeverity: 'info',
      });
      setChatConfig(updated);
      setNewBannedWord('');
      flashToast('ok', `Added "${cleaned}" to Auto-Mod filter`);
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to add filter word.'
      );
    } finally {
      setConfigBusy(false);
    }
  };

  const handleRemoveBannedWord = async (word: string) => {
    if (!isVerifiedModerator || !authUid || configBusy) return;
    setConfigBusy(true);
    try {
      const updated = await saveChatConfig({
        config: buildBaseConfigPayload({
          bannedWords: chatConfig.bannedWords.filter((w) => w !== word),
        }),
        actorName: currentUserName || normalizedOwnEmail,
        logAction: 'Removed Auto-Mod filter',
        logDetail: `Removed banned term "${word}"`,
        logSeverity: 'info',
      });
      setChatConfig(updated);
      flashToast('ok', `Removed "${word}" from Auto-Mod filter`);
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to remove filter word.'
      );
    } finally {
      setConfigBusy(false);
    }
  };

  const handleClearChannel = async () => {
    if (!isVerifiedModerator || !authUid || clearing) return;
    setClearing(true);
    try {
      const removed = await clearChannelMessages({
        channelId: activeChannel,
        actorName: currentUserName || normalizedOwnEmail,
      });
      setConfirmClearOpen(false);
      flashToast('ok', `Cleared ${removed} message(s) in #${activeChannel}`);
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to clear channel messages.'
      );
    } finally {
      setClearing(false);
    }
  };

  const handleSanctionAction = async (
    type: 'mute' | 'ban',
    durationKey?: MuteDurationKey
  ) => {
    if (!selectedTarget || !isVerifiedModerator || !authUid || sanctionBusy) {
      return;
    }
    setSanctionBusy(true);
    try {
      await applyChatSanction({
        targetEmail: selectedTarget.email,
        targetUsername: selectedTarget.username,
        type,
        durationKey,
        reason: sanctionReason,
        channelId: activeChannel,
        actorName: currentUserName || normalizedOwnEmail,
      });
      flashToast(
        'ok',
        type === 'ban'
          ? `Banned ${selectedTarget.username} from chat`
          : `Muted ${selectedTarget.username} (${durationKey})`
      );
      setSelectedTarget(null);
      setSanctionReason('');
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error
          ? err.message
          : 'Failed to apply chat moderation action.'
      );
    } finally {
      setSanctionBusy(false);
    }
  };

  const handleWarnTarget = async (
    target: ChatTargetUser,
    messageId?: string
  ) => {
    if (!isVerifiedModerator || !authUid) return;
    try {
      await warnChatUser({
        channelId: activeChannel,
        targetUsername: target.username,
        targetEmail: target.email,
        reason: sanctionReason,
        messageId,
        actorName: currentUserName || normalizedOwnEmail,
      });
      flashToast('ok', `Issued warning to ${target.username}`);
      setSelectedTarget(null);
      setSanctionReason('');
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to warn user.'
      );
    }
  };

  const handleLiftSanction = async (sanction: ChatSanction) => {
    if (!isVerifiedModerator || !authUid) return;
    try {
      await liftChatSanction({
        sanction,
        actorName: currentUserName || normalizedOwnEmail,
      });
      setAllSanctions((prev) => prev.filter((s) => s.userKey !== sanction.userKey));
      flashToast('ok', `Restored chat access for ${sanction.username}`);
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to lift chat restriction.'
      );
    }
  };

  const handleTogglePin = async (message: ChatMessage) => {
    if (!isVerifiedModerator || !authUid) return;
    try {
      await togglePinChatMessage({
        message,
        actorName: currentUserName || normalizedOwnEmail,
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === message.id ? { ...m, pinned: !message.pinned } : m
        )
      );
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to update pinned message.'
      );
    }
  };

  const handleDeleteMessage = async (message: ChatMessage) => {
    if (!isVerifiedModerator || !authUid) return;
    try {
      await deleteChatMessage({
        message,
        actorName: currentUserName || normalizedOwnEmail,
      });
      setMessages((prev) => prev.filter((m) => m.id !== message.id));
    } catch (err) {
      flashToast(
        'err',
        err instanceof Error ? err.message : 'Failed to delete message.'
      );
    }
  };

  const isGeneralModeIdentity = (
    email?: string | null,
    userKey?: string | null
  ): boolean => {
    const cleanEmail = normalizeEmail(String(email || ''));
    const cleanKey = String(userKey || '').trim().toLowerCase();
    return cleanEmail === '500705@bsd48.org' || cleanKey === '500705_bsd48_org';
  };

  const resolveDisplayRole = (
    role: ChatRole,
    email?: string | null,
    userKey?: string | null
  ): ChatRole => {
    if (role === 'Owner' || isRainbowOwnerIdentity(email, userKey)) {
      return 'Owner';
    }
    if (isGeneralModeIdentity(email, userKey)) {
      return 'Admin';
    }
    return role;
  };

  const isSelfRainbowOwner =
    currentUserRole === 'Owner' ||
    isRainbowOwnerIdentity(normalizedOwnEmail, ownUserKey);

  const isSelfGeneralMode = isGeneralModeIdentity(
    normalizedOwnEmail,
    ownUserKey
  );

  const renderRoleBadge = (
    role: ChatRole,
    email?: string | null,
    userKey?: string | null,
    size: 'xs' | 'sm' = 'sm'
  ) => {
    const effective = resolveDisplayRole(role, email, userKey);
    if (effective === 'Owner') {
      return <RainbowOwnerBadge size={size} label="Owner" />;
    }
    if (isGeneralModeIdentity(email, userKey)) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wide bg-red-600/15 text-red-700 dark:text-red-300 border border-red-500/40">
          General
        </span>
      );
    }
    if (effective === 'Admin') {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wide bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
          Admin
        </span>
      );
    }
    if (effective === 'Mod') {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wide bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30">
          Mod
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium uppercase tracking-wide bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
        User
      </span>
    );
  };

  const isSelfPermanentSlsOwner = isPermanentSlsOwnerEmail(normalizedOwnEmail);
  const hasOwnSlsExperience = isSelfPermanentSlsOwner || Boolean(slsOwnerPreviewActive);
  const shouldShowSlsBadgeForEmail = (email: string | null | undefined) => {
    const norm = normalizeEmail(email || '');
    if (!norm) return false;
    if (norm === normalizedOwnEmail) {
      return hasOwnSlsExperience && slsBadgeEquipped;
    }
    return isPermanentSlsOwnerEmail(norm);
  };

  const containerHeightClass =
    mode === 'admin'
      ? 'h-[calc(100vh-14.5rem)] min-h-[600px] rounded-2xl border border-zinc-200 dark:border-zinc-800/80 overflow-hidden'
      : 'h-full overflow-hidden';

  const selectedTargetSanction = selectedTarget
    ? sanctionByUserKey.get(selectedTarget.userKey)
    : null;

  return (
    <div
      className={`flex flex-col bg-[#FAFAFA] dark:bg-[#0A0C10] ${containerHeightClass}`}
    >
      {/* Top Bar: Channel Title, Search, Live Admin Controls */}
      <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#11141B] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50 truncate">
                {currentChannelObj.name}
              </h2>
              {chatConfig.locked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                  <Lock className="h-2.5 w-2.5" /> Locked
                </span>
              )}
              {chatConfig.slowModeSeconds > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  <Clock className="h-2.5 w-2.5" /> {chatConfig.slowModeSeconds}s Slow
                </span>
              )}
              {chatConfig.aiAutoModEnabled && activeChannel !== 'staff-only' && (
                <span
                  title={`Autonomous AI AutoMod active (${chatConfig.aiAutoModSensitivity} mode)`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                >
                  <Bot className="h-2.5 w-2.5" /> AI AutoMod
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              {currentChannelObj.description}
            </p>
          </div>
        </div>

        {/* Right Controls: Search + Verified Staff Switches */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Instant Search Bar */}
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search messages or user..."
              className="h-8 w-44 sm:w-52 pl-8 pr-7 rounded-lg text-xs bg-zinc-100 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Ping Sound & Desktop Notification Toggle */}
          <button
            type="button"
            onClick={() => void handleTogglePingSound()}
            title={
              pingSoundOn
                ? desktopNotifPerm === 'granted'
                  ? 'Ping sound & browser notifications are ON (click to mute sound)'
                  : 'Ping sound is ON (click to mute sound)'
                : 'Ping sound is muted (click to turn on)'
            }
            className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
              pingSoundOn
                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/20'
                : 'bg-zinc-100 dark:bg-[#0D1017] text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:border-amber-500/35'
            }`}
          >
            {pingSoundOn ? (
              <Bell className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <BellOff className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="hidden sm:inline">
              {pingSoundOn ? 'Pings: On' : 'Pings: Muted'}
            </span>
          </button>

          {hasOwnSlsExperience && onToggleSlsBadge && (
            <button
              type="button"
              onClick={onToggleSlsBadge}
              title="Toggle your SLS Owner badge next to your username"
              className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                slsBadgeEquipped
                  ? 'bg-red-600/15 text-red-700 dark:text-red-300 border-red-500/40 hover:bg-red-600/25'
                  : 'bg-zinc-100 dark:bg-[#0D1017] text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:border-red-500/40'
              }`}
            >
              <SlsOwnerBadge size="xs" />
              <span>{slsBadgeEquipped ? 'SLS Badge: On' : 'SLS Badge: Off'}</span>
            </button>
          )}

          {hasOwnSlsExperience && onOpenSlsWelcome && (
            <button
              type="button"
              onClick={onOpenSlsWelcome}
              title="Open SLS Owner Welcome Gift"
              aria-label="Open SLS Owner Welcome Gift"
              className="h-8 w-8 rounded-lg inline-flex items-center justify-center bg-red-600/12 border border-red-500/35 text-red-600 dark:text-red-400 hover:bg-red-600/20 transition-colors shrink-0"
            >
              <Gift className="h-3.5 w-3.5" />
            </button>
          )}

          {!isVerifiedModerator && hasAdminOrModRole && onVerifyModerator && (
            <button
              type="button"
              disabled={signingIn}
              onClick={onVerifyModerator}
              className="h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors"
            >
              <Shield className="h-3.5 w-3.5" />
              <span>{signingIn ? 'Verifying...' : 'Unlock Mod Tools'}</span>
            </button>
          )}

          {isVerifiedModerator && (
            <>
              {/* Lock Chat Switch */}
              <button
                type="button"
                disabled={configBusy}
                onClick={() => void handleToggleLock()}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors ${
                  chatConfig.locked
                    ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-500'
                    : 'bg-zinc-100 dark:bg-[#0D1017] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-rose-500/50'
                }`}
              >
                {chatConfig.locked ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Unlock className="h-3.5 w-3.5" />
                )}
                <span>{chatConfig.locked ? 'Unlock' : 'Lock'}</span>
              </button>

              {/* Slow Mode Dropdown */}
              <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs bg-zinc-100 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300">
                <Clock className="h-3.5 w-3.5 text-zinc-400" />
                <select
                  aria-label="Slow Mode"
                  disabled={configBusy}
                  value={chatConfig.slowModeSeconds}
                  onChange={(e) =>
                    void handleChangeSlowMode(
                      Number(e.target.value) as SlowModeSeconds
                    )
                  }
                  className="bg-transparent text-xs font-medium focus:outline-none cursor-pointer"
                >
                  <option value={0} className="bg-white dark:bg-[#11141B]">
                    Slow: Off
                  </option>
                  <option value={5} className="bg-white dark:bg-[#11141B]">
                    Slow: 5s
                  </option>
                  <option value={15} className="bg-white dark:bg-[#11141B]">
                    Slow: 15s
                  </option>
                  <option value={30} className="bg-white dark:bg-[#11141B]">
                    Slow: 30s
                  </option>
                </select>
              </label>

              {/* Clear Channel Button */}
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 bg-zinc-100 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/50 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>

              {/* Toggle Moderation Side Panel (Mutes, Auto-Mod, Mod Logs) */}
              <button
                type="button"
                onClick={() => setShowModSidePanel((v) => !v)}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors ${
                  showModSidePanel
                    ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                    : 'bg-zinc-100 dark:bg-[#0D1017] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Mod Tools</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Toast */}
      {statusToast && (
        <div
          role="status"
          className={`px-4 py-2 text-xs font-medium border-b flex items-center justify-between shrink-0 ${
            statusToast.kind === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
          }`}
        >
          <span>{statusToast.text}</span>
          <button
            type="button"
            onClick={() => setStatusToast(null)}
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main 3-Column Body */}
      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {/* Left Rail: Channels + Real Members */}
        <aside className="hidden md:flex w-56 shrink-0 flex-col border-r border-zinc-200 dark:border-zinc-800/80 bg-[#F4F5F7] dark:bg-[#0D1017]">
          <div className="p-3 border-b border-zinc-200 dark:border-zinc-800/80 space-y-1">
            <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Channels
            </div>
            {visibleChannels.map((ch) => {
              const active = ch.id === activeChannel;
              const liveInChannel = channelMemberCounts[ch.id] || 0;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveChannel(ch.id)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                    active
                      ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    {ch.staffOnly ? (
                      <Shield className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Hash className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">{ch.name.replace(/^#/, '')}</span>
                  </span>
                  {liveInChannel > 0 && (
                    <span
                      className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
                        active
                          ? 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-300'
                          : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {liveInChannel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Live Active Members Roster (only people currently in chat) */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            <div className="space-y-1">
              <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                <span className="flex items-center gap-1.5">
                  <Users className="h-3 w-3 text-emerald-500" />
                  <span>In #{activeChannel}</span>
                </span>
                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {membersInCurrentChannel.length}
                </span>
              </div>

              {membersInCurrentChannel.length === 0 ? (
                <p className="px-2 py-2 text-xs text-zinc-500">
                  No one else in #{activeChannel} right now.
                </p>
              ) : (
                membersInCurrentChannel.map((member) => {
                  const sanction = sanctionByUserKey.get(member.userKey);
                  const isSelf = member.userKey === ownUserKey;
                  const clickable = !isSelf;

                  return (
                    <button
                      key={member.userKey}
                      type="button"
                      disabled={!clickable}
                      title={
                        !clickable
                          ? undefined
                          : isVerifiedModerator
                          ? `Moderate or ping ${member.username}`
                          : `Click to @ping ${member.username}`
                      }
                      onClick={() => {
                        if (!clickable) return;
                        if (isVerifiedModerator) {
                          setSelectedTarget({
                            userKey: member.userKey,
                            email: member.email,
                            username: member.username,
                            role: member.role,
                          });
                          setSanctionReason('');
                        } else {
                          quickPingUser(member);
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                        clickable
                          ? 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800/60 cursor-pointer'
                          : 'cursor-default'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            sanction?.type === 'ban'
                              ? 'bg-rose-500'
                              : sanction?.type === 'mute'
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-zinc-800 dark:text-zinc-200">
                            <span className="truncate">{member.username}</span>
                            {shouldShowSlsBadgeForEmail(member.email) && (
                              <SlsOwnerBadge size="xs" />
                            )}
                            {isSelf && (
                              <span className="text-[10px] text-zinc-400 shrink-0">
                                (you)
                              </span>
                            )}
                          </div>
                          {member.typing && !isSelf && (
                            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 truncate">
                              typing...
                            </div>
                          )}
                          {sanction && (
                            <div className="text-[10px] font-mono text-rose-500 truncate">
                              {sanction.type === 'ban'
                                ? 'Chat Banned'
                                : `Muted · ${formatCountdown(sanction.expiresAt, nowMs)}`}
                            </div>
                          )}
                        </div>
                      </div>
                      {resolveDisplayRole(member.role, member.email, member.userKey) !== 'User' &&
                        renderRoleBadge(member.role, member.email, member.userKey, 'xs')}
                    </button>
                  );
                })
              )}
            </div>

            {membersInOtherChannels.length > 0 && (
              <div className="space-y-1 pt-2 border-t border-zinc-200/80 dark:border-zinc-800/70">
                <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  <span>Other Channels</span>
                  <span className="font-mono tabular-nums">
                    {membersInOtherChannels.length}
                  </span>
                </div>
                {membersInOtherChannels.map((member) => {
                  const sanction = sanctionByUserKey.get(member.userKey);
                  const isSelf = member.userKey === ownUserKey;
                  const clickable = !isSelf;

                  return (
                    <button
                      key={member.userKey}
                      type="button"
                      disabled={!clickable}
                      title={
                        !clickable
                          ? undefined
                          : isVerifiedModerator
                          ? `Moderate or ping ${member.username}`
                          : `Click to @ping ${member.username}`
                      }
                      onClick={() => {
                        if (!clickable) return;
                        if (isVerifiedModerator) {
                          setSelectedTarget({
                            userKey: member.userKey,
                            email: member.email,
                            username: member.username,
                            role: member.role,
                          });
                          setSanctionReason('');
                        } else {
                          quickPingUser(member);
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                        clickable
                          ? 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800/60 cursor-pointer'
                          : 'cursor-default'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            sanction?.type === 'ban'
                              ? 'bg-rose-500'
                              : sanction?.type === 'mute'
                              ? 'bg-amber-500'
                              : 'bg-emerald-500/70'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                            <span className="truncate">{member.username}</span>
                            {shouldShowSlsBadgeForEmail(member.email) && (
                              <SlsOwnerBadge size="xs" />
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-500 truncate">
                            #{member.channelId}
                          </div>
                        </div>
                      </div>
                      {resolveDisplayRole(member.role, member.email, member.userKey) !== 'User' &&
                        renderRoleBadge(member.role, member.email, member.userKey, 'xs')}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Center Column: Mobile Channel Strip + Cross-Channel Ping Banner + Docked Pins + Live Feed + Composer */}
        <div className="flex-1 flex flex-col min-w-0 bg-[#FAFAFA] dark:bg-[#0A0C10]">
          {/* Cross-Channel Live Ping Banner */}
          {inChatPingBanner && (
            <div className="px-3.5 py-2 border-b border-amber-500/35 bg-amber-500/12 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <AtSign className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="truncate">
                  <span className="font-semibold">{inChatPingBanner.senderUsername}</span>{' '}
                  pinged you in{' '}
                  <span className="font-mono font-semibold">#{inChatPingBanner.channelId}</span>:{' '}
                  <span className="opacity-85">{inChatPingBanner.preview}</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveChannel(inChatPingBanner.channelId);
                    setInChatPingBanner(null);
                  }}
                  className="px-2 py-1 rounded-md text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 text-zinc-950 transition-colors"
                >
                  Jump
                </button>
                <button
                  type="button"
                  onClick={() => setInChatPingBanner(null)}
                  aria-label="Dismiss ping banner"
                  className="p-1 rounded text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Mobile Channel Switcher + Active Chat Members Toggle */}
          <div className="md:hidden flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#11141B] shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {visibleChannels.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveChannel(ch.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                    activeChannel === ch.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {ch.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowMobileMembers((v) => !v)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap flex items-center gap-1.5 border shrink-0 transition-colors ${
                showMobileMembers
                  ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'
              }`}
            >
              <Users className="h-3.5 w-3.5 text-emerald-500" />
              <span className="font-mono tabular-nums">{activeChatMembers.length}</span>
            </button>
          </div>

          {/* Mobile Active Chat Members Drawer */}
          {showMobileMembers && (
            <div className="md:hidden border-b border-zinc-200 dark:border-zinc-800/80 bg-[#F4F5F7] dark:bg-[#0D1017] px-3 py-2.5 max-h-52 overflow-y-auto space-y-1.5 shrink-0">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-zinc-500 px-1">
                <span>In Chat Now ({activeChatMembers.length})</span>
                <button
                  type="button"
                  onClick={() => setShowMobileMembers(false)}
                  className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeChatMembers.map((member) => {
                  const isSelf = member.userKey === ownUserKey;
                  const clickable = isVerifiedModerator && !isSelf;
                  return (
                    <button
                      key={member.userKey}
                      type="button"
                      disabled={!clickable}
                      onClick={() => {
                        if (!clickable) return;
                        setSelectedTarget({
                          userKey: member.userKey,
                          email: member.email,
                          username: member.username,
                          role: member.role,
                        });
                        setSanctionReason('');
                        setShowMobileMembers(false);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 ${
                        clickable ? 'cursor-pointer hover:border-emerald-500/50' : 'cursor-default'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                      <span className="font-medium text-zinc-800 dark:text-zinc-200">
                        {member.username}
                        {isSelf ? ' (you)' : ''}
                      </span>
                      {shouldShowSlsBadgeForEmail(member.email) && (
                        <SlsOwnerBadge size="xs" />
                      )}
                      {member.channelId !== activeChannel && (
                        <span className="text-[10px] font-mono text-zinc-500">
                          #{member.channelId}
                        </span>
                      )}
                      {resolveDisplayRole(member.role, member.email, member.userKey) !== 'User' &&
                        renderRoleBadge(member.role, member.email, member.userKey, 'xs')}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Docked Pinned Messages Strip */}
          {pinnedMessages.length > 0 && (
            <div className="border-b border-amber-500/25 bg-amber-500/8 dark:bg-amber-500/10 px-4 py-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setPinsExpanded((v) => !v)}
                  className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300"
                >
                  <Pin className="h-3.5 w-3.5" />
                  <span>
                    Pinned ({pinnedMessages.length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPinsExpanded((v) => !v)}
                  className="text-[11px] text-amber-700 dark:text-amber-400 hover:underline"
                >
                  {pinsExpanded ? 'Hide' : 'Show'}
                </button>
              </div>
              {pinsExpanded && (
                <div className="mt-1.5 space-y-1.5 max-h-28 overflow-y-auto">
                  {pinnedMessages.map((pm) => (
                    <div
                      key={pm.id}
                      className="flex items-start justify-between gap-2 text-xs bg-white/70 dark:bg-[#11141B]/80 rounded-lg px-2.5 py-1.5 border border-amber-500/20"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 mr-1.5">
                          {pm.username}:
                        </span>
                        <span className="text-zinc-700 dark:text-zinc-300 break-words">
                          {pm.text}
                        </span>
                      </div>
                      {isVerifiedModerator && authUid && (
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(pm)}
                          title="Unpin"
                          className="text-amber-700 dark:text-amber-400 hover:text-rose-500 shrink-0"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Live Chat Feed */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2.5">
            {messagesLoading ? (
              <div className="h-full flex items-center justify-center text-xs text-zinc-500">
                Connecting to {currentChannelObj.name}...
              </div>
            ) : filteredMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 space-y-2">
                <div className="h-10 w-10 rounded-xl bg-zinc-200/70 dark:bg-zinc-800/80 text-zinc-500 flex items-center justify-center">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                  {searchQuery
                    ? 'No matching messages'
                    : `Welcome to ${currentChannelObj.name}`}
                </p>
                <p className="text-xs text-zinc-500 max-w-sm">
                  {searchQuery
                    ? 'Try a different keyword or username.'
                    : 'No messages here yet. Start a live conversation with other whitelisted adamx members.'}
                </p>
              </div>
            ) : (
              filteredMessages.map((msg) => {
                const isSelf = msg.userKey === ownUserKey;
                const targetDisplayRole = resolveDisplayRole(
                  msg.role,
                  msg.email,
                  msg.userKey
                );
                const targetIsOwner = targetDisplayRole === 'Owner';
                const targetIsAdmin = targetDisplayRole === 'Admin';
                const canModUser =
                  isVerifiedModerator &&
                  !msg.isSystemAlert &&
                  !isSelf &&
                  !targetIsOwner &&
                  (isOwnerChatAccount || !targetIsAdmin);

                if (msg.isSystemAlert) {
                  const isAiAutoModAlert =
                    msg.userKey === 'ai_automod' || msg.username === 'AI AutoMod';
                  return (
                    <div
                      key={msg.id}
                      className={`group relative rounded-xl px-3.5 py-2.5 border flex items-start justify-between gap-3 ${
                        isAiAutoModAlert
                          ? 'bg-emerald-500/10 border-emerald-500/35 dark:bg-emerald-500/10'
                          : 'bg-amber-500/10 border-amber-500/30'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {isAiAutoModAlert ? (
                          <Bot className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <Megaphone className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[11px]">
                            <span
                              className={`font-mono font-bold uppercase tracking-wide ${
                                isAiAutoModAlert
                                  ? 'text-emerald-700 dark:text-emerald-300'
                                  : 'text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {isAiAutoModAlert ? 'AI AutoMod' : 'System Alert'}
                            </span>
                            <span className="text-zinc-500 font-mono">
                              {formatChatClock(msg.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-800 dark:text-zinc-100 mt-0.5 break-words">
                            {msg.text}
                          </p>
                        </div>
                      </div>
                      {isVerifiedModerator && authUid && (
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleTogglePin(msg)}
                            title={msg.pinned ? 'Unpin' : 'Pin'}
                            className="p-1 rounded text-zinc-500 hover:text-amber-600 hover:bg-amber-500/15"
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMessage(msg)}
                            title="Delete"
                            className="p-1 rounded text-zinc-500 hover:text-rose-500 hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }

                const displayRole = resolveDisplayRole(
                  msg.role,
                  msg.email,
                  msg.userKey
                );
                const msgChannel = msg.channelId || activeChannel;
                const isOwnerOfficial =
                  msg.isAdminHighlight && displayRole === 'Owner';
                const isGeneralOfficial =
                  !isOwnerOfficial &&
                  isGeneralModeIdentity(msg.email, msg.userKey) &&
                  (msg.isAdminHighlight ||
                    msgChannel === 'general' ||
                    msgChannel === 'staff-only');
                const pingsMe =
                  !isSelf &&
                  isMessageMentioningUser(
                    msg.text,
                    normalizedOwnEmail,
                    ownUserKey,
                    currentUserName
                  );
                const isReplyToMe =
                  !isSelf && Boolean(msg.replyTo && msg.replyTo.userKey === ownUserKey);
                const isJumpedTarget = highlightedMsgId === msg.id;
                const isBeingRepliedTo = replyingTo?.id === msg.id;
                const textSegments = splitTextWithMentions(
                  msg.text,
                  normalizedOwnEmail,
                  ownUserKey,
                  currentUserName
                );

                return (
                  <div
                    key={msg.id}
                    ref={(el) => {
                      messageElRefs.current[msg.id] = el;
                    }}
                    className={`group relative rounded-xl px-3.5 py-2.5 border transition-colors ${
                      isOwnerOfficial
                        ? 'bg-yellow-400/15 border-yellow-500/50 dark:bg-yellow-400/12 dark:border-yellow-400/45'
                        : isGeneralOfficial
                        ? 'bg-red-500/15 border-red-500/50 dark:bg-red-500/16 dark:border-red-500/50'
                        : msg.isAdminHighlight
                        ? 'bg-emerald-500/10 border-emerald-500/35 dark:bg-emerald-500/12'
                        : pingsMe || isReplyToMe
                        ? 'bg-amber-500/10 border-amber-500/45 dark:bg-amber-500/12 dark:border-amber-400/45'
                        : msg.warned
                        ? 'bg-amber-500/8 border-amber-500/30'
                        : 'bg-white dark:bg-[#11141B] border-zinc-200/80 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700'
                    } ${
                      isJumpedTarget
                        ? 'ring-2 ring-emerald-500/75 dark:ring-emerald-400/75'
                        : isBeingRepliedTo
                        ? 'ring-1 ring-emerald-500/55 dark:ring-emerald-400/55'
                        : pingsMe || isReplyToMe
                        ? 'ring-1 ring-amber-400/45'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {msg.replyTo && (
                          <button
                            type="button"
                            onClick={() => jumpToMessage(msg.replyTo!.messageId)}
                            title={`Jump to ${msg.replyTo.username}'s message`}
                            className="mb-1.5 max-w-full inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-100/90 dark:bg-white/[0.04] hover:bg-zinc-200/80 dark:hover:bg-white/[0.08] border border-zinc-200/80 dark:border-zinc-800/90 text-left transition-colors group/reply"
                          >
                            <CornerUpLeft className="h-3 w-3 text-zinc-400 dark:text-zinc-500 group-hover/reply:text-emerald-600 dark:group-hover/reply:text-emerald-400 shrink-0" />
                            <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 shrink-0">
                              {msg.replyTo.username}
                            </span>
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[220px] sm:max-w-[380px]">
                              {msg.replyTo.text}
                            </span>
                          </button>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isOwnerOfficial ? (
                            <>
                              <RainbowOwnerBadge size="sm" label="Owner" />
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wide bg-yellow-400 text-zinc-950">
                                Official
                              </span>
                            </>
                          ) : isGeneralOfficial ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wide bg-red-600 text-white">
                              [GENERAL]
                            </span>
                          ) : msg.isAdminHighlight ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wide bg-emerald-600 text-white">
                              [ADMIN]
                            </span>
                          ) : null}
                          <button
                            type="button"
                            disabled={isSelf}
                            title={
                              isSelf
                                ? undefined
                                : canModUser
                                ? `Moderate ${msg.username}`
                                : `Click to @ping ${msg.username}`
                            }
                            onClick={() => {
                              if (isSelf) return;
                              if (canModUser) {
                                setSelectedTarget({
                                  userKey: msg.userKey,
                                  email: msg.email,
                                  username: msg.username,
                                  role: displayRole,
                                });
                                setSanctionReason('');
                              } else {
                                quickPingUser({
                                  userKey: msg.userKey,
                                  email: msg.email,
                                  username: msg.username,
                                });
                              }
                            }}
                            className={`text-xs font-semibold truncate ${
                              isOwnerOfficial
                                ? 'text-yellow-700 dark:text-yellow-300'
                                : isGeneralOfficial
                                ? 'text-red-700 dark:text-red-300'
                                : msg.isAdminHighlight
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-zinc-900 dark:text-zinc-100'
                            } ${
                              !isSelf
                                ? 'hover:underline cursor-pointer'
                                : 'cursor-default'
                            }`}
                          >
                            {msg.username}
                          </button>
                          {shouldShowSlsBadgeForEmail(msg.email) && (
                            <SlsOwnerBadge size="sm" />
                          )}
                          {!msg.isAdminHighlight &&
                            !isGeneralOfficial &&
                            renderRoleBadge(msg.role, msg.email, msg.userKey, 'sm')}
                          <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                            {formatChatClock(msg.createdAt)}
                          </span>
                          {pingsMe ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wide bg-amber-500/20 text-amber-700 dark:text-amber-300">
                              <Bell className="h-2.5 w-2.5" /> Pinged you
                            </span>
                          ) : isReplyToMe ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wide bg-amber-500/20 text-amber-700 dark:text-amber-300">
                              <Reply className="h-2.5 w-2.5" /> Replied to you
                            </span>
                          ) : null}
                          {msg.pinned && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                              <Pin className="h-2.5 w-2.5" /> Pinned
                            </span>
                          )}
                          {msg.censored && (
                            <span className="text-[10px] font-mono text-zinc-400">
                              (filtered)
                            </span>
                          )}
                          {msg.warned && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                              <AlertTriangle className="h-2.5 w-2.5" /> Warned
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-zinc-800 dark:text-zinc-200 mt-1 leading-relaxed break-words whitespace-pre-wrap">
                          {textSegments.map((seg, idx) =>
                            seg.type === 'mention' ? (
                              <span
                                key={idx}
                                className={`inline-block px-1 py-0.2 rounded font-semibold ${
                                  seg.isSelfMention
                                    ? 'bg-amber-400/30 text-amber-900 dark:text-amber-200 ring-1 ring-amber-400/50'
                                    : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                }`}
                              >
                                {seg.value}
                              </span>
                            ) : (
                              <span key={idx}>{seg.value}</span>
                            )
                          )}
                        </p>
                      </div>

                      {/* Hover/Click Actions: Reply & Quick @Ping for Everyone + Moderation Actions for Staff */}
                      <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={() => startReplyTo(msg)}
                          title={`Reply to ${msg.username}`}
                          aria-label={`Reply to ${msg.username}`}
                          className={`p-1.5 rounded-md transition-colors ${
                            isBeingRepliedTo
                              ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/15'
                              : 'text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-500/10'
                          }`}
                        >
                          <Reply className="h-3.5 w-3.5" />
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() =>
                              quickPingUser({
                                userKey: msg.userKey,
                                email: msg.email,
                                username: msg.username,
                              })
                            }
                            title={`Ping @${msg.username}`}
                            className="p-1.5 rounded-md text-zinc-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-500/10 transition-colors"
                          >
                            <AtSign className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isVerifiedModerator && authUid && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleTogglePin(msg)}
                              title={msg.pinned ? 'Unpin message' : 'Pin message'}
                              className={`p-1.5 rounded-md transition-colors ${
                                msg.pinned
                                  ? 'text-amber-600 bg-amber-500/15'
                                  : 'text-zinc-400 hover:text-amber-600 hover:bg-amber-500/10'
                              }`}
                            >
                              <Pin className="h-3.5 w-3.5" />
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleWarnTarget(
                                    {
                                      userKey: msg.userKey,
                                      email: msg.email,
                                      username: msg.username,
                                      role: msg.role,
                                    },
                                    msg.id
                                  )
                                }
                                title={`Warn ${msg.username}`}
                                className="p-1.5 rounded-md text-zinc-400 hover:text-amber-600 hover:bg-amber-500/10 transition-colors"
                              >
                                <AlertTriangle className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteMessage(msg)}
                              title="Delete message"
                              className="p-1.5 rounded-md text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={feedEndRef} />
          </div>

          {/* Selected User Quick Moderation Bar (Verified Moderators) */}
          {isVerifiedModerator && selectedTarget && (
            <div className="mx-4 mb-2 rounded-xl bg-white dark:bg-[#141821] border border-emerald-500/40 p-3 space-y-2.5 shadow-lg shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldAlert className="h-4 w-4 text-emerald-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      Moderate {selectedTarget.username}
                    </div>
                    <div className="text-[11px] font-mono text-zinc-500 truncate">
                      {selectedTarget.email}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      quickPingUser(selectedTarget);
                      setSelectedTarget(null);
                    }}
                    className="px-2 py-1 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 hover:bg-amber-500/25 inline-flex items-center gap-1 transition-colors"
                  >
                    <AtSign className="h-3 w-3" /> Ping
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTarget(null)}
                    className="p-1 rounded text-zinc-400 hover:text-zinc-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={sanctionReason}
                onChange={(e) => setSanctionReason(e.target.value)}
                placeholder="Optional reason (shown in system alert & mod log)..."
                className="w-full h-8 px-3 rounded-lg text-xs bg-zinc-100 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-zinc-500 mr-1">
                  Mute / Timeout:
                </span>
                {MUTE_DURATIONS.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    disabled={sanctionBusy}
                    onClick={() => void handleSanctionAction('mute', d.key)}
                    className="px-2.5 py-1 rounded-md text-xs font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition-colors"
                  >
                    {d.label}
                  </button>
                ))}

                <button
                  type="button"
                  disabled={sanctionBusy}
                  onClick={() => void handleSanctionAction('ban')}
                  className="px-2.5 py-1 rounded-md text-xs font-medium bg-rose-600 text-white hover:bg-rose-500 transition-colors inline-flex items-center gap-1"
                >
                  <Ban className="h-3 w-3" /> Ban from Chat
                </button>

                <button
                  type="button"
                  disabled={sanctionBusy}
                  onClick={() => void handleWarnTarget(selectedTarget)}
                  className="px-2.5 py-1 rounded-md text-xs font-medium bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors"
                >
                  Warn
                </button>

                {selectedTargetSanction && (
                  <button
                    type="button"
                    disabled={sanctionBusy}
                    onClick={() => {
                      void handleLiftSanction(selectedTargetSanction);
                      setSelectedTarget(null);
                    }}
                    className="px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-500 transition-colors inline-flex items-center gap-1"
                  >
                    <UserCheck className="h-3 w-3" /> Unmute / Unban
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Composer Footer */}
          <div className="p-3 border-t border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#11141B] shrink-0 space-y-2">
            {/* Staff verification reminder when entering with an email-only session */}
            {!isVerifiedModerator && hasAdminOrModRole && onVerifyModerator && (
              <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <div>
                      <span className="font-semibold">
                        {isSelfRainbowOwner
                          ? 'Owner'
                          : currentUserRole === 'Admin'
                          ? 'Admin'
                          : 'Moderator'}{' '}
                        account active
                      </span>{' '}
                      ({normalizedOwnEmail}) — verify with Google once in this browser session to post with your{' '}
                      <span className="font-mono font-semibold">
                        [{isSelfRainbowOwner ? 'OWNER' : isSelfGeneralMode ? 'GENERAL' : currentUserRole === 'Admin' ? 'ADMIN' : 'MOD'}]
                      </span>{' '}
                      badge and unlock live moderation tools.
                    </div>
                    {authError && (
                      <div className="text-rose-600 dark:text-rose-400 font-medium">
                        {authError}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onOpenVerifyOptions && (
                    <button
                      type="button"
                      onClick={onOpenVerifyOptions}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-[#0D1017] border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 transition-colors"
                    >
                      Ask Owner / Enter Code
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={onVerifyModerator}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors"
                  >
                    {signingIn ? 'Verifying...' : 'Verify with Google'}
                  </button>
                </div>
              </div>
            )}

            {/* Status banners (Muted / Banned for all non-owners, Locked for non-staff) */}
            {!isOwnerChatAccount && ownActiveSanction && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/12 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                {ownActiveSanction.type === 'ban' ? (
                  <Ban className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>
                  {ownActiveSanction.type === 'ban'
                    ? `You are banned from public chat. Reason: ${ownActiveSanction.reason}`
                    : `You are muted (${formatCountdown(ownActiveSanction.expiresAt, nowMs)}). Reason: ${ownActiveSanction.reason}`}
                </span>
              </div>
            )}

            {!isVerifiedModerator && !ownActiveSanction && chatConfig.locked && (
              <div className="px-3 py-2 rounded-lg bg-amber-500/12 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Chat is currently locked. Only admins and moderators can send
                    messages right now.
                  </span>
                </span>
                {hasAdminOrModRole && onVerifyModerator && (
                  <button
                    type="button"
                    onClick={onVerifyModerator}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                  >
                    Verify Staff to Unlock
                  </button>
                )}
              </div>
            )}

            {/* Admin / System Send Mode Switcher */}
            {isVerifiedModerator && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#0D1017] p-0.5 border border-zinc-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setSendMode('normal')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      sendMode === 'normal'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    Standard
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendMode('admin')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      sendMode === 'admin'
                        ? isSelfRainbowOwner
                          ? 'bg-yellow-400 text-zinc-950 shadow-xs'
                          : isSelfGeneralMode
                          ? 'bg-red-600 text-white shadow-xs'
                          : 'bg-emerald-600 text-white'
                        : isSelfRainbowOwner
                        ? 'text-zinc-500 hover:text-yellow-500'
                        : isSelfGeneralMode
                        ? 'text-zinc-500 hover:text-red-500'
                        : 'text-zinc-500 hover:text-emerald-600'
                    }`}
                  >
                    {isSelfRainbowOwner
                      ? '[OWNER] Official'
                      : isSelfGeneralMode
                      ? '[GENERAL] Mode'
                      : '[ADMIN] Official'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendMode('system')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      sendMode === 'system'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-500 hover:text-amber-500'
                    }`}
                  >
                    System Alert
                  </button>
                </div>

                <span className="text-[11px] text-zinc-500">
                  Click any username in chat to Mute, Ban, or Warn
                </span>
              </div>
            )}

            {typingUsersInChannel.length > 0 && (
              <div className="px-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                {typingUsersInChannel.length === 1
                  ? `${typingUsersInChannel[0].username} is typing...`
                  : typingUsersInChannel.length === 2
                  ? `${typingUsersInChannel[0].username} and ${typingUsersInChannel[1].username} are typing...`
                  : `${typingUsersInChannel[0].username} and ${typingUsersInChannel.length - 1} others are typing...`}
              </div>
            )}

            <div className="relative">
              {/* @Mention Autocomplete Popover */}
              {mentionQuery !== null && filteredMentionCandidates.length > 0 && (
                <div className="absolute bottom-full left-0 right-0 mb-2 z-30 rounded-xl border border-zinc-200 dark:border-zinc-700/90 bg-white dark:bg-[#131722] shadow-2xl overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between text-[11px] text-zinc-500">
                    <span className="font-semibold flex items-center gap-1.5">
                      <AtSign className="h-3 w-3 text-amber-500" />
                      Ping someone in {currentChannelObj.name}
                    </span>
                    <span className="font-mono text-[10px]">↑↓ · Enter to select</span>
                  </div>
                  <div className="max-h-52 overflow-y-auto p-1">
                    {filteredMentionCandidates.map((cand, idx) => {
                      const active = idx === mentionActiveIdx;
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            insertMentionCandidate(cand);
                          }}
                          onMouseEnter={() => setMentionActiveIdx(idx)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors ${
                            active
                              ? 'bg-amber-500/15 text-zinc-900 dark:text-white'
                              : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {cand.isEveryone ? (
                              <span className="flex h-5 w-5 items-center justify-center rounded-md bg-amber-500/20 text-amber-600 dark:text-amber-300 shrink-0">
                                <Bell className="h-3 w-3" />
                              </span>
                            ) : (
                              <span
                                className={`h-2 w-2 rounded-full shrink-0 ${
                                  cand.online ? 'bg-emerald-500' : 'bg-zinc-400/60'
                                }`}
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold truncate">
                                  {cand.isEveryone ? '@everyone' : cand.username}
                                </span>
                                {!cand.isEveryone &&
                                  resolveDisplayRole(cand.role, cand.email, cand.userKey) !== 'User' &&
                                  renderRoleBadge(cand.role, cand.email, cand.userKey, 'xs')}
                              </div>
                              <div className="text-[10px] font-mono text-zinc-500 truncate">
                                {cand.isEveryone
                                  ? 'Notify everyone in this channel'
                                  : `@${cand.handle}${cand.online ? ' · online' : ''}`}
                              </div>
                            </div>
                          </div>
                          <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400 shrink-0">
                            Ping
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Active Reply Preview Bar */}
              {replyingTo && !(isVerifiedModerator && sendMode === 'system') && (
                <div className="mb-2 px-3 py-2 rounded-xl bg-zinc-100/90 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Reply className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div className="min-w-0 flex items-baseline gap-1.5 text-xs">
                      <span className="text-zinc-500 dark:text-zinc-400 shrink-0">
                        Replying to
                      </span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100 shrink-0">
                        {replyingTo.username}
                      </span>
                      <span className="text-zinc-500 dark:text-zinc-400 truncate">
                        {replyingTo.text}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    title="Cancel reply (Esc)"
                    aria-label="Cancel reply"
                    className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <form onSubmit={handleSend} className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canSendNow || sending}
                  onClick={() => {
                    if (mentionQuery !== null) {
                      setMentionQuery(null);
                      setMentionAnchorStart(-1);
                      return;
                    }
                    const current = draft;
                    const sep = current.length > 0 && !/\s$/.test(current) ? ' ' : '';
                    const nextVal = `${current}${sep}@`;
                    setDraft(nextVal);
                    setMentionQuery('');
                    setMentionAnchorStart(nextVal.length - 1);
                    setMentionActiveIdx(0);
                    window.setTimeout(() => {
                      const el = draftInputRef.current;
                      if (el) {
                        el.focus();
                        el.setSelectionRange(nextVal.length, nextVal.length);
                      }
                    }, 0);
                  }}
                  title="Ping a user (@mention)"
                  aria-label="Ping a user"
                  className={`h-10 w-10 rounded-xl inline-flex items-center justify-center border transition-colors shrink-0 disabled:opacity-45 ${
                    mentionQuery !== null
                      ? 'bg-amber-500/15 border-amber-500/45 text-amber-600 dark:text-amber-300'
                      : 'bg-zinc-100 dark:bg-[#0D1017] border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-amber-600 dark:hover:text-amber-300 hover:border-amber-500/40'
                  }`}
                >
                  <AtSign className="h-4 w-4" />
                </button>
                <input
                  ref={draftInputRef}
                  type="text"
                  value={draft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraft(val);
                    syncMentionStateFromInput(val, e.target.selectionStart);
                    if (canSendNow) {
                      notifyTyping(val.trim().length > 0);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (mentionQuery !== null && filteredMentionCandidates.length > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setMentionActiveIdx((prev) =>
                          (prev + 1) % filteredMentionCandidates.length
                        );
                        return;
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setMentionActiveIdx((prev) =>
                          (prev - 1 + filteredMentionCandidates.length) %
                          filteredMentionCandidates.length
                        );
                        return;
                      }
                      if (e.key === 'Tab' || e.key === 'Enter') {
                        e.preventDefault();
                        const chosen =
                          filteredMentionCandidates[mentionActiveIdx] ||
                          filteredMentionCandidates[0];
                        if (chosen) insertMentionCandidate(chosen);
                        return;
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setMentionQuery(null);
                        setMentionAnchorStart(-1);
                        return;
                      }
                    } else if (e.key === 'Escape' && replyingTo) {
                      e.preventDefault();
                      setReplyingTo(null);
                    }
                  }}
                  onClick={(e) => {
                    const target = e.currentTarget;
                    syncMentionStateFromInput(target.value, target.selectionStart);
                  }}
                  onBlur={() => {
                    notifyTyping(false);
                    window.setTimeout(() => {
                      setMentionQuery(null);
                      setMentionAnchorStart(-1);
                    }, 150);
                  }}
                  disabled={!canSendNow || sending}
                  maxLength={1000}
                  placeholder={
                    !canSendNow
                      ? slowModeRemaining > 0
                        ? `Slow mode: wait ${slowModeRemaining}s...`
                        : 'Messaging disabled'
                      : replyingTo && !(isVerifiedModerator && sendMode === 'system')
                      ? `Reply to ${replyingTo.username}...`
                      : isVerifiedModerator && sendMode === 'admin'
                      ? isSelfGeneralMode
                        ? `Send [GENERAL] message to ${currentChannelObj.name}... (type @ to ping)`
                        : `Send official ${isSelfRainbowOwner ? '[OWNER]' : '[ADMIN]'} message to ${currentChannelObj.name}... (type @ to ping)`
                      : isVerifiedModerator && sendMode === 'system'
                      ? `Broadcast highlighted System Alert to ${currentChannelObj.name}...`
                      : `Message ${currentChannelObj.name}... (type @ to ping someone)`
                  }
                  className={`flex-1 h-10 px-3.5 rounded-xl text-sm bg-zinc-100 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 disabled:opacity-50 ${
                    isVerifiedModerator && sendMode === 'admin' && isSelfRainbowOwner
                      ? 'focus:ring-yellow-400/60'
                      : isVerifiedModerator && sendMode === 'admin' && isSelfGeneralMode
                      ? 'focus:ring-red-500/55'
                      : 'focus:ring-emerald-500/50'
                  }`}
                />
                <button
                  type="submit"
                  disabled={!canSendNow || sending || !draft.trim()}
                  className={`h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                    isVerifiedModerator && sendMode === 'system'
                      ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                      : isVerifiedModerator && sendMode === 'admin' && isSelfRainbowOwner
                      ? 'bg-yellow-400 hover:bg-yellow-300 text-zinc-950'
                      : isVerifiedModerator && sendMode === 'admin' && isSelfGeneralMode
                      ? 'bg-red-600 hover:bg-red-500 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{sending ? 'Sending' : 'Send'}</span>
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* Right Side Panel (Verified Moderators): Active Mutes/Bans, Auto-Mod Word Filter, Mod Logs */}
        {isVerifiedModerator && showModSidePanel && (
          <aside className="absolute inset-y-0 right-0 z-20 lg:static flex w-72 sm:w-80 shrink-0 flex-col border-l border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#11141B] shadow-2xl lg:shadow-none">
            {/* Tab Strip */}
            <div className="grid grid-cols-3 border-b border-zinc-200 dark:border-zinc-800/80 p-1.5 gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setRightTab('sanctions')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  rightTab === 'sanctions'
                    ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Mutes ({activeSanctions.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('automod')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
                  rightTab === 'automod'
                    ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    chatConfig.aiAutoModEnabled ? 'bg-emerald-500' : 'bg-zinc-400'
                  }`}
                />
                <span>AI AutoMod</span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('logs')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  rightTab === 'logs'
                    ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Mod Logs
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {/* TAB 1: Active Mutes & Bans */}
              {rightTab === 'sanctions' && (
                <>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <VolumeX className="h-3.5 w-3.5" /> Active Chat Restrictions
                  </div>
                  {activeSanctions.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 p-5 text-center text-xs text-zinc-500">
                      No active chat mutes or bans. Click any user in the feed
                      or member list to moderate them.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {activeSanctions.map((s) => (
                        <div
                          key={s.userKey}
                          className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D1017] p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                {s.username}
                              </div>
                              <div className="text-[11px] font-mono text-zinc-500 truncate">
                                {s.email}
                              </div>
                            </div>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase ${
                                s.type === 'ban'
                                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {s.type === 'ban'
                                ? 'Banned'
                                : formatCountdown(s.expiresAt, nowMs)}
                            </span>
                          </div>
                          {s.reason && (
                            <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                              {s.reason}
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleLiftSanction(s)}
                            className="w-full h-7 rounded-lg text-xs font-medium bg-emerald-600/12 hover:bg-emerald-600/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-colors flex items-center justify-center gap-1"
                          >
                            <Check className="h-3 w-3" />
                            <span>
                              {s.type === 'ban' ? 'Unban User' : 'Unmute User'}
                            </span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {/* TAB 2: Autonomous AI AutoMod + Manual Word Filter */}
              {rightTab === 'automod' && (
                <div className="space-y-4">
                  {/* Autonomous AI AutoMod Control Card */}
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.05] dark:bg-emerald-500/[0.06] p-3 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100">
                          <Bot className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>Autonomous AI AutoMod</span>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                          Automatically moderates public chat for profanity, harassment, hate speech, spam & scams.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={configBusy}
                        onClick={() => void handleToggleAiAutoMod()}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors shrink-0 ${
                          chatConfig.aiAutoModEnabled
                            ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-500'
                            : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {chatConfig.aiAutoModEnabled ? 'ON' : 'OFF'}
                      </button>
                    </div>

                    {/* Sensitivity Selector */}
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        Moderation Strictness
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(['relaxed', 'balanced', 'strict'] as AiAutoModSensitivity[]).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            disabled={configBusy}
                            onClick={() => void handleChangeAiSensitivity(lvl)}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-medium capitalize border transition-colors ${
                              chatConfig.aiAutoModSensitivity === lvl
                                ? 'bg-emerald-600/18 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 font-semibold'
                                : 'bg-white/70 dark:bg-[#0D1017] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Auto-Mute Repeat / Severe Offenders Toggle */}
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-emerald-500/15">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                          Auto-Mute Offenders
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          Automatically timeout severe abuse or 3+ strikes
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={configBusy}
                        onClick={() => void handleToggleAiAutoMute()}
                        className={`px-2 py-1 rounded-md text-[10px] font-mono font-semibold border transition-colors shrink-0 ${
                          chatConfig.aiAutoModAutoMute
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                            : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-500 border-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {chatConfig.aiAutoModAutoMute ? 'AUTO' : 'OFF'}
                      </button>
                    </div>

                    {/* Live Activity Stats */}
                    {aiAutoModStats && (
                      <div className="grid grid-cols-4 gap-1.5 pt-1 border-t border-emerald-500/15">
                        <div className="rounded-lg bg-white/70 dark:bg-[#0D1017] border border-zinc-200/80 dark:border-zinc-800 p-1.5 text-center">
                          <div className="text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                            {aiAutoModStats.checked}
                          </div>
                          <div className="text-[9px] uppercase text-zinc-500">Scanned</div>
                        </div>
                        <div className="rounded-lg bg-white/70 dark:bg-[#0D1017] border border-zinc-200/80 dark:border-zinc-800 p-1.5 text-center">
                          <div className="text-xs font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                            {aiAutoModStats.censored + aiAutoModStats.warned}
                          </div>
                          <div className="text-[9px] uppercase text-zinc-500">Warn/Edit</div>
                        </div>
                        <div className="rounded-lg bg-white/70 dark:bg-[#0D1017] border border-zinc-200/80 dark:border-zinc-800 p-1.5 text-center">
                          <div className="text-xs font-mono font-bold text-orange-600 dark:text-orange-400 tabular-nums">
                            {aiAutoModStats.blocked}
                          </div>
                          <div className="text-[9px] uppercase text-zinc-500">Blocked</div>
                        </div>
                        <div className="rounded-lg bg-white/70 dark:bg-[#0D1017] border border-zinc-200/80 dark:border-zinc-800 p-1.5 text-center">
                          <div className="text-xs font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                            {aiAutoModStats.muted}
                          </div>
                          <div className="text-[9px] uppercase text-zinc-500">Muted</div>
                        </div>
                      </div>
                    )}

                    {/* Custom AI Guidelines */}
                    <form onSubmit={handleSaveAiCustomRules} className="space-y-1.5 pt-1 border-t border-emerald-500/15">
                      <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        Custom AI Rules (Optional)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={400}
                        value={aiRulesDraft}
                        onChange={(e) => setAiRulesDraft(e.target.value)}
                        placeholder="e.g. No begging for admin, no spoilers, no Discord invite spam..."
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 resize-none"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono text-zinc-400">
                          {aiRulesDraft.length}/400
                        </span>
                        <button
                          type="submit"
                          disabled={
                            configBusy ||
                            aiRulesDraft.trim() === (chatConfig.aiAutoModCustomRules || '').trim()
                          }
                          className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-medium transition-colors"
                        >
                          Save Rules
                        </button>
                      </div>
                    </form>

                    {/* Live AI AutoMod Test Sandbox */}
                    <form onSubmit={handleRunAiAutoModTest} className="space-y-1.5 pt-1 border-t border-emerald-500/15">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1">
                        <Sparkles className="h-3 w-3 text-emerald-500" /> Test AI AutoMod
                      </div>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={aiTestInput}
                          onChange={(e) => setAiTestInput(e.target.value)}
                          placeholder="Type a test message..."
                          maxLength={300}
                          className="flex-1 h-8 px-2.5 rounded-lg text-xs bg-white dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                        />
                        <button
                          type="submit"
                          disabled={aiTestBusy || !aiTestInput.trim()}
                          className="h-8 px-2.5 rounded-lg bg-zinc-900 dark:bg-emerald-600 hover:opacity-90 disabled:opacity-45 text-white text-xs font-medium shrink-0"
                        >
                          {aiTestBusy ? '...' : 'Test'}
                        </button>
                      </div>
                      {aiTestResult && (
                        <div className="rounded-lg bg-white dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 p-2 space-y-1 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                                aiTestResult.verdict === 'allow'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : aiTestResult.verdict === 'censor' || aiTestResult.verdict === 'warn'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {aiTestResult.verdict}
                              {aiTestResult.verdict === 'mute' && aiTestResult.muteDurationKey !== 'none'
                                ? ` (${aiTestResult.muteDurationKey})`
                                : ''}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-400">
                              {aiTestResult.category.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <p className="text-zinc-600 dark:text-zinc-300 leading-snug">
                            {aiTestResult.reason}
                          </p>
                          {aiTestResult.censoredText && aiTestResult.verdict === 'censor' && (
                            <p className="text-[10px] font-mono text-zinc-500 truncate">
                              Output: {aiTestResult.censoredText}
                            </p>
                          )}
                        </div>
                      )}
                    </form>
                  </div>

                  {/* Manual Word Filter (works alongside AI AutoMod) */}
                  <div className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Filter className="h-3.5 w-3.5" /> Exact Word Filter
                      </span>
                      <span className="font-mono text-[10px]">{chatConfig.bannedWords.length}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={configBusy}
                        onClick={() => void handleChangeAutoModAction('censor')}
                        className={`py-2 px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                          chatConfig.autoModAction === 'censor'
                            ? 'bg-emerald-600/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-zinc-50 dark:bg-[#0D1017] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        Censor (***)
                      </button>
                      <button
                        type="button"
                        disabled={configBusy}
                        onClick={() => void handleChangeAutoModAction('block')}
                        className={`py-2 px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                          chatConfig.autoModAction === 'block'
                            ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                            : 'bg-zinc-50 dark:bg-[#0D1017] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        Block Message
                      </button>
                    </div>

                    <form onSubmit={handleAddBannedWord} className="flex gap-1.5">
                      <input
                        type="text"
                        value={newBannedWord}
                        onChange={(e) => setNewBannedWord(e.target.value)}
                        placeholder="Add banned word/phrase..."
                        className="flex-1 h-8 px-2.5 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                      />
                      <button
                        type="submit"
                        disabled={configBusy || !newBannedWord.trim()}
                        className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </form>

                    {chatConfig.bannedWords.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 p-3 text-center text-xs text-zinc-500">
                        No manual words added. AI AutoMod already handles moderation automatically.
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {chatConfig.bannedWords.map((word) => (
                          <span
                            key={word}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono bg-zinc-100 dark:bg-[#0D1017] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200"
                          >
                            <span>{word}</span>
                            <button
                              type="button"
                              disabled={configBusy}
                              onClick={() => void handleRemoveBannedWord(word)}
                              aria-label={`Remove ${word}`}
                              className="text-zinc-400 hover:text-rose-500"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: Live Chat Mod Logs */}
              {rightTab === 'logs' && (
                <>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5" /> Recent Mod Actions
                  </div>
                  {modLogs.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 p-5 text-center text-xs text-zinc-500">
                      No chat moderation actions recorded yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {modLogs.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D1017] p-2.5 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[11px] font-semibold ${
                                log.severity === 'danger'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : log.severity === 'warning'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {log.action}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-400">
                              {formatChatClock(log.createdAt)}
                            </span>
                          </div>
                          <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate">
                            {log.target}
                          </div>
                          {log.detail && (
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words">
                              {log.detail}
                            </p>
                          )}
                          <div className="text-[10px] text-zinc-400">
                            by {log.actor}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Clear Chat Confirmation Modal */}
      {confirmClearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="max-w-sm w-full rounded-2xl bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-rose-500">
              <Trash2 className="h-5 w-5" />
              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                Clear {currentChannelObj.name}?
              </h3>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              This will permanently delete all messages in{' '}
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {currentChannelObj.name}
              </span>{' '}
              for every user. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={clearing}
                onClick={() => setConfirmClearOpen(false)}
                className="h-9 px-3.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={() => void handleClearChannel()}
                className="h-9 px-3.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50"
              >
                {clearing ? 'Clearing...' : 'Yes, Wipe Channel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
