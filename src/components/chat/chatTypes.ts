export type ChatChannelId = 'general' | 'support' | 'staff-only';
export type ChatRole = 'Owner' | 'Admin' | 'Mod' | 'User';
export type SlowModeSeconds = 0 | 5 | 15 | 30;
export type AutoModAction = 'censor' | 'block';
export type AiAutoModSensitivity = 'relaxed' | 'balanced' | 'strict';
export type MuteDurationKey = '1m' | '10m' | '1h' | 'permanent';

export interface ChatChannel {
  id: ChatChannelId;
  name: string;
  description: string;
  staffOnly?: boolean;
}

export interface ChatConfig {
  locked: boolean;
  slowModeSeconds: SlowModeSeconds;
  bannedWords: string[];
  autoModAction: AutoModAction;
  aiAutoModEnabled: boolean;
  aiAutoModSensitivity: AiAutoModSensitivity;
  aiAutoModAutoMute: boolean;
  aiAutoModCustomRules: string;
  updatedBy: string;
  updatedAt: number;
}

export interface AiAutoModStats {
  available: boolean;
  checked: number;
  allowed: number;
  censored: number;
  warned: number;
  blocked: number;
  muted: number;
  lastActionAt: number;
  lastSummary: string;
}

export interface AiAutoModTestResult {
  verdict: 'allow' | 'censor' | 'warn' | 'block' | 'mute';
  category: string;
  confidence: number;
  reason: string;
  censoredText: string;
  muteDurationKey: 'none' | '1m' | '10m' | '1h';
  latencyMs: number;
  model: string;
}

export interface ChatMessageReply {
  messageId: string;
  userKey: string;
  username: string;
  role: ChatRole;
  text: string;
}

export interface ChatMessage {
  id: string;
  channelId: ChatChannelId;
  userKey: string;
  email: string;
  username: string;
  role: ChatRole;
  text: string;
  pinned: boolean;
  isAdminHighlight: boolean;
  isSystemAlert: boolean;
  censored: boolean;
  warned: boolean;
  replyTo?: ChatMessageReply;
  createdAt: number;
  updatedAt: number;
}

export interface ChatSanction {
  userKey: string;
  email: string;
  username: string;
  type: 'mute' | 'ban';
  durationLabel: string;
  expiresAt: number; // 0 = permanent
  reason: string;
  issuedBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatModLog {
  id: string;
  action: string;
  target: string;
  detail: string;
  actor: string;
  actorUid: string;
  severity: 'info' | 'warning' | 'danger';
  createdAt: number;
}

export interface ChatTargetUser {
  userKey: string;
  email: string;
  username: string;
  role: ChatRole;
}

export interface LiveChatPresenceUser {
  userKey: string;
  email: string;
  username: string;
  role: ChatRole;
  channelId: ChatChannelId;
  typing: boolean;
  connectedAt: number;
}

export const CHAT_CHANNELS: ChatChannel[] = [
  {
    id: 'general',
    name: '#general',
    description: 'Live public chat for all whitelisted adamx members.',
  },
  {
    id: 'staff-only',
    name: '#staff-only',
    description: 'Private coordination room for verified admins and moderators.',
    staffOnly: true,
  },
];

export const DEFAULT_CHAT_CONFIG: ChatConfig = {
  locked: false,
  slowModeSeconds: 0,
  bannedWords: [],
  autoModAction: 'censor',
  aiAutoModEnabled: true,
  aiAutoModSensitivity: 'balanced',
  aiAutoModAutoMute: true,
  aiAutoModCustomRules: '',
  updatedBy: '',
  updatedAt: 0,
};

export const MUTE_DURATIONS: Array<{
  key: MuteDurationKey;
  label: string;
  ms: number;
}> = [
  { key: '1m', label: '1m', ms: 60 * 1000 },
  { key: '10m', label: '10m', ms: 10 * 60 * 1000 },
  { key: '1h', label: '1h', ms: 60 * 60 * 1000 },
  { key: 'permanent', label: 'Permanent', ms: 0 },
];
