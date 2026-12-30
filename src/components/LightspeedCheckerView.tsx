import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Bookmark,
  BookmarkCheck,
  Braces,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Download,
  FileCode2,
  GitCompareArrows,
  Globe,
  HelpCircle,
  Laptop,
  Layers,
  Link2,
  ListChecks,
  Loader2,
  Mail,
  Microscope,
  Network,
  Pin,
  PinOff,
  Radio,
  RefreshCw,
  RotateCcw,
  Rows3,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sliders,
  Sparkles,
  Square,
  Star,
  StickyNote,
  Table2,
  Tag,
  Terminal,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  applyPolicyAndOverridesToReport,
  buildCurlCommand,
  buildMarkdownTableExport,
  buildSafeCsvExport,
  buildSafeTsvExport,
  checkBatchLightspeed,
  checkWebsiteLightspeed,
  cleanPastedUrl,
  clearLightspeedHistory,
  formatLightspeedReportMarkdown,
  formatLightspeedReportText,
  isSafeHttpUrl,
  loadBellSchedule,
  loadCompactDensity,
  loadCustomOverrides,
  loadDistrictPresetId,
  loadDomainNotes,
  loadDomainTags,
  loadLightspeedHistory,
  loadQuickPresets,
  loadSavedPolicyProfile,
  loadStarredDomains,
  loadWatchlist,
  loadWatchlistChangeLog,
  loadWorkspaceProfiles,
  mergeReportsIntoHistory,
  parseBatchDomainsFromText,
  removeHistoryEntry,
  runMirrorSpeedRace,
  runNetworkEnvironmentTest,
  saveBellSchedule,
  saveCompactDensity,
  saveCustomOverrides,
  saveDistrictPresetId,
  saveDomainNotes,
  saveDomainTags,
  savePolicyProfile,
  saveQuickPresets,
  saveStarredDomains,
  saveWatchlist,
  saveWatchlistChangeLog,
  saveWorkspaceProfiles,
  scanDomainSubdomains,
  sortLightspeedReports,
  triggerFileDownload,
  type BellScheduleConfig,
  type CombinedLightspeedReport,
  type CustomDomainOverride,
  type HistorySortKey,
  type LightspeedPolicyProfile,
  type LightspeedVerdict,
  type NetworkEnvironmentResult,
  type SubdomainScanResult,
  type WatchlistChangeEvent,
  type WatchlistEntry,
  type WatchlistGroup,
  type WorkspaceProfileSnapshot,
} from '../lib/lightspeedChecker';
import {
  QUICK_PRESET_PACKS,
  detectDomainTypo,
} from '../lib/lightspeedFeatures';
import { LightspeedDeepAuditPanel } from './lightspeed/LightspeedDeepAuditPanel';
import {
  DomainComparePanel,
  FeatureDirectoryPanel,
  NetworkFingerprintPanel,
  WatchlistMonitorPanel,
  getVerdictShortLabel,
  getVerdictTextClass,
  type LightspeedTabId,
} from './lightspeed/LightspeedToolsPanels';
import {
  AnalyticsDashboardPanel,
  ToolsAndRulesPanel,
} from './lightspeed/LightspeedExtraPanels';

interface LightspeedCheckerViewProps {
  onOpenInBrowser: (url: string, title?: string) => void;
}

type CheckMode = 'single' | 'batch';
type HistoryFilter =
  | 'all'
  | 'blocked'
  | 'likely_blocked'
  | 'allowed'
  | 'offline'
  | 'starred';

const MAX_BATCH_URLS = 50;
const MAX_WATCHLIST_SIZE = 50;

const VERDICT_META: Record<
  LightspeedVerdict,
  {
    label: string;
    textClass: string;
    borderClass: string;
    surfaceClass: string;
    icon: typeof ShieldAlert;
  }
> = {
  blocked_by_lightspeed: {
    label: 'Blocked by Lightspeed',
    textClass: 'text-rose-700 dark:text-rose-400',
    borderClass: 'border-rose-500/35',
    surfaceClass: 'bg-rose-500/[0.06] dark:bg-rose-500/[0.1]',
    icon: ShieldOff,
  },
  likely_blocked: {
    label: 'Likely Blocked',
    textClass: 'text-amber-700 dark:text-amber-400',
    borderClass: 'border-amber-500/35',
    surfaceClass: 'bg-amber-500/[0.06] dark:bg-amber-500/[0.1]',
    icon: ShieldAlert,
  },
  district_dependent: {
    label: 'Depends on School',
    textClass: 'text-sky-700 dark:text-sky-400',
    borderClass: 'border-sky-500/35',
    surfaceClass: 'bg-sky-500/[0.06] dark:bg-sky-500/[0.1]',
    icon: HelpCircle,
  },
  likely_allowed: {
    label: 'Allowed',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    borderClass: 'border-emerald-500/35',
    surfaceClass: 'bg-emerald-500/[0.06] dark:bg-emerald-500/[0.1]',
    icon: ShieldCheck,
  },
  site_offline: {
    label: 'Site Offline',
    textClass: 'text-zinc-600 dark:text-zinc-400',
    borderClass: 'border-zinc-400/35',
    surfaceClass: 'bg-zinc-500/[0.05] dark:bg-zinc-500/[0.1]',
    icon: WifiOff,
  },
};

function formatTimeAgo(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(timestamp).toLocaleDateString();
}

