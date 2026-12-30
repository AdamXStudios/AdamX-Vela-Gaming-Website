export type WorkspaceView =
  | 'browser'
  | 'proxys'
  | 'proxy-iframes'
  | 'lightspeed'
  | 'games'
  | 'apps'
  | 'soundboard'
  | 'study-tools'
  | 'troll'
  | 'chat'
  | 'support'
  | 'polls'
  | 'updates'
  | 'history'
  | 'settings'
  | 'admin';

export type SearchEngineId =
  | 'vela'
  | 'bing'
  | 'wikipedia'
  | 'google'
  | 'duckduckgo'
  | 'brave';

export interface SearchEngineOption {
  id: SearchEngineId;
  name: string;
  description: string;
  buildUrl: (query: string) => string;
}

export interface BrowserTab {
  id: string;
  title: string;
  url: string; // Display URL ('' means New Tab Home)
  frameUrl: string; // Controlled iframe src URL (only updated on explicit parent navigation)
  history: string[];
  historyIndex: number;
  isLoading: boolean;
  reloadNonce: number;
}

export interface GameItem {
  id: string;
  name: string;
  author: string;
  authorLink: string | null;
  filePath: string | null;
  externalUrl: string | null;
  coverUrl: string | null;
  category: string;
  featured: boolean;
}

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  category: string;
  description?: string;
}

export interface HistoryItem {
  id: string;
  title: string;
  url: string;
  visitedAt: number;
}

export interface CloakPreset {
  id: string;
  label: string;
  title: string;
  faviconSvg: string;
}

export type ProxyEngineMode = 'service-worker' | 'server';

export type PanicDisguisePreset = 'math' | 'docs' | 'study' | 'chemistry';

export type AccentColorId = 'emerald' | 'blue' | 'cyan' | 'amber' | 'violet' | 'rose';

export type CursorStyleId = 'adaptive' | 'precision' | 'spotlight' | 'system';

export interface VelaSettings {
  theme: 'dark' | 'light';
  searchEngine: SearchEngineId;
  proxyEngineMode: ProxyEngineMode;
  cloakPresetId: string;
  customCloakTitle: string;
  panicKey: string;
  panicEnabled: boolean;
  panicDisguisePreset?: PanicDisguisePreset;
  autoPanicOnBlur?: boolean;
  accentColor?: AccentColorId;
  cursorStyle?: CursorStyleId;
  reducedAnimations?: boolean;
  saveBrowsingHistory?: boolean;
  clearHistoryOnLoad?: boolean;
  defaultStartView?: WorkspaceView;
}

// --- adamx Governance, Whitelist, Bans, Announcements & Admin Types ---

export type UserRole = 'viewer' | 'moderator' | 'admin';

export interface UserBans {
  search: boolean;
  games: boolean;
  apps: boolean;
  history: boolean;
  settings: boolean;
  full: boolean;
}

export interface UserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  whitelisted: boolean;
  bans: UserBans;
  banReason: string;
  banExpiresAt: number; // 0 = permanent / no expiry, positive epoch ms = temporary ban expiry
  online: boolean;
  currentSection: string;
  lastActivity: string;
  lastActiveAt: number;
  joinedAt: number;
  updatedAt: number;
}

export interface WhitelistEntry {
  id: string; // normalized emailKey
  email: string;
  displayName: string;
  note: string;
  active: boolean;
  addedBy: string;
  addedByEmail: string;
  createdAt: number;
  updatedAt: number;
}

export type AnnouncementStyle = 'info' | 'warning' | 'urgent';

export interface AnnouncementData {
  enabled: boolean;
  message: string;
  style: AnnouncementStyle;
  linkText: string;
  linkUrl: string;
  updatedBy: string;
  updatedAt: number;
}

export type UpdateCategory = 'feature' | 'fix' | 'security' | 'announcement' | 'games';

export interface UpdateEntry {
  id: string;
  title: string;
  version: string;
  dateLabel: string;
  description: string;
  category: UpdateCategory;
  pinned: boolean;
  published: boolean;
  authorUid: string;
  authorName: string;
  createdAt: number;
  updatedAt: number;
}

export type AuditCategory =
  | 'whitelist'
  | 'ban'
  | 'role'
  | 'announcement'
  | 'update'
  | 'config'
  | 'appeal'
  | 'strike';

export interface AuditLogEntry {
  id: string;
  action: string;
  category: AuditCategory;
  actorUid: string;
  actorEmail: string;
  targetEmail: string;
  details: string;
  createdAt: number;
}

export interface SiteSettingsConfig {
  requireWhitelist: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  allowBrowser: boolean;
  allowGames: boolean;
  allowApps: boolean;
  allowHistory: boolean;
  allowSettings: boolean;
  allowAppeals: boolean;
  updatedBy: string;
  updatedAt: number;
}

export interface DomainFilterConfig {
  blockedDomains: string[];
  blockedKeywords: string[];
  blockMessage: string;
  updatedBy: string;
  updatedAt: number;
}

export interface SpotlightItem {
  id: string;
  title: string;
  url: string;
  category: string;
  description: string;
}

export interface SpotlightConfig {
  items: SpotlightItem[];
  updatedBy: string;
  updatedAt: number;
}

export type AppealKind = 'whitelist_request' | 'ban_appeal';
export type AppealStatus = 'open' | 'approved' | 'dismissed';

export interface AppealRecord {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  kind: AppealKind;
  message: string;
  status: AppealStatus;
  resolutionNote: string;
  resolvedBy: string;
  createdAt: number;
  updatedAt: number;
}

// --- Live Polls Types ---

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

export interface LivePoll {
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

export interface AdminPollResult extends LivePoll {
  votes: AdminPollVoteDetail[];
}

// --- Terms of Copying Strike Types ---

export type CopyStrikeStatus =
  | 'active'
  | 'pending_review'
  | 'revision_requested'
  | 'resolved';

export type CopyStrikeEnforcementMode = 'lockout' | 'warning';

export type CopyStrikeViolationType =
  | 'about_blank_script'
  | 'cloak_bookmarklet'
  | 'private_link_share'
  | 'custom_copy_violation';

export interface CopyStrikeTask {
  id: string;
  label: string;
  required: boolean;
}

export interface CopyStrikeRecord {
  id: string; // normalized emailKey
  emailKey: string;
  email: string;
  displayName: string;
  strikeCount: number;
  violationType: CopyStrikeViolationType;
  reason: string;
  leakLocation: string;
  adminNotes: string;
  enforcementMode: CopyStrikeEnforcementMode;
  status: CopyStrikeStatus;
  requiredTasks: CopyStrikeTask[];
  completedTaskIds: string[];
  deletionProof: string;
  sharedWithNote: string;
  pledgeText: string;
  agreedToTerms: boolean;
  submittedAt: number;
  adminFeedback: string;
  issuedByEmail: string;
  resolvedByEmail: string;
  resolvedAt: number;
  createdAt: number;
  updatedAt: number;
}

// --- W3Schools Proxy Scripts Types ---

export type ProxyScriptCategory =
  | 'html-embed'
  | 'javascript'
  | 'fullscreen-loader'
  | 'about-blank'
  | 'other';

export type ProxyScriptStatus = 'working' | 'testing' | 'patched';

export interface ProxyScriptItem {
  id: string;
  title: string;
  description: string;
  code: string;
  category: ProxyScriptCategory;
  status: ProxyScriptStatus;
  pinned: boolean;
  authorName: string;
  copyCount: number;
  createdAt: number;
  updatedAt: number;
}