export function LightspeedCheckerView({
  onOpenInBrowser,
}: LightspeedCheckerViewProps) {
  // Workspace Navigation & Overlays
  const [activeTab, setActiveTab] = useState<LightspeedTabId>('scanner');
  const [showFeaturesGuide, setShowFeaturesGuide] = useState(false);

  // Scanner Core State
  const [mode, setMode] = useState<CheckMode>('single');
  const [policyProfile, setPolicyProfile] = useState<LightspeedPolicyProfile>(() =>
    loadSavedPolicyProfile(),
  );
  const [districtPresetId, setDistrictPresetId] = useState<string>(() =>
    loadDistrictPresetId(),
  );
  const [overrides, setOverrides] = useState<CustomDomainOverride[]>(() =>
    loadCustomOverrides(),
  );
  const [domainNotes, setDomainNotes] = useState<Record<string, string>>(() =>
    loadDomainNotes(),
  );
  const [domainTags, setDomainTags] = useState<Record<string, string>>(() =>
    loadDomainTags(),
  );
  const [starredDomains, setStarredDomains] = useState<string[]>(() =>
    loadStarredDomains(),
  );
  const [quickPresets, setQuickPresets] = useState<string[]>(() => loadQuickPresets());
  const [bellSchedule, setBellSchedule] = useState<BellScheduleConfig>(() =>
    loadBellSchedule(),
  );
  const [workspaceProfiles, setWorkspaceProfiles] = useState<
    WorkspaceProfileSnapshot[]
  >(() => loadWorkspaceProfiles());

  const [singleInput, setSingleInput] = useState('');
  const [batchInput, setBatchInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [recheckingHost, setRecheckingHost] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [batchErrors, setBatchErrors] = useState<Array<{ input: string; error: string }>>(
    [],
  );
  const [rawActiveReport, setRawActiveReport] =
    useState<CombinedLightspeedReport | null>(null);
  const [lastBatchReports, setLastBatchReports] = useState<CombinedLightspeedReport[]>(
    [],
  );
  const [deepTraceOpen, setDeepTraceOpen] = useState(false);

  // Deep Audit Tab Seed
  const [auditSeedDomain, setAuditSeedDomain] = useState<string | undefined>(undefined);

  // Subdomain Scanner State (6-host Standard & 16-host Extended)
  const [subdomainScanning, setSubdomainScanning] = useState<'standard' | 'extended' | null>(
    null,
  );
  const [subdomainResult, setSubdomainResult] = useState<SubdomainScanResult | null>(
    null,
  );
  const [subdomainError, setSubdomainError] = useState<string | null>(null);

  // Network Filter Test State (4 / 8 / 16 Category Matrix)
  const [networkTesting, setNetworkTesting] = useState(false);
  const [networkResult, setNetworkResult] = useState<NetworkEnvironmentResult | null>(
    null,
  );
  const [networkError, setNetworkError] = useState<string | null>(null);

  // Watchlist Monitor & Change Log State
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>(() => loadWatchlist());
  const [watchlistChangeLog, setWatchlistChangeLog] = useState<WatchlistChangeEvent[]>(
    () => loadWatchlistChangeLog(),
  );
  const [watchlistScanning, setWatchlistScanning] = useState(false);

  // 2-Way / 3-Way Domain Comparison & 12-URL Mirror Speed Racer State
  const [comparing, setComparing] = useState(false);
  const [compareSeedLeft, setCompareSeedLeft] = useState<string | undefined>(undefined);
  const [compareLeft, setCompareLeft] = useState<CombinedLightspeedReport | null>(null);
  const [compareRight, setCompareRight] = useState<CombinedLightspeedReport | null>(null);
  const [compareThird, setCompareThird] = useState<CombinedLightspeedReport | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [racing, setRacing] = useState(false);
  const [raceResults, setRaceResults] = useState<CombinedLightspeedReport[]>([]);
  const [raceWinner, setRaceWinner] = useState<CombinedLightspeedReport | null>(null);
  const [raceError, setRaceError] = useState<string | null>(null);

  // Unblock Request Prefill
  const [emailSeed, setEmailSeed] = useState<{ domain?: string; category?: string }>({});

  // History, Filters, Sort, Density, Clipboard, Safe Clear
  const [history, setHistory] = useState<CombinedLightspeedReport[]>(() =>
    loadLightspeedHistory(),
  );
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState<string>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [historySort, setHistorySort] = useState<HistorySortKey>('newest');
  const [compactDensity, setCompactDensity] = useState<boolean>(() =>
    loadCompactDensity(),
  );
  const [copiedMode, setCopiedMode] = useState<
    'text' | 'markdown' | 'json' | 'url' | 'curl' | 'mdtable' | null
  >(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  const singleInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  const activeReport = useMemo(
    () =>
      rawActiveReport
        ? applyPolicyAndOverridesToReport(rawActiveReport, policyProfile, overrides)
        : null,
    [rawActiveReport, policyProfile, overrides],
  );

  const typoSuggestion = useMemo(
    () => (mode === 'single' ? detectDomainTypo(singleInput) : null),
    [mode, singleInput],
  );

  const batchUrlsParsed = useMemo(
    () => parseBatchDomainsFromText(batchInput, MAX_BATCH_URLS + 5),
    [batchInput],
  );

  const pinnedDomainSet = useMemo(
    () => new Set(watchlist.map((w) => w.domain.toLowerCase())),
    [watchlist],
  );

  const starredDomainSet = useMemo(
    () => new Set(starredDomains.map((d) => d.toLowerCase())),
    [starredDomains],
  );

  const stopActiveCheck = useCallback(() => {
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
    setChecking(false);
    setRecheckingHost(null);
  }, []);

  // Keyboard shortcuts: / focus input, Shift+B batch mode, Esc stop/close, 1–7 tabs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (checking) {
          stopActiveCheck();
        } else if (showFeaturesGuide) {
          setShowFeaturesGuide(false);
        } else if (confirmClearHistory) {
          setConfirmClearHistory(false);
        }
        return;
      }

      if (inEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        setActiveTab('scanner');
        setMode('single');
        window.setTimeout(() => singleInputRef.current?.focus(), 0);
      } else if (e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setActiveTab('scanner');
        setMode((prev) => (prev === 'single' ? 'batch' : 'single'));
      } else if (e.key === '1') {
        setActiveTab('scanner');
      } else if (e.key === '2') {
        setActiveTab('audit');
      } else if (e.key === '3') {
        setActiveTab('network');
      } else if (e.key === '4') {
        setActiveTab('watchlist');
      } else if (e.key === '5') {
        setActiveTab('compare');
      } else if (e.key === '6') {
        setActiveTab('tools');
      } else if (e.key === '7') {
        setActiveTab('analytics');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [checking, showFeaturesGuide, confirmClearHistory, stopActiveCheck]);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  const handleSelectPolicy = useCallback((next: LightspeedPolicyProfile) => {
    setPolicyProfile(next);
    savePolicyProfile(next);
  }, []);

  const handleApplyDistrictPreset = useCallback(
    (presetId: string, policy: LightspeedPolicyProfile) => {
      setDistrictPresetId(presetId);
      saveDistrictPresetId(presetId);
      setPolicyProfile(policy);
      savePolicyProfile(policy);
    },
    [],
  );

  const handleAddOverride = useCallback(
    (domain: string, rule: 'allow' | 'block', note: string) => {
      const normalized = domain.trim().toLowerCase();
      if (!normalized) return;
      setOverrides((prev) => {
        const filtered = prev.filter((o) => o.domain.toLowerCase() !== normalized);
        const next: CustomDomainOverride[] = [
          { domain: normalized, rule, note, addedAt: Date.now() },
          ...filtered,
        ];
        saveCustomOverrides(next);
        return next;
      });
    },
    [],
  );

  const handleRemoveOverride = useCallback((domain: string) => {
    const normalized = domain.toLowerCase();
    setOverrides((prev) => {
      const next = prev.filter((o) => o.domain.toLowerCase() !== normalized);
      saveCustomOverrides(next);
      return next;
    });
  }, []);

  const handleClearAllOverrides = useCallback(() => {
    setOverrides([]);
    saveCustomOverrides([]);
  }, []);

  const handleUpdateDomainNote = useCallback((hostname: string, text: string) => {
    const key = hostname.toLowerCase();
    setDomainNotes((prev) => {
      const next = { ...prev };
      if (!text.trim()) {
        delete next[key];
      } else {
        next[key] = text.slice(0, 140);
      }
      saveDomainNotes(next);
      return next;
    });
  }, []);

  const handleUpdateDomainTag = useCallback((hostname: string, text: string) => {
    const key = hostname.toLowerCase();
    setDomainTags((prev) => {
      const next = { ...prev };
      if (!text.trim()) {
        delete next[key];
      } else {
        next[key] = text.slice(0, 60);
      }
      saveDomainTags(next);
      return next;
    });
  }, []);

  const handleToggleStar = useCallback((hostname: string) => {
    const key = hostname.toLowerCase();
    setStarredDomains((prev) => {
      const exists = prev.some((d) => d.toLowerCase() === key);
      const next = exists
        ? prev.filter((d) => d.toLowerCase() !== key)
        : [key, ...prev].slice(0, 100);
      saveStarredDomains(next);
      return next;
    });
  }, []);

  const handleUpdateQuickPresets = useCallback((next: string[]) => {
    setQuickPresets(next);
    saveQuickPresets(next);
  }, []);

  const handleUpdateBellSchedule = useCallback((cfg: BellScheduleConfig) => {
    setBellSchedule(cfg);
    saveBellSchedule(cfg);
  }, []);

  const handleToggleDensity = useCallback(() => {
    setCompactDensity((prev) => {
      const next = !prev;
      saveCompactDensity(next);
      return next;
    });
  }, []);

  const handleSaveProfile = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const snap: WorkspaceProfileSnapshot = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed.slice(0, 48),
        policyProfile,
        districtPresetId,
        overrides,
        watchlist,
        quickPresets,
        savedAt: Date.now(),
      };
      setWorkspaceProfiles((prev) => {
        const next = [snap, ...prev.filter((p) => p.name !== snap.name)].slice(0, 12);
        saveWorkspaceProfiles(next);
        return next;
      });
    },
    [policyProfile, districtPresetId, overrides, watchlist, quickPresets],
  );

  const handleLoadProfile = useCallback((profile: WorkspaceProfileSnapshot) => {
    setPolicyProfile(profile.policyProfile);
    savePolicyProfile(profile.policyProfile);
    setDistrictPresetId(profile.districtPresetId);
    saveDistrictPresetId(profile.districtPresetId);
    setOverrides(profile.overrides);
    saveCustomOverrides(profile.overrides);
    setWatchlist(profile.watchlist.slice(0, MAX_WATCHLIST_SIZE));
    saveWatchlist(profile.watchlist.slice(0, MAX_WATCHLIST_SIZE));
    if (profile.quickPresets.length > 0) {
      setQuickPresets(profile.quickPresets);
      saveQuickPresets(profile.quickPresets);
    }
  }, []);

  const handleDeleteProfile = useCallback((id: string) => {
    setWorkspaceProfiles((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveWorkspaceProfiles(next);
      return next;
    });
  }, []);

  const appendWatchlistChanges = useCallback((events: WatchlistChangeEvent[]) => {
    if (events.length === 0) return;
    setWatchlistChangeLog((prev) => {
      const next = [...events, ...prev].slice(0, 80);
      saveWatchlistChangeLog(next);
      return next;
    });
  }, []);

  const runSingleCheck = useCallback(
    async (target: string, bypassCache = false) => {
      const cleaned = cleanPastedUrl(target);
      if (!cleaned) {
        setErrorMsg('Enter a website URL or domain (for example: poki.com).');
        return;
      }

      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      setErrorMsg(null);
      setBatchErrors([]);
      setSubdomainResult(null);
      setSubdomainError(null);
      setChecking(true);
      if (bypassCache) {
        setRecheckingHost(cleaned);
      }

      const res = await checkWebsiteLightspeed(cleaned, {
        bypassCache,
        signal: controller.signal,
      });

      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      setChecking(false);
      setRecheckingHost(null);

      if (!res.ok) {
        if (!res.aborted) {
          setErrorMsg(res.error);
        }
        return;
      }

      setRawActiveReport(res.report);
      setHistory((prev) => mergeReportsIntoHistory(prev, [res.report]));

      const hostLower = res.report.hostname.toLowerCase();
      const detectedChanges: WatchlistChangeEvent[] = [];
      setWatchlist((prev) => {
        if (!prev.some((w) => w.domain.toLowerCase() === hostLower)) return prev;
        const next = prev.map((w) => {
          if (w.domain.toLowerCase() !== hostLower) return w;
          if (w.lastVerdict && w.lastVerdict !== res.report.verdict) {
            detectedChanges.push({
              id: `${Date.now()}-${hostLower}`,
              domain: w.domain,
              fromVerdict: w.lastVerdict,
              toVerdict: res.report.verdict,
              detectedAt: res.report.checkedAt,
            });
          }
          return {
            ...w,
            previousVerdict: w.lastVerdict,
            lastVerdict: res.report.verdict,
            lastCheckedAt: res.report.checkedAt,
            lastReport: res.report,
            scanCount: (w.scanCount ?? 0) + 1,
            allowedCount:
              (w.allowedCount ?? 0) + (res.report.verdict === 'likely_allowed' ? 1 : 0),
          };
        });
        saveWatchlist(next);
        return next;
      });
      if (detectedChanges.length > 0) {
        appendWatchlistChanges(detectedChanges);
      }
    },
    [appendWatchlistChanges],
  );

  const runBatchCheck = useCallback(async () => {
    if (batchUrlsParsed.length === 0) {
      setErrorMsg(
        `Paste at least one website URL (one per line, up to ${MAX_BATCH_URLS}).`,
      );
      return;
    }
    if (batchUrlsParsed.length > MAX_BATCH_URLS) {
      setErrorMsg(
        `Batch mode checks up to ${MAX_BATCH_URLS} websites at once. Trim the list to ${MAX_BATCH_URLS} or fewer.`,
      );
      return;
    }

    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setErrorMsg(null);
    setBatchErrors([]);
    setChecking(true);

    const res = await checkBatchLightspeed(batchUrlsParsed, {
      signal: controller.signal,
    });

    if (activeAbortRef.current === controller) {
      activeAbortRef.current = null;
    }
    setChecking(false);

    if (!res.ok) {
      if (!res.aborted) {
        setErrorMsg(res.error);
      }
      return;
    }

    setLastBatchReports(res.reports);
    setBatchErrors(res.errors);
    if (res.reports.length > 0) {
      setRawActiveReport(res.reports[0]);
      setHistory((prev) => mergeReportsIntoHistory(prev, res.reports));
    }
  }, [batchUrlsParsed]);

  const handleRunSubdomainScan = useCallback(
    async (domain: string, scanMode: 'standard' | 'extended' = 'standard') => {
      setSubdomainScanning(scanMode);
      setSubdomainError(null);
      const res = await scanDomainSubdomains(domain, scanMode);
      setSubdomainScanning(null);
      if (!res.ok) {
        setSubdomainError(res.error);
        return;
      }
      setSubdomainResult(res.data);
      if (res.data.reports.length > 0) {
        setHistory((prev) => mergeReportsIntoHistory(prev, res.data.reports));
      }
    },
    [],
  );

  const handleImportFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 256 * 1024) {
      setErrorMsg('File is too large (maximum 256 KB).');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseBatchDomainsFromText(text, MAX_BATCH_URLS);
      if (parsed.length === 0) {
        setErrorMsg('No valid website domains were found in that file.');
      } else {
        setErrorMsg(null);
        setMode('batch');
        setBatchInput(parsed.join('\n'));
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }, []);

  const handleQuickTest = useCallback(
    (domain: string) => {
      setActiveTab('scanner');
      setMode('single');
      setSingleInput(domain);
      void runSingleCheck(domain, false);
    },
    [runSingleCheck],
  );

  const handleOpenSafeUrl = useCallback(
    (url: string, title?: string) => {
      if (!isSafeHttpUrl(url)) return;
      onOpenInBrowser(url, title);
    },
    [onOpenInBrowser],
  );

  const handleCopyAction = useCallback(
    async (
      report: CombinedLightspeedReport,
      format: 'text' | 'markdown' | 'json' | 'url' | 'curl',
    ) => {
      let text = '';
      if (format === 'markdown') text = formatLightspeedReportMarkdown(report);
      else if (format === 'json') text = JSON.stringify(report, null, 2);
      else if (format === 'url') text = report.server.finalUrl || report.normalizedUrl;
      else if (format === 'curl')
        text = buildCurlCommand(report.server.finalUrl || report.normalizedUrl);
      else text = formatLightspeedReportText(report);

      try {
        await navigator.clipboard.writeText(text);
        setCopiedMode(format);
        window.setTimeout(() => setCopiedMode(null), 2000);
      } catch {
        // Ignore clipboard errors in restricted frames
      }
    },
    [],
  );

  const handleTogglePin = useCallback(
    (domain: string, report?: CombinedLightspeedReport, group?: WatchlistGroup) => {
      const clean = cleanPastedUrl(domain)
        .replace(/^https?:\/\//i, '')
        .split('/')[0]
        ?.toLowerCase();
      if (!clean || !clean.includes('.')) return;

      setWatchlist((prev) => {
        const exists = prev.some((w) => w.domain.toLowerCase() === clean);
        const next = exists
          ? prev.filter((w) => w.domain.toLowerCase() !== clean)
          : [
              {
                domain: clean,
                addedAt: Date.now(),
                group: group ?? 'General',
                scanCount: report ? 1 : 0,
                allowedCount: report?.verdict === 'likely_allowed' ? 1 : 0,
                lastVerdict: report?.verdict,
                lastCheckedAt: report?.checkedAt,
                lastReport: report,
              },
              ...prev,
            ].slice(0, MAX_WATCHLIST_SIZE);
        saveWatchlist(next);
        return next;
      });
    },
    [],
  );

  const handleAddWatchlistDomain = useCallback(
    (domain: string, group: WatchlistGroup = 'General') => {
      const clean = cleanPastedUrl(domain)
        .replace(/^https?:\/\//i, '')
        .split('/')[0]
        ?.toLowerCase();
      if (!clean || !clean.includes('.')) return;
      setWatchlist((prev) => {
        if (prev.some((w) => w.domain.toLowerCase() === clean)) return prev;
        const next: WatchlistEntry[] = [
          {
            domain: clean,
            addedAt: Date.now(),
            group,
            scanCount: 0,
            allowedCount: 0,
          },
          ...prev,
        ].slice(0, MAX_WATCHLIST_SIZE);
        saveWatchlist(next);
        return next;
      });
    },
    [],
  );

  const handleBulkAddWatchlist = useCallback(
    (domains: string[], group: WatchlistGroup) => {
      if (domains.length === 0) return;
      setWatchlist((prev) => {
        const map = new Map(prev.map((w) => [w.domain.toLowerCase(), w]));
        for (const raw of domains) {
          const clean = cleanPastedUrl(raw)
            .replace(/^https?:\/\//i, '')
            .split('/')[0]
            ?.toLowerCase();
          if (!clean || !clean.includes('.')) continue;
          if (!map.has(clean)) {
            map.set(clean, {
              domain: clean,
              addedAt: Date.now(),
              group,
              scanCount: 0,
              allowedCount: 0,
            });
          }
        }
        const next = Array.from(map.values()).slice(0, MAX_WATCHLIST_SIZE);
        saveWatchlist(next);
        return next;
      });
    },
    [],
  );

  const handleUpdateWatchlistGroup = useCallback(
    (domain: string, group: WatchlistGroup) => {
      const key = domain.toLowerCase();
      setWatchlist((prev) => {
        const next = prev.map((w) =>
          w.domain.toLowerCase() === key ? { ...w, group } : w,
        );
        saveWatchlist(next);
        return next;
      });
    },
    [],
  );

  const handleRemoveWatchlistDomain = useCallback((domain: string) => {
    const key = domain.toLowerCase();
    setWatchlist((prev) => {
      const next = prev.filter((w) => w.domain.toLowerCase() !== key);
      saveWatchlist(next);
      return next;
    });
  }, []);

  const handleClearChangeLog = useCallback(() => {
    setWatchlistChangeLog([]);
    saveWatchlistChangeLog([]);
  }, []);

  const handlePinReportsToWatchlist = useCallback(
    (reports: CombinedLightspeedReport[], group: WatchlistGroup = 'General') => {
      if (reports.length === 0) return;
      setWatchlist((prev) => {
        const map = new Map(prev.map((w) => [w.domain.toLowerCase(), w]));
        for (const rep of reports) {
          const key = rep.hostname.toLowerCase();
          const existing = map.get(key);
          map.set(key, {
            domain: key,
            addedAt: existing?.addedAt ?? Date.now(),
            group: existing?.group ?? group,
            scanCount: (existing?.scanCount ?? 0) + 1,
            allowedCount:
              (existing?.allowedCount ?? 0) +
              (rep.verdict === 'likely_allowed' ? 1 : 0),
            previousVerdict: existing?.lastVerdict,
            lastVerdict: rep.verdict,
            lastCheckedAt: rep.checkedAt,
            lastReport: rep,
          });
        }
        const next = Array.from(map.values()).slice(0, MAX_WATCHLIST_SIZE);
        saveWatchlist(next);
        return next;
      });
    },
    [],
  );

  const handleScanWatchlist = useCallback(async () => {
    if (watchlist.length === 0) return;
    setWatchlistScanning(true);
    const res = await checkBatchLightspeed(
      watchlist.map((w) => w.domain),
      { bypassCache: true },
    );
    setWatchlistScanning(false);

    if (!res.ok) return;

    const byHost = new Map<string, CombinedLightspeedReport>();
    for (const rep of res.reports) {
      byHost.set(rep.hostname.toLowerCase(), rep);
    }

    const changeEvents: WatchlistChangeEvent[] = [];
    setWatchlist((prev) => {
      const next = prev.map((entry) => {
        const rep = byHost.get(entry.domain.toLowerCase());
        if (!rep) return entry;
        if (entry.lastVerdict && entry.lastVerdict !== rep.verdict) {
          changeEvents.push({
            id: `${Date.now()}-${entry.domain}`,
            domain: entry.domain,
            fromVerdict: entry.lastVerdict,
            toVerdict: rep.verdict,
            detectedAt: rep.checkedAt,
          });
        }
        return {
          ...entry,
          previousVerdict: entry.lastVerdict,
          lastVerdict: rep.verdict,
          lastCheckedAt: rep.checkedAt,
          lastReport: rep,
          scanCount: (entry.scanCount ?? 0) + 1,
          allowedCount:
            (entry.allowedCount ?? 0) + (rep.verdict === 'likely_allowed' ? 1 : 0),
        };
      });
      saveWatchlist(next);
      return next;
    });

    if (changeEvents.length > 0) {
      appendWatchlistChanges(changeEvents);
    }
    if (res.reports.length > 0) {
      setHistory((prev) => mergeReportsIntoHistory(prev, res.reports));
    }
  }, [watchlist, appendWatchlistChanges]);

  const handleRunNetworkTest = useCallback(
    async (testMode: 'quick' | 'extended' | 'full16') => {
      setNetworkTesting(true);
      setNetworkError(null);
      const res = await runNetworkEnvironmentTest(testMode);
      setNetworkTesting(false);
      if (!res.ok) {
        setNetworkError(res.error);
        return;
      }
      setNetworkResult(res.result);
      setHistory((prev) =>
        mergeReportsIntoHistory(
          prev,
          res.result.canaries.map((c) => c.report),
        ),
      );
    },
    [],
  );

  const handleRunCompare = useCallback(async (urls: string[]) => {
    const cleaned = urls.map((u) => u.trim()).filter(Boolean).slice(0, 3);
    if (cleaned.length < 2) {
      setCompareError('Enter at least two public websites to compare.');
      return;
    }
    setComparing(true);
    setCompareError(null);
    const res = await checkBatchLightspeed(cleaned);
    setComparing(false);
    if (!res.ok) {
      setCompareError(res.error);
      return;
    }
    if (res.reports.length < 2) {
      setCompareError(
        res.errors[0]?.error || 'At least two addresses must be valid public websites to compare.',
      );
      return;
    }
    setCompareLeft(res.reports[0] ?? null);
    setCompareRight(res.reports[1] ?? null);
    setCompareThird(res.reports[2] ?? null);
    setHistory((prev) => mergeReportsIntoHistory(prev, res.reports));
  }, []);

  const handleRunMirrorRace = useCallback(async (urls: string[]) => {
    setRacing(true);
    setRaceError(null);
    const res = await runMirrorSpeedRace(urls);
    setRacing(false);
    if (!res.ok) {
      setRaceError(res.error);
      return;
    }
    setRaceResults(res.ranked);
    setRaceWinner(res.winner);
    if (res.ranked.length > 0) {
      setHistory((prev) => mergeReportsIntoHistory(prev, res.ranked));
    }
  }, []);

  const handleRestoreBackup = useCallback(
    (payload: {
      watchlist?: WatchlistEntry[];
      overrides?: CustomDomainOverride[];
      notes?: Record<string, string>;
      quickPresets?: string[];
    }) => {
      if (Array.isArray(payload.watchlist)) {
        const cleaned = payload.watchlist.slice(0, MAX_WATCHLIST_SIZE);
        setWatchlist(cleaned);
        saveWatchlist(cleaned);
      }
      if (Array.isArray(payload.overrides)) {
        const cleaned = payload.overrides.slice(0, 200);
        setOverrides(cleaned);
        saveCustomOverrides(cleaned);
      }
      if (
        payload.notes &&
        typeof payload.notes === 'object' &&
        !Array.isArray(payload.notes)
      ) {
        setDomainNotes(payload.notes);
        saveDomainNotes(payload.notes);
      }
      if (Array.isArray(payload.quickPresets) && payload.quickPresets.length > 0) {
        const cleaned = payload.quickPresets
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 20);
        if (cleaned.length > 0) {
          setQuickPresets(cleaned);
          saveQuickPresets(cleaned);
        }
      }
    },
    [],
  );

  const handleInspectFromSubPanel = useCallback((report: CombinedLightspeedReport) => {
    setRawActiveReport(report);
    setSubdomainResult(null);
    setActiveTab('scanner');
  }, []);

  const handleRemoveHistoryRow = useCallback((id: string) => {
    setHistory((prev) => removeHistoryEntry(prev, id));
  }, []);

  const handleClearHistory = useCallback(() => {
    if (!confirmClearHistory) {
      setConfirmClearHistory(true);
      window.setTimeout(() => setConfirmClearHistory(false), 4000);
      return;
    }
    clearLightspeedHistory();
    setHistory([]);
    setLastBatchReports([]);
    setConfirmClearHistory(false);
  }, [confirmClearHistory]);

  // Apply policy & custom school overrides dynamically across history
  const policyAdjustedHistory = useMemo(
    () =>
      history.map((item) =>
        applyPolicyAndOverridesToReport(item, policyProfile, overrides),
      ),
    [history, policyProfile, overrides],
  );

  const adjustedBatchReports = useMemo(
    () =>
      lastBatchReports.map((item) =>
        applyPolicyAndOverridesToReport(item, policyProfile, overrides),
      ),
    [lastBatchReports, policyProfile, overrides],
  );

  const batchSummaryCounts = useMemo(() => {
    let allowed = 0;
    let blocked = 0;
    let flagged = 0;
    let offline = 0;
    for (const item of adjustedBatchReports) {
      if (item.verdict === 'likely_allowed') allowed += 1;
      else if (item.verdict === 'blocked_by_lightspeed') blocked += 1;
      else if (item.verdict === 'site_offline') offline += 1;
      else flagged += 1;
    }
    return { allowed, blocked, flagged, offline };
  }, [adjustedBatchReports]);

  const uniqueHistoryCategories = useMemo(() => {
    const set = new Set<string>();
    for (const item of policyAdjustedHistory) {
      if (item.server.lightspeedCategory) set.add(item.server.lightspeedCategory);
    }
    return Array.from(set).sort();
  }, [policyAdjustedHistory]);

  const historyCounts = useMemo(() => {
    let blocked = 0;
    let likelyBlocked = 0;
    let allowed = 0;
    let offline = 0;
    let starred = 0;
    for (const item of policyAdjustedHistory) {
      if (item.verdict === 'blocked_by_lightspeed') blocked += 1;
      else if (
        item.verdict === 'likely_blocked' ||
        item.verdict === 'district_dependent'
      ) {
        likelyBlocked += 1;
      } else if (item.verdict === 'likely_allowed') allowed += 1;
      else offline += 1;
      if (starredDomainSet.has(item.hostname.toLowerCase())) starred += 1;
    }
    return {
      all: policyAdjustedHistory.length,
      blocked,
      likely_blocked: likelyBlocked,
      allowed,
      offline,
      starred,
    };
  }, [policyAdjustedHistory, starredDomainSet]);

  const hasActiveHistoryFilters =
    historyFilter !== 'all' ||
    historyCategoryFilter !== 'all' ||
    historySearch.trim().length > 0;

  const filteredAndSortedHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    const filtered = policyAdjustedHistory.filter((item) => {
      if (historyFilter === 'blocked' && item.verdict !== 'blocked_by_lightspeed') {
        return false;
      }
      if (
        historyFilter === 'likely_blocked' &&
        item.verdict !== 'likely_blocked' &&
        item.verdict !== 'district_dependent'
      ) {
        return false;
      }
      if (historyFilter === 'allowed' && item.verdict !== 'likely_allowed') {
        return false;
      }
      if (historyFilter === 'offline' && item.verdict !== 'site_offline') {
        return false;
      }
      if (
        historyFilter === 'starred' &&
        !starredDomainSet.has(item.hostname.toLowerCase())
      ) {
        return false;
      }
      if (
        historyCategoryFilter !== 'all' &&
        item.server.lightspeedCategory !== historyCategoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      const hostLower = item.hostname.toLowerCase();
      const note = domainNotes[hostLower] || '';
      const tag = domainTags[hostLower] || '';
      const hay =
        `${item.hostname} ${item.normalizedUrl} ${item.server.lightspeedCategory} ${item.server.pageTitle} ${item.verdictLabel} ${note} ${tag}`.toLowerCase();
      return hay.includes(q);
    });
    return sortLightspeedReports(filtered, historySort);
  }, [
    policyAdjustedHistory,
    historyFilter,
    historyCategoryFilter,
    historySearch,
    historySort,
    domainNotes,
    domainTags,
    starredDomainSet,
  ]);

  const handleExportCsv = useCallback(() => {
    if (filteredAndSortedHistory.length === 0) return;
    const csv = buildSafeCsvExport(filteredAndSortedHistory, domainNotes);
    triggerFileDownload(csv, 'lightspeed-checks.csv', 'text/csv;charset=utf-8');
  }, [filteredAndSortedHistory, domainNotes]);

  const handleExportTsv = useCallback(() => {
    if (filteredAndSortedHistory.length === 0) return;
    const tsv = buildSafeTsvExport(filteredAndSortedHistory, domainNotes, domainTags);
    triggerFileDownload(
      tsv,
      'lightspeed-checks.tsv',
      'text/tab-separated-values;charset=utf-8',
    );
  }, [filteredAndSortedHistory, domainNotes, domainTags]);

  const handleExportJson = useCallback(() => {
    if (filteredAndSortedHistory.length === 0) return;
    const json = JSON.stringify(filteredAndSortedHistory, null, 2);
    triggerFileDownload(
      json,
      'lightspeed-checks.json',
      'application/json;charset=utf-8',
    );
  }, [filteredAndSortedHistory]);

  const handleCopyMarkdownTable = useCallback(async () => {
    if (filteredAndSortedHistory.length === 0) return;
    const md = buildMarkdownTableExport(filteredAndSortedHistory);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMode('mdtable');
      window.setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      // Ignore clipboard errors
    }
  }, [filteredAndSortedHistory]);

  const handleExportFilteredDomainsTxt = useCallback(
    (which: 'allowed' | 'blocked') => {
      const domains = Array.from(
        new Set(
          filteredAndSortedHistory
            .filter((item) =>
              which === 'allowed'
                ? item.verdict === 'likely_allowed'
                : item.verdict === 'blocked_by_lightspeed' ||
                  item.verdict === 'likely_blocked',
            )
            .map((item) => item.hostname),
        ),
      );
      if (domains.length === 0) return;
      triggerFileDownload(
        domains.join('\n'),
        `lightspeed-${which}-domains.txt`,
        'text/plain;charset=utf-8',
      );
    },
    [filteredAndSortedHistory],
  );

  const activeMeta = activeReport ? VERDICT_META[activeReport.verdict] : null;
  const ActiveVerdictIcon = activeMeta?.icon ?? ShieldAlert;
  const isActivePinned = activeReport
    ? pinnedDomainSet.has(activeReport.hostname.toLowerCase())
    : false;
  const isActiveStarred = activeReport
    ? starredDomainSet.has(activeReport.hostname.toLowerCase())
    : false;

  const adjustedCompareLeft = useMemo(
    () =>
      compareLeft
        ? applyPolicyAndOverridesToReport(compareLeft, policyProfile, overrides)
        : null,
    [compareLeft, policyProfile, overrides],
  );
  const adjustedCompareRight = useMemo(
    () =>
      compareRight
        ? applyPolicyAndOverridesToReport(compareRight, policyProfile, overrides)
        : null,
    [compareRight, policyProfile, overrides],
  );
  const adjustedCompareThird = useMemo(
    () =>
      compareThird
        ? applyPolicyAndOverridesToReport(compareThird, policyProfile, overrides)
        : null,
    [compareThird, policyProfile, overrides],
  );

  const adjustedRaceResults = useMemo(
    () =>
      raceResults.map((r) =>
        applyPolicyAndOverridesToReport(r, policyProfile, overrides),
      ),
    [raceResults, policyProfile, overrides],
  );

  const watchlistDomains = useMemo(
    () => watchlist.map((w) => w.domain),
    [watchlist],
  );

  return (
    <div className="h-full overflow-y-auto bg-[#F6F7F9] dark:bg-[#07090D]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Page Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-500 dark:text-zinc-400">
              <span>Lightspeed Filter Diagnostics</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{history.length} checked</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{watchlist.length} pinned</span>
              {starredDomains.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{starredDomains.length} starred</span>
                </>
              )}
              {overrides.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{overrides.length} custom rules</span>
                </>
              )}
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Lightspeed Block Checker
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
              Used to check if Lightspeed blocked a website — runs a live test from your device alongside a public server, DNS, TLS, header, category, and policy check.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowFeaturesGuide((v) => !v)}
            className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer ${
              showFeaturesGuide
                ? 'border-blue-500 bg-blue-600 text-white'
                : 'border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1017] text-zinc-700 dark:text-zinc-200 hover:border-blue-500/50'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5 shrink-0" />
            <span>{showFeaturesGuide ? 'Hide 260 Features' : 'All 260 Features'}</span>
          </button>
        </header>

        {/* 7-Tab Workspace Bar + Policy Strictness Switcher */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <nav
            role="tablist"
            aria-label="Lightspeed Checker sections"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] self-start"
          >
            {(
              [
                { id: 'scanner', label: 'Scanner', icon: ShieldAlert },
                { id: 'audit', label: 'Deep Audit', icon: Microscope },
                { id: 'network', label: 'Network Test', icon: Radio },
                {
                  id: 'watchlist',
                  label: `Watchlist (${watchlist.length})`,
                  icon: Bookmark,
                },
                { id: 'compare', label: 'Compare', icon: GitCompareArrows },
                { id: 'tools', label: 'Tools & Rules', icon: Sliders },
                { id: 'analytics', label: 'Analytics', icon: BarChart3 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* School Policy Strictness Simulator */}
          <div className="flex items-center gap-2 text-xs self-start xl:self-auto">
            <span className="text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
              Policy:
            </span>
            <div
              role="group"
              aria-label="Lightspeed policy strictness profile"
              className="inline-flex items-center p-0.5 rounded-lg border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017]"
            >
              {(
                [
                  { id: 'strict', label: 'Strict K-12' },
                  { id: 'standard', label: 'Standard' },
                  { id: 'relaxed', label: 'After-School' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectPolicy(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    policyProfile === opt.id
                      ? 'bg-blue-600 text-white'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Searchable 260-Feature Directory (130 Main + 130 Normal) */}
        {showFeaturesGuide && (
          <FeatureDirectoryPanel
            onClose={() => setShowFeaturesGuide(false)}
            onJumpToTab={(tab) => setActiveTab(tab)}
          />
        )}

        {/* TAB 2: Deep Audit Lab (DNS, TLS Cert, Headers A+–F, Tech Stack, RDAP, Paths, Jitter) */}
        {activeTab === 'audit' && (
          <LightspeedDeepAuditPanel
            initialDomain={auditSeedDomain || activeReport?.hostname}
            onRunBlockCheck={handleQuickTest}
            onOpenInBrowser={handleOpenSafeUrl}
          />
        )}

        {/* TAB 3: Network Test (4 / 8 / 16 Category Matrix, DoH Probe, Bell Schedule & Vendors) */}
        {activeTab === 'network' && (
          <NetworkFingerprintPanel
            testing={networkTesting}
            result={networkResult}
            error={networkError}
            bellSchedule={bellSchedule}
            onUpdateBellSchedule={handleUpdateBellSchedule}
            onRunTest={(m) => void handleRunNetworkTest(m)}
            onInspectReport={handleInspectFromSubPanel}
          />
        )}

        {/* TAB 4: Watchlist Monitor (50 sites, Folders, Uptime %, Alerts & Change Log) */}
        {activeTab === 'watchlist' && (
          <WatchlistMonitorPanel
            watchlist={watchlist}
            changeLog={watchlistChangeLog}
            domainNotes={domainNotes}
            scanning={watchlistScanning}
            onAddDomain={handleAddWatchlistDomain}
            onBulkAddDomains={handleBulkAddWatchlist}
            onUpdateGroup={handleUpdateWatchlistGroup}
            onRemoveDomain={handleRemoveWatchlistDomain}
            onClearChangeLog={handleClearChangeLog}
            onScanAll={() => void handleScanWatchlist()}
            onInspectReport={handleInspectFromSubPanel}
            onOpenInBrowser={handleOpenSafeUrl}
          />
        )}

        {/* TAB 5: 2-Way / 3-Way Compare & 12-URL Mirror Speed Racer */}
        {activeTab === 'compare' && (
          <DomainComparePanel
            comparing={comparing}
            initialLeftDomain={compareSeedLeft}
            leftReport={adjustedCompareLeft}
            rightReport={adjustedCompareRight}
            thirdReport={adjustedCompareThird}
            error={compareError}
            onRunCompare={(urls) => void handleRunCompare(urls)}
            racing={racing}
            raceResults={adjustedRaceResults}
            raceWinner={raceWinner}
            raceError={raceError}
            onRunRace={(urls) => void handleRunMirrorRace(urls)}
            onPinRaceMirrors={(reports) =>
              handlePinReportsToWatchlist(reports, 'Mirrors')
            }
            onOpenInBrowser={handleOpenSafeUrl}
          />
        )}

        {/* TAB 6: Tools, District Rules, URL Lab, Permutator, Profiles, Email & 25-Cat Directory */}
        {activeTab === 'tools' && (
          <ToolsAndRulesPanel
            districtPresetId={districtPresetId}
            onApplyDistrictPreset={handleApplyDistrictPreset}
            overrides={overrides}
            onAddOverride={handleAddOverride}
            onRemoveOverride={handleRemoveOverride}
            onClearAllOverrides={handleClearAllOverrides}
            quickPresets={quickPresets}
            onUpdateQuickPresets={handleUpdateQuickPresets}
            onSendExtractedToBatch={(domains) => {
              setMode('batch');
              setBatchInput(domains.join('\n'));
              setActiveTab('scanner');
            }}
            onTestDomainNow={handleQuickTest}
            initialEmailDomain={emailSeed.domain}
            initialEmailCategory={emailSeed.category}
            history={policyAdjustedHistory}
            watchlist={watchlist}
            domainNotes={domainNotes}
            profiles={workspaceProfiles}
            onSaveProfile={handleSaveProfile}
            onLoadProfile={handleLoadProfile}
            onDeleteProfile={handleDeleteProfile}
            onRestoreBackup={handleRestoreBackup}
          />
        )}

        {/* TAB 7: Expanded Analytics (P50/P90/P99, Headers, CDN, TLD, Redirects & Leaderboards) */}
        {activeTab === 'analytics' && (
          <AnalyticsDashboardPanel
            history={policyAdjustedHistory}
            starredDomains={starredDomains}
            watchlistDomains={watchlistDomains}
            onInspectReport={handleInspectFromSubPanel}
            onJumpToScanner={() => setActiveTab('scanner')}
          />
        )}

        {/* TAB 1: Main Scanner Workspace */}
        {activeTab === 'scanner' && (
          <>
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#080A0F]">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('single');
                      setErrorMsg(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      mode === 'single'
                        ? 'bg-white dark:bg-[#141923] text-zinc-950 dark:text-white border border-zinc-200/80 dark:border-white/[0.08]'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Globe className="h-3.5 w-3.5 shrink-0" />
                    <span>Single URL</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('batch');
                      setErrorMsg(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      mode === 'batch'
                        ? 'bg-white dark:bg-[#141923] text-zinc-950 dark:text-white border border-zinc-200/80 dark:border-white/[0.08]'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5 shrink-0" />
                    <span>Batch (up to {MAX_BATCH_URLS})</span>
                  </button>
                </div>

                <span className="hidden sm:inline text-xs text-zinc-500 dark:text-zinc-400">
                  Keys: <kbd className="font-mono text-zinc-700 dark:text-zinc-300">/</kbd> search ·{' '}
                  <kbd className="font-mono text-zinc-700 dark:text-zinc-300">1–7</kbd> tabs ·{' '}
                  <kbd className="font-mono text-zinc-700 dark:text-zinc-300">Shift+B</kbd> batch ·{' '}
                  <kbd className="font-mono text-zinc-700 dark:text-zinc-300">Esc</kbd> stop
                </span>
              </div>

              {mode === 'single' ? (
                <div className="space-y-2">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const cleaned = cleanPastedUrl(singleInput);
                      if (cleaned && cleaned !== singleInput) {
                        setSingleInput(cleaned);
                      }
                      void runSingleCheck(cleaned, false);
                    }}
                    className="flex flex-col sm:flex-row gap-2.5"
                  >
                    <div className="relative flex-1 min-w-0">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                      <input
                        ref={singleInputRef}
                        type="text"
                        value={singleInput}
                        onChange={(e) => setSingleInput(e.target.value)}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData('text');
                          const cleaned = cleanPastedUrl(pasted);
                          if (cleaned && cleaned !== pasted.trim()) {
                            e.preventDefault();
                            setSingleInput(cleaned);
                          }
                        }}
                        placeholder="Enter or paste any website (e.g. poki.com, youtube.com, now.gg)"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label="Website URL to check for Lightspeed blocks"
                        className="w-full h-10 pl-9 pr-9 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-sm text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                      />
                      {singleInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setSingleInput('');
                            setErrorMsg(null);
                            singleInputRef.current?.focus();
                          }}
                          aria-label="Clear URL"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {checking ? (
                      <button
                        type="button"
                        onClick={stopActiveCheck}
                        className="h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Square className="h-3.5 w-3.5 fill-current shrink-0" />
                        <span>Stop Check</span>
                      </button>
                    ) : (
                      <button
                        type="submit"
                        className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>Check Website</span>
                      </button>
                    )}
                  </form>

                  {/* Domain Typo Auto-Fix Helper */}
                  {typoSuggestion && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2 text-xs">
                      <span className="text-amber-800 dark:text-amber-300">
                        {typoSuggestion.reason}:{' '}
                        <span className="font-mono font-semibold">
                          {typoSuggestion.suggestion}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSingleInput(typoSuggestion.suggestion);
                          void runSingleCheck(typoSuggestion.suggestion, false);
                        }}
                        className="font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Fix & Check
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="lightspeed-batch-textarea"
                      className="text-xs font-medium text-zinc-600 dark:text-zinc-400"
                    >
                      Paste up to {MAX_BATCH_URLS} websites (one per line, comma-separated, or import a file)
                    </label>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".txt,.csv,text/plain,text/csv"
                        onChange={handleImportFile}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5 shrink-0" />
                        <span>Import .txt/.csv</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setBatchInput(
                            parseBatchDomainsFromText(batchInput, MAX_BATCH_URLS).join('\n'),
                          )
                        }
                        className="font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                      >
                        Clean & Dedupe
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const sorted = parseBatchDomainsFromText(
                            batchInput,
                            MAX_BATCH_URLS,
                          ).sort((a, b) => a.localeCompare(b));
                          setBatchInput(sorted.join('\n'));
                        }}
                        className="font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                      >
                        Sort A–Z
                      </button>
                      <span
                        className={`font-mono tabular-nums ${
                          batchUrlsParsed.length > MAX_BATCH_URLS
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {batchUrlsParsed.length}/{MAX_BATCH_URLS} URLs
                      </span>
                    </div>
                  </div>

                  {/* Quick Sample Pack Loader */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-zinc-500 dark:text-zinc-400">Load pack:</span>
                    {QUICK_PRESET_PACKS.map((pack) => (
                      <button
                        key={pack.id}
                        type="button"
                        onClick={() => setBatchInput(pack.domains.join('\n'))}
                        className="px-2 py-0.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-300 hover:border-blue-500/40 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                      >
                        {pack.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    id="lightspeed-batch-textarea"
                    rows={5}
                    value={batchInput}
                    onChange={(e) => setBatchInput(e.target.value)}
                    placeholder={'poki.com\nyoutube.com\nkhanacademy.org\ndiscord.com'}
                    spellCheck={false}
                    className="w-full p-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-sm text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono resize-y"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      Checks up to {MAX_BATCH_URLS} domains concurrently (8-worker queue) with automatic URL cleanup.
                    </span>
                    <div className="flex items-center gap-2">
                      {batchInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setBatchInput('');
                            setBatchErrors([]);
                            setErrorMsg(null);
                          }}
                          className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.05] cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                      {checking ? (
                        <button
                          type="button"
                          onClick={stopActiveCheck}
                          className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                        >
                          <Square className="h-3 w-3 fill-current shrink-0" />
                          <span>Stop Batch</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={batchUrlsParsed.length === 0}
                          onClick={() => void runBatchCheck()}
                          className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                        >
                          <Layers className="h-3.5 w-3.5 shrink-0" />
                          <span>Check {batchUrlsParsed.length || ''} Websites</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Custom Quick-Test Presets */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-100 dark:border-white/[0.05]">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mr-1">
                  Quick check:
                </span>
                {quickPresets.map((domain) => (
                  <button
                    key={domain}
                    type="button"
                    disabled={checking}
                    onClick={() => handleQuickTest(domain)}
                    className="px-2 py-1 rounded-md border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50 dark:bg-white/[0.02] hover:border-blue-500/50 hover:text-blue-600 dark:hover:text-blue-400 text-xs font-mono text-zinc-700 dark:text-zinc-300 transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {domain}
                  </button>
                ))}
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/[0.07] px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-500" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {batchErrors.length > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 space-y-1 text-xs text-amber-800 dark:text-amber-300">
                  <div className="font-semibold">Some entries were skipped:</div>
                  {batchErrors.map((err, idx) => (
                    <div key={`${err.input}-${idx}`} className="font-mono">
                      {err.input}: {err.error}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Latest Batch Results Selector + Summary Counts + Bulk Pin Controls */}
            {adjustedBatchReports.length > 1 && (
              <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                      Latest Batch Results ({adjustedBatchReports.length})
                    </h2>
                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {batchSummaryCounts.allowed} allowed
                    </span>
                    <span className="text-zinc-400">·</span>
                    <span className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
                      {batchSummaryCounts.blocked} blocked
                    </span>
                    <span className="text-zinc-400">·</span>
                    <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {batchSummaryCounts.flagged} flagged
                    </span>
                    {batchSummaryCounts.offline > 0 && (
                      <>
                        <span className="text-zinc-400">·</span>
                        <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          {batchSummaryCounts.offline} offline
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    {batchSummaryCounts.allowed > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handlePinReportsToWatchlist(
                            adjustedBatchReports.filter(
                              (r) => r.verdict === 'likely_allowed',
                            ),
                            'General',
                          )
                        }
                        className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        <Pin className="h-3.5 w-3.5" />
                        <span>Pin Working ({batchSummaryCounts.allowed})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        handlePinReportsToWatchlist(lastBatchReports, 'General')
                      }
                      className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <Pin className="h-3.5 w-3.5" />
                      <span>Pin All</span>
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {adjustedBatchReports.map((item, idx) => {
                    const rawItem = lastBatchReports[idx] ?? item;
                    const isSelected = activeReport?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setRawActiveReport(rawItem)}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-blue-500 bg-blue-500/[0.06] dark:bg-blue-500/[0.12]'
                            : 'border-zinc-200/80 dark:border-white/[0.07] hover:border-zinc-300 dark:hover:border-white/[0.16]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold font-mono text-zinc-900 dark:text-zinc-100 truncate">
                            {item.hostname}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {item.server.lightspeedCategory}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${getVerdictTextClass(item.verdict)}`}
                        >
                          {getVerdictShortLabel(item.verdict)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Active Diagnostic Report Inspector */}
            {activeReport && activeMeta ? (
              <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] overflow-hidden">
                {/* Verdict Header */}
                <div
                  className={`px-4 sm:px-5 py-4 border-b border-zinc-200/80 dark:border-white/[0.07] ${activeMeta.surfaceClass}`}
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`mt-0.5 p-2 rounded-lg border ${activeMeta.borderClass} bg-white/80 dark:bg-[#0B0E14] shrink-0`}
                        >
                          <ActiveVerdictIcon className={`h-5 w-5 ${activeMeta.textClass}`} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <h2
                              className={`text-base font-bold tracking-tight ${activeMeta.textClass}`}
                            >
                              {activeReport.verdictLabel}
                            </h2>
                            <span aria-hidden="true" className="text-zinc-400">
                              ·
                            </span>
                            <span className="text-xs font-mono text-zinc-700 dark:text-zinc-200 truncate">
                              {activeReport.hostname}
                            </span>
                            <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                              · {formatTimeAgo(activeReport.checkedAt)}
                              {activeReport.server.cached ? ' · cached' : ''}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
                            {activeReport.verdictSummary}
                          </p>
                          {activeReport.server.pageTitle && (
                            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                              Page title:{' '}
                              <span className="text-zinc-700 dark:text-zinc-300">
                                {activeReport.server.pageTitle}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>

                      {isSafeHttpUrl(activeReport.normalizedUrl) && (
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenSafeUrl(
                              activeReport.normalizedUrl,
                              activeReport.server.pageTitle || activeReport.hostname,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 text-xs font-semibold transition-opacity whitespace-nowrap self-start shrink-0 cursor-pointer"
                        >
                          <Compass className="h-3.5 w-3.5 shrink-0" />
                          <span>Open in adamx Browser</span>
                        </button>
                      )}
                    </div>

                    {/* Clean Secondary Action Row */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-200/60 dark:border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => handleToggleStar(activeReport.hostname)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                          isActiveStarred
                            ? 'border-amber-500/40 bg-amber-500/[0.1] text-amber-700 dark:text-amber-300'
                            : 'border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] text-zinc-700 dark:text-zinc-200 hover:border-amber-500/40'
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActiveStarred ? 'fill-current' : ''
                          }`}
                        />
                        <span>{isActiveStarred ? 'Starred' : 'Star'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleTogglePin(
                            activeReport.hostname,
                            rawActiveReport ?? activeReport,
                          )
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                          isActivePinned
                            ? 'border-blue-500/40 bg-blue-500/[0.08] text-blue-700 dark:text-blue-300'
                            : 'border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] text-zinc-700 dark:text-zinc-200 hover:border-zinc-300 dark:hover:border-white/[0.22]'
                        }`}
                      >
                        {isActivePinned ? (
                          <BookmarkCheck className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Pin className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{isActivePinned ? 'Pinned' : 'Pin'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={checking}
                        onClick={() => void runSingleCheck(activeReport.normalizedUrl, true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] hover:border-zinc-300 dark:hover:border-white/[0.22] text-xs font-medium text-zinc-700 dark:text-zinc-200 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 shrink-0 ${
                            recheckingHost === activeReport.normalizedUrl ? 'animate-spin' : ''
                          }`}
                        />
                        <span>Re-check</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setAuditSeedDomain(activeReport.hostname);
                          setActiveTab('audit');
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] hover:border-blue-500/40 text-xs font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap cursor-pointer"
                      >
                        <Microscope className="h-3.5 w-3.5 shrink-0" />
                        <span>Deep Audit</span>
                      </button>

                      <button
                        type="button"
                        disabled={subdomainScanning !== null}
                        onClick={() =>
                          void handleRunSubdomainScan(activeReport.hostname, 'standard')
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] hover:border-blue-500/40 text-xs font-medium text-zinc-700 dark:text-zinc-200 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {subdomainScanning === 'standard' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Network className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>Subdomains (6)</span>
                      </button>

                      <button
                        type="button"
                        disabled={subdomainScanning !== null}
                        onClick={() =>
                          void handleRunSubdomainScan(activeReport.hostname, 'extended')
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] hover:border-blue-500/40 text-xs font-medium text-zinc-700 dark:text-zinc-200 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {subdomainScanning === 'extended' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Network className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>Subdomains (16)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setCompareSeedLeft(activeReport.hostname);
                          setActiveTab('compare');
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] hover:border-blue-500/40 text-xs font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap cursor-pointer"
                      >
                        <GitCompareArrows className="h-3.5 w-3.5 shrink-0" />
                        <span>Compare</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleAddOverride(
                            activeReport.hostname,
                            'allow',
                            'Quick allow from Scanner',
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] hover:border-emerald-500/50 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap cursor-pointer"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>Allow Rule</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleAddOverride(
                            activeReport.hostname,
                            'block',
                            'Quick block from Scanner',
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] hover:border-rose-500/50 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap cursor-pointer"
                      >
                        <ShieldOff className="h-3.5 w-3.5 shrink-0" />
                        <span>Block Rule</span>
                      </button>

                      {activeReport.verdict !== 'likely_allowed' && (
                        <button
                          type="button"
                          onClick={() => {
                            setEmailSeed({
                              domain: activeReport.hostname,
                              category: activeReport.server.lightspeedCategory,
                            });
                            setActiveTab('tools');
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] hover:border-blue-500/40 text-xs font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap cursor-pointer"
                        >
                          <Mail className="h-3.5 w-3.5 shrink-0" />
                          <span>Unblock Email</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleCopyAction(activeReport, 'text')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] text-xs font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap cursor-pointer"
                      >
                        {copiedMode === 'text' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedMode === 'text' ? 'Copied' : 'Text'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyAction(activeReport, 'markdown')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] text-xs font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap cursor-pointer"
                      >
                        {copiedMode === 'markdown' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <FileCode2 className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedMode === 'markdown' ? 'MD Copied' : 'MD'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyAction(activeReport, 'json')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] text-xs font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap cursor-pointer"
                      >
                        {copiedMode === 'json' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Braces className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedMode === 'json' ? 'JSON Copied' : 'JSON'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyAction(activeReport, 'curl')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] text-xs font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap cursor-pointer"
                      >
                        {copiedMode === 'curl' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Terminal className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedMode === 'curl' ? 'cURL Copied' : 'cURL'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyAction(activeReport, 'url')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] text-xs font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap cursor-pointer"
                      >
                        {copiedMode === 'url' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Link2 className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedMode === 'url' ? 'URL Copied' : 'URL'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* 4-Column Core Diagnostic Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200/80 dark:divide-white/[0.07] border-b border-zinc-200/80 dark:border-white/[0.07]">
                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                      <Laptop className="h-3.5 w-3.5 shrink-0" />
                      <span>Your Device</span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`text-sm font-bold ${
                          activeReport.clientProbe.status === 'reachable'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : activeReport.clientProbe.status === 'skipped'
                              ? 'text-zinc-500'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {activeReport.clientProbe.status === 'reachable'
                          ? 'Reachable'
                          : activeReport.clientProbe.status === 'timeout'
                            ? 'Timed Out'
                            : activeReport.clientProbe.status === 'skipped'
                              ? 'Skipped'
                              : 'Blocked'}
                      </span>
                      {activeReport.clientProbe.latencyMs > 0 && (
                        <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          {activeReport.clientProbe.latencyMs} ms
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {activeReport.clientProbe.status === 'reachable'
                        ? 'Direct browser connection succeeded from this device.'
                        : 'Direct connection failed from this device/network.'}
                    </p>
                  </div>

                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                      <Server className="h-3.5 w-3.5 shrink-0" />
                      <span>Public Server</span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`text-sm font-bold ${
                          activeReport.server.httpOk
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {activeReport.server.httpOk
                          ? `HTTP ${activeReport.server.statusCode}`
                          : activeReport.server.dnsOk
                            ? activeReport.server.statusCode
                              ? `HTTP ${activeReport.server.statusCode}`
                              : 'No Response'
                            : 'DNS Failed'}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {activeReport.server.latencyMs} ms
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {activeReport.server.tlsValid ? 'HTTPS active' : 'HTTP only'}
                      {activeReport.server.serverProvider
                        ? ` · ${activeReport.server.serverProvider}`
                        : ''}
                    </p>
                  </div>

                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                      <span>Lightspeed Category</span>
                    </div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      {activeReport.server.lightspeedCategory}
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {activeReport.server.lightspeedPolicyNote}
                    </p>
                  </div>

                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                      <Compass className="h-3.5 w-3.5 shrink-0" />
                      <span>adamx Browser</span>
                    </div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      {activeReport.verdict === 'blocked_by_lightspeed' ||
                      activeReport.server.proxyRecommended
                        ? 'Proxy Recommended'
                        : 'Direct Access OK'}
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {activeReport.server.framePolicy ||
                        (activeReport.server.iframeBlocked
                          ? 'Site restricts embeds — adamx Browser routes it via proxy.'
                          : 'Can be opened cleanly in adamx Browser.')}
                    </p>
                  </div>
                </div>

                {/* Inline Personal Note + Domain Tags Row */}
                <div className="px-4 sm:px-5 py-2.5 border-b border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#0D1017] grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2 flex items-center gap-2">
                    <StickyNote className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                    <input
                      type="text"
                      value={domainNotes[activeReport.hostname.toLowerCase()] || ''}
                      onChange={(e) =>
                        handleUpdateDomainNote(activeReport.hostname, e.target.value)
                      }
                      placeholder={`Note for ${activeReport.hostname} (e.g. "Works in library, blocked in room 204")`}
                      className="flex-1 bg-transparent text-xs text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2 md:border-l md:border-zinc-200/70 md:dark:border-white/[0.07] md:pl-3">
                    <Tag className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                    <input
                      type="text"
                      value={domainTags[activeReport.hostname.toLowerCase()] || ''}
                      onChange={(e) =>
                        handleUpdateDomainTag(activeReport.hostname, e.target.value)
                      }
                      placeholder="Tags (e.g. math, mirror, AP)"
                      className="flex-1 bg-transparent text-xs font-mono text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Subdomain Scan Results Strip (6-Host or 16-Host) */}
                {(subdomainResult || subdomainError) && (
                  <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#0D1017] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Active Subdomains for{' '}
                        {subdomainResult?.baseDomain || activeReport.hostname}
                      </span>
                      {subdomainResult && (
                        <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          {subdomainResult.foundCount} active of{' '}
                          {subdomainResult.scannedCount} checked
                        </span>
                      )}
                    </div>
                    {subdomainError ? (
                      <div className="text-xs text-rose-600 dark:text-rose-400">
                        {subdomainError}
                      </div>
                    ) : subdomainResult && subdomainResult.reports.length === 0 ? (
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        No alternate public subdomains responded for this domain.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {subdomainResult?.reports.map((rawSub) => {
                          const sub = applyPolicyAndOverridesToReport(
                            rawSub,
                            policyProfile,
                            overrides,
                          );
                          return (
                            <div
                              key={sub.hostname}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50/70 dark:bg-[#0A0D13] text-xs"
                            >
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setRawActiveReport(rawSub)}
                                  className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 hover:text-blue-600 dark:hover:text-blue-400 truncate block cursor-pointer"
                                >
                                  {sub.hostname}
                                </button>
                                <span
                                  className={`text-[11px] font-semibold ${getVerdictTextClass(sub.verdict)}`}
                                >
                                  {getVerdictShortLabel(sub.verdict)} ·{' '}
                                  {sub.server.latencyMs}ms
                                </span>
                              </div>
                              {isSafeHttpUrl(sub.normalizedUrl) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenSafeUrl(sub.normalizedUrl, sub.hostname)
                                  }
                                  className="p-1 text-zinc-500 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer shrink-0"
                                >
                                  <Compass className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Unblocked Alternative Finder */}
                {activeReport.server.suggestedAlternatives &&
                  activeReport.server.suggestedAlternatives.length > 0 &&
                  activeReport.verdict !== 'likely_allowed' && (
                    <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#0D1017] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          Suggested Alternatives to Try
                        </span>
                        <span className="text-xs text-zinc-500 dark:text-zinc-400">
                          Click Check to live-test on your network
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {activeReport.server.suggestedAlternatives.map((alt) => (
                          <div
                            key={alt.domain}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50/70 dark:bg-[#0A0D13]"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                {alt.label}
                              </div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                {alt.note}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={checking}
                                onClick={() => handleQuickTest(alt.domain)}
                                className="px-2 py-1 rounded-md border border-zinc-200 dark:border-white/[0.1] text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-500/[0.08] cursor-pointer"
                              >
                                Check
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenSafeUrl(`https://${alt.domain}`, alt.label)
                                }
                                title={`Open ${alt.label} in adamx Browser`}
                                className="p-1 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                              >
                                <Compass className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {/* Evidence Details + Deep Trace & Security Header Auditor */}
                <div className="px-4 sm:px-5 py-3.5 bg-zinc-50/70 dark:bg-[#0A0D13] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      Check Details & Evidence
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeepTraceOpen((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <span>
                        {deepTraceOpen
                          ? 'Hide Deep Trace & Security Headers'
                          : 'Inspect Redirects & Security Headers'}
                      </span>
                      {deepTraceOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <ul className="space-y-1.5">
                    {activeReport.reasons.map((reason, idx) => (
                      <li
                        key={`${idx}-${reason.slice(0, 24)}`}
                        className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500 shrink-0 mt-0.5" />
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>

                  {deepTraceOpen && (
                    <div className="pt-3 border-t border-zinc-200/80 dark:border-white/[0.07] space-y-3.5">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                          <div className="text-zinc-500 dark:text-zinc-400">Public DNS</div>
                          <div className="mt-0.5 font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                            {activeReport.server.dnsOk
                              ? `${activeReport.server.dnsRecordCount ?? 1} record${(activeReport.server.dnsRecordCount ?? 1) > 1 ? 's' : ''} (${activeReport.server.ipFamilies?.join('/') || 'IPv4'})`
                              : 'Unresolved'}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500 dark:text-zinc-400">
                            Edge / Server
                          </div>
                          <div className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100 truncate">
                            {activeReport.server.serverProvider || 'Standard'}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500 dark:text-zinc-400">
                            Content-Type
                          </div>
                          <div className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100 truncate">
                            {activeReport.server.contentType || 'unknown'}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500 dark:text-zinc-400">
                            Frame Policy
                          </div>
                          <div className="mt-0.5 text-zinc-900 dark:text-zinc-100 truncate">
                            {activeReport.server.framePolicy || 'Allowed'}
                          </div>
                        </div>
                      </div>

                      {activeReport.server.securityHeaders && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-zinc-200/60 dark:border-white/[0.05]">
                          <div>
                            <div className="text-zinc-500 dark:text-zinc-400">HSTS</div>
                            <div className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100">
                              {activeReport.server.securityHeaders.hsts
                                ? 'Enabled'
                                : 'Not set'}
                            </div>
                          </div>
                          <div>
                            <div className="text-zinc-500 dark:text-zinc-400">
                              CSP Header
                            </div>
                            <div className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100">
                              {activeReport.server.securityHeaders.cspPresent
                                ? 'Present'
                                : 'Not set'}
                            </div>
                          </div>
                          <div>
                            <div className="text-zinc-500 dark:text-zinc-400">
                              NoSniff
                            </div>
                            <div className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100">
                              {activeReport.server.securityHeaders.xContentTypeOptions
                                ? 'Enabled'
                                : 'Not set'}
                            </div>
                          </div>
                          <div>
                            <div className="text-zinc-500 dark:text-zinc-400">
                              Referrer Policy
                            </div>
                            <div className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100 truncate">
                              {activeReport.server.securityHeaders.referrerPolicy ||
                                'Default'}
                            </div>
                          </div>
                        </div>
                      )}

                      {activeReport.server.redirectChain &&
                        activeReport.server.redirectChain.length > 0 && (
                          <div className="space-y-1.5 pt-2 border-t border-zinc-200/60 dark:border-white/[0.05]">
                            <div className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                              Request Hop Trace ({activeReport.server.redirectChain.length})
                            </div>
                            <ol className="space-y-1 font-mono text-xs">
                              {activeReport.server.redirectChain.map((hop, idx) => (
                                <li
                                  key={`${hop.url}-${idx}`}
                                  className="flex items-center gap-2 text-zinc-700 dark:text-zinc-300"
                                >
                                  <span className="tabular-nums text-zinc-400 w-5">
                                    {idx + 1}.
                                  </span>
                                  <span className="tabular-nums font-semibold text-zinc-900 dark:text-zinc-100 w-9">
                                    {hop.status}
                                  </span>
                                  <span className="truncate">{hop.url}</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}
                    </div>
                  )}
                </div>
              </section>
            ) : (
              <section className="rounded-xl border border-dashed border-zinc-300 dark:border-white/[0.12] bg-white/60 dark:bg-[#0D1017]/60 p-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <Laptop className="h-4 w-4 text-blue-500 shrink-0" />
                      <span>1. Live Device Probe</span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      Tests whether your own Chromebook or browser can connect directly, catching active Lightspeed Filter Agent and school DNS blocks.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <Server className="h-4 w-4 text-emerald-500 shrink-0" />
                      <span>2. Deep Audit, DNS & TLS</span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      Inspect DNS records, live TLS certificates, A+–F security grades, RDAP domain age, 16 subdomains, subpage paths, and latency jitter.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <Sparkles className="h-4 w-4 text-amber-500 shrink-0" />
                      <span>3. 260 Diagnostic Features</span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      130 Main + 130 Normal tools across 7 tabs: 50-URL batch scans, 16-category network tests, 3-way compare, wildcard rules, and P50/P90/P99 analytics.
                    </p>
                  </div>
                </div>
              </section>
            )}
          </>
        )}

        {/* Recent Check History (up to 250), Starred Filter, Exports & Safe Clear */}
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-200/80 dark:border-white/[0.07] space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'All', count: historyCounts.all },
                    { id: 'blocked', label: 'Blocked', count: historyCounts.blocked },
                    {
                      id: 'likely_blocked',
                      label: 'Flagged',
                      count: historyCounts.likely_blocked,
                    },
                    { id: 'allowed', label: 'Allowed', count: historyCounts.allowed },
                    { id: 'offline', label: 'Offline', count: historyCounts.offline },
                    { id: 'starred', label: 'Starred', count: historyCounts.starred },
                  ] as const
                ).map((tab) => {
                  const active = historyFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHistoryFilter(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className="font-mono tabular-nums opacity-75">
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-none sm:w-44">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Filter domain, note, tag…"
                    aria-label="Filter recent Lightspeed checks"
                    className="w-full h-8 pl-8 pr-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-blue-500"
                  />
                </div>

                {uniqueHistoryCategories.length > 0 && (
                  <select
                    aria-label="Filter by Lightspeed category"
                    value={historyCategoryFilter}
                    onChange={(e) => setHistoryCategoryFilter(e.target.value)}
                    className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-700 dark:text-zinc-200 focus:outline-none focus:border-blue-500 cursor-pointer max-w-[160px]"
                  >
                    <option value="all">All Categories</option>
                    {uniqueHistoryCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                )}

                <div className="relative inline-flex items-center">
                  <ArrowUpDown className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-zinc-400" />
                  <select
                    aria-label="Sort check history"
                    value={historySort}
                    onChange={(e) => setHistorySort(e.target.value as HistorySortKey)}
                    className="h-8 pl-7 pr-6 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-700 dark:text-zinc-200 focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    <option value="newest">Newest</option>
                    <option value="fastest">Fastest</option>
                    <option value="slowest">Slowest</option>
                    <option value="risk">Highest Risk</option>
                    <option value="domain">Domain A–Z</option>
                  </select>
                </div>

                {hasActiveHistoryFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryFilter('all');
                      setHistoryCategoryFilter('all');
                      setHistorySearch('');
                    }}
                    title="Reset history filters"
                    className="h-8 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:border-blue-500/40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    <span>Reset</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleToggleDensity}
                  title={
                    compactDensity
                      ? 'Switch to comfortable rows'
                      : 'Switch to compact rows'
                  }
                  className={`h-8 px-2 rounded-md border text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                    compactDensity
                      ? 'border-blue-500/40 bg-blue-500/[0.08] text-blue-700 dark:text-blue-300'
                      : 'border-zinc-200 dark:border-white/[0.1] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <Rows3 className="h-3.5 w-3.5 shrink-0" />
                </button>

                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    title="Clear all recent check history"
                    className={`h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer shrink-0 ${
                      confirmClearHistory
                        ? 'border-rose-500 bg-rose-600 text-white'
                        : 'border-zinc-200 dark:border-white/[0.1] text-zinc-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/40'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    {confirmClearHistory && <span>Confirm Clear</span>}
                  </button>
                )}
              </div>
            </div>

            {/* Multi-Format Export Bar */}
            {filteredAndSortedHistory.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-white/[0.05] text-xs">
                <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  Showing {filteredAndSortedHistory.length} of {history.length} saved checks
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="h-7 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] font-medium text-zinc-600 dark:text-zinc-300 hover:border-blue-500/40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-3 w-3 shrink-0" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTsv}
                    className="h-7 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] font-medium text-zinc-600 dark:text-zinc-300 hover:border-blue-500/40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-3 w-3 shrink-0" />
                    <span>TSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="h-7 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] font-medium text-zinc-600 dark:text-zinc-300 hover:border-blue-500/40 whitespace-nowrap cursor-pointer"
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyMarkdownTable()}
                    className="h-7 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] font-medium text-zinc-600 dark:text-zinc-300 hover:border-blue-500/40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    {copiedMode === 'mdtable' ? (
                      <Check className="h-3 w-3 text-emerald-500 shrink-0" />
                    ) : (
                      <Table2 className="h-3 w-3 shrink-0" />
                    )}
                    <span>{copiedMode === 'mdtable' ? 'MD Copied' : 'MD Table'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportFilteredDomainsTxt('allowed')}
                    className="h-7 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] font-medium text-emerald-700 dark:text-emerald-400 hover:border-emerald-500/40 whitespace-nowrap cursor-pointer"
                  >
                    Allowed .txt
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportFilteredDomainsTxt('blocked')}
                    className="h-7 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] font-medium text-rose-700 dark:text-rose-400 hover:border-rose-500/40 whitespace-nowrap cursor-pointer"
                  >
                    Blocked .txt
                  </button>
                </div>
              </div>
            )}
          </div>

          {filteredAndSortedHistory.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {history.length === 0
                ? 'No websites checked yet. Enter a URL above or pick a quick-check site to see Lightspeed status.'
                : 'No recent checks match that filter.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200/80 dark:border-white/[0.07] text-xs font-semibold text-zinc-500 dark:text-zinc-400 bg-zinc-50/70 dark:bg-[#0A0D13]">
                    <th className="py-2.5 pl-4 sm:pl-5 pr-3">Website</th>
                    <th className="py-2.5 px-3">Verdict</th>
                    <th className="py-2.5 px-3 hidden sm:table-cell">Category</th>
                    <th className="py-2.5 px-3 hidden md:table-cell text-right">
                      Device / Server
                    </th>
                    <th className="py-2.5 pl-3 pr-4 sm:pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-white/[0.05]">
                  {filteredAndSortedHistory.map((item) => {
                    const hostLower = item.hostname.toLowerCase();
                    const isSelected = activeReport?.id === item.id;
                    const isPinned = pinnedDomainSet.has(hostLower);
                    const isStarred = starredDomainSet.has(hostLower);
                    const note = domainNotes[hostLower];
                    const tag = domainTags[hostLower];
                    const rowPad = compactDensity ? 'py-1.5' : 'py-2.5';
                    return (
                      <tr
                        key={item.id}
                        onClick={() => {
                          const raw = history.find((h) => h.id === item.id) ?? item;
                          setRawActiveReport(raw);
                          setSubdomainResult(null);
                          setActiveTab('scanner');
                        }}
                        className={`transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-500/[0.05] dark:bg-blue-500/[0.09]'
                            : 'hover:bg-zinc-50 dark:hover:bg-white/[0.025]'
                        }`}
                      >
                        <td className={`${rowPad} pl-4 sm:pl-5 pr-3 max-w-[280px]`}>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-semibold font-mono text-zinc-900 dark:text-zinc-100 truncate">
                              {item.hostname}
                            </span>
                            {tag && (
                              <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400 truncate shrink-0">
                                #{tag}
                              </span>
                            )}
                          </div>
                          {!compactDensity && (note || item.server.pageTitle) && (
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                              {note ? `Note: ${note}` : item.server.pageTitle}
                            </div>
                          )}
                        </td>
                        <td className={`${rowPad} px-3 whitespace-nowrap`}>
                          <span
                            className={`text-xs font-semibold ${getVerdictTextClass(item.verdict)}`}
                          >
                            {getVerdictShortLabel(item.verdict)}
                          </span>
                        </td>
                        <td
                          className={`${rowPad} px-3 hidden sm:table-cell text-xs text-zinc-600 dark:text-zinc-300 whitespace-nowrap`}
                        >
                          {item.server.lightspeedCategory}
                        </td>
                        <td
                          className={`${rowPad} px-3 hidden md:table-cell text-right text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap`}
                        >
                          {item.clientProbe.status === 'reachable'
                            ? `${item.clientProbe.latencyMs}ms`
                            : 'blocked'}{' '}
                          / {item.server.latencyMs}ms
                        </td>
                        <td
                          className={`${rowPad} pl-3 pr-4 sm:pr-5 text-right whitespace-nowrap`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleToggleStar(item.hostname)}
                              title={isStarred ? 'Unstar domain' : 'Star domain'}
                              className={`p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer ${
                                isStarred
                                  ? 'text-amber-500'
                                  : 'text-zinc-400 hover:text-amber-500'
                              }`}
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${isStarred ? 'fill-current' : ''}`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePin(item.hostname, item)}
                              title={isPinned ? 'Unpin from Watchlist' : 'Pin to Watchlist'}
                              className={`p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer ${
                                isPinned
                                  ? 'text-blue-600 dark:text-blue-400'
                                  : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                              }`}
                            >
                              {isPinned ? (
                                <PinOff className="h-3.5 w-3.5" />
                              ) : (
                                <Pin className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAuditSeedDomain(item.hostname);
                                setActiveTab('audit');
                              }}
                              title="Run Deep Audit on domain"
                              className="p-1.5 rounded-md text-zinc-500 hover:text-blue-600 dark:text-zinc-400 dark:hover:text-blue-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              <Microscope className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={checking}
                              onClick={() => void runSingleCheck(item.normalizedUrl, true)}
                              title="Force re-check website"
                              className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                            {isSafeHttpUrl(item.normalizedUrl) && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenSafeUrl(
                                    item.normalizedUrl,
                                    item.server.pageTitle || item.hostname,
                                  )
                                }
                                title="Open in adamx Browser"
                                className="p-1.5 rounded-md text-zinc-500 hover:text-blue-600 dark:text-zinc-400 dark:hover:text-blue-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
                              >
                                <Compass className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveHistoryRow(item.id)}
                              title="Remove from history"
                              className="p-1.5 rounded-md text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
