import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Bell,
  BellOff,
  BookmarkCheck,
  Check,
  Clock,
  Compass,
  Copy,
  Gauge,
  GitCompareArrows,
  Globe,
  History,
  Loader2,
  PinOff,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Timer,
  Trophy,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  isSafeHttpUrl,
  runDohReachabilityTest,
  type BellScheduleConfig,
  type CombinedLightspeedReport,
  type DohTestResult,
  type LightspeedVerdict,
  type NetworkEnvironmentResult,
  type WatchlistChangeEvent,
  type WatchlistEntry,
  type WatchlistGroup,
} from '../../lib/lightspeedChecker';
import {
  LIGHTSPEED_MAIN_FEATURES,
  LIGHTSPEED_NORMAL_FEATURES,
  SCHOOL_FILTER_VENDORS,
  getSchoolHoursStatus,
  type FeatureGroupName,
  type LightspeedWorkspaceTab,
} from '../../lib/lightspeedFeatures';

export type LightspeedTabId = LightspeedWorkspaceTab;

export function getVerdictTextClass(verdict: LightspeedVerdict): string {
  switch (verdict) {
    case 'blocked_by_lightspeed':
      return 'text-rose-700 dark:text-rose-400';
    case 'likely_blocked':
      return 'text-amber-700 dark:text-amber-400';
    case 'district_dependent':
      return 'text-sky-700 dark:text-sky-400';
    case 'likely_allowed':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'site_offline':
    default:
      return 'text-zinc-600 dark:text-zinc-400';
  }
}

export function getVerdictShortLabel(verdict: LightspeedVerdict): string {
  switch (verdict) {
    case 'blocked_by_lightspeed':
      return 'Blocked';
    case 'likely_blocked':
      return 'Likely Blocked';
    case 'district_dependent':
      return 'Depends on School';
    case 'likely_allowed':
      return 'Allowed';
    case 'site_offline':
    default:
      return 'Offline';
  }
}

function playSoftAlertChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

/* ============================================================================
 * 1. Live Network Filter Test (4 / 8 / 16 Category Matrix, DoH Probe, Bell Schedule & Vendors)
 * ========================================================================== */
interface NetworkFingerprintPanelProps {
  testing: boolean;
  result: NetworkEnvironmentResult | null;
  error: string | null;
  bellSchedule: BellScheduleConfig;
  onUpdateBellSchedule: (cfg: BellScheduleConfig) => void;
  onRunTest: (mode: 'quick' | 'extended' | 'full16') => void;
  onInspectReport: (report: CombinedLightspeedReport) => void;
}

export function NetworkFingerprintPanel({
  testing,
  result,
  error,
  bellSchedule,
  onUpdateBellSchedule,
  onRunTest,
  onInspectReport,
}: NetworkFingerprintPanelProps) {
  const [dohTesting, setDohTesting] = useState(false);
  const [dohResult, setDohResult] = useState<DohTestResult | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const schoolHours = useMemo(
    () => getSchoolHoursStatus(new Date(), bellSchedule.start, bellSchedule.end),
    [bellSchedule.start, bellSchedule.end],
  );

  const browserNet = useMemo(() => {
    const nav = navigator as Navigator & {
      connection?: { effectiveType?: string; downlink?: number; rtt?: number };
    };
    return {
      online: navigator.onLine,
      effectiveType: nav.connection?.effectiveType || 'Standard',
      downlink: nav.connection?.downlink,
      rtt: nav.connection?.rtt,
    };
  }, []);

  const handleRunDoh = async () => {
    setDohTesting(true);
    const res = await runDohReachabilityTest();
    setDohTesting(false);
    setDohResult(res);
  };

  const handleCopyNetworkReport = async () => {
    if (!result) return;
    const text = [
      `Lightspeed Network Filter Test (${result.canaries.length} Categories)`,
      `Result: ${result.headline}`,
      `Summary: ${result.summary}`,
      '',
      ...result.canaries.map(
        (c) =>
          `- ${c.categoryLabel} (${c.domain}): ${c.report.clientProbe.status === 'reachable' ? `Reached (${c.report.clientProbe.latencyMs} ms)` : 'Blocked on device'}`,
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // Ignore
    }
  };

  const statusTone =
    result?.status === 'filtered_school'
      ? 'border-rose-500/35 bg-rose-500/[0.06] text-rose-700 dark:text-rose-400'
      : result?.status === 'partially_filtered'
        ? 'border-amber-500/35 bg-amber-500/[0.06] text-amber-700 dark:text-amber-400'
        : result?.status === 'unfiltered'
          ? 'border-emerald-500/35 bg-emerald-500/[0.06] text-emerald-700 dark:text-emerald-400'
          : 'border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-white/[0.02] text-zinc-700 dark:text-zinc-300';

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-zinc-950 dark:text-white">
              Live Network Filter Test (4 / 8 / 16 Category Matrix)
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-2xl">
              Probes benchmark categories directly from your browser right now to map whether Lightspeed Filter is active on your Chromebook or school Wi-Fi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={testing}
              onClick={() => onRunTest('quick')}
              className="h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <Radio className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>Quick 4-Site</span>
            </button>

            <button
              type="button"
              disabled={testing}
              onClick={() => onRunTest('extended')}
              className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1017] hover:border-blue-500/50 text-zinc-800 dark:text-zinc-200 disabled:opacity-60 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Gauge className="h-3.5 w-3.5 shrink-0 text-blue-500" />
              <span>Deep 8-Category</span>
            </button>

            <button
              type="button"
              disabled={testing}
              onClick={() => onRunTest('full16')}
              className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.12] bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 disabled:opacity-60 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span>Full 16-Matrix</span>
            </button>
          </div>
        </div>

        {/* Custom Bell Schedule + Browser Connection + DoH Probe */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50/70 dark:bg-[#0A0D13] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                <Clock className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                <span>{schoolHours.label}</span>
              </div>
              <button
                type="button"
                onClick={() => onUpdateBellSchedule({ start: '07:30', end: '15:30' })}
                className="text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            </div>
            <p className="text-zinc-600 dark:text-zinc-400">{schoolHours.detail}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-zinc-500 dark:text-zinc-400">Bell schedule:</span>
              <input
                type="time"
                aria-label="School start time"
                value={bellSchedule.start}
                onChange={(e) =>
                  onUpdateBellSchedule({ ...bellSchedule, start: e.target.value })
                }
                className="h-7 px-2 rounded border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1017] font-mono text-zinc-900 dark:text-zinc-100"
              />
              <span className="text-zinc-400">to</span>
              <input
                type="time"
                aria-label="School end time"
                value={bellSchedule.end}
                onChange={(e) =>
                  onUpdateBellSchedule({ ...bellSchedule, end: e.target.value })
                }
                className="h-7 px-2 rounded border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1017] font-mono text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="rounded-lg border border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50/70 dark:bg-[#0A0D13] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                Browser Link & DNS-over-HTTPS (DoH) Probe
              </span>
              <button
                type="button"
                disabled={dohTesting}
                onClick={() => void handleRunDoh()}
                className="h-7 px-2.5 rounded border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1017] text-zinc-800 dark:text-zinc-200 hover:border-blue-500/50 font-medium cursor-pointer"
              >
                {dohTesting ? 'Probing DoH…' : 'Test DoH'}
              </button>
            </div>
            <div className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
              Status: {browserNet.online ? 'Online' : 'Offline'} · Link: {browserNet.effectiveType}
              {browserNet.downlink ? ` · ~${browserNet.downlink} Mbps` : ''}
              {browserNet.rtt ? ` · RTT ${browserNet.rtt} ms` : ''}
            </div>
            {dohResult ? (
              <div className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                Cloudflare DoH:{' '}
                <span className={dohResult.cloudflareReachable ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  {dohResult.cloudflareReachable ? `Open (${dohResult.cloudflareLatencyMs}ms)` : 'Blocked'}
                </span>{' '}
                · Google DoH:{' '}
                <span className={dohResult.googleReachable ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  {dohResult.googleReachable ? `Open (${dohResult.googleLatencyMs}ms)` : 'Blocked'}
                </span>
              </div>
            ) : (
              <div className="text-zinc-500 dark:text-zinc-400">
                Click Test DoH to see whether your network blocks encrypted DNS resolvers.
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/[0.07] px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {result ? (
          <div className="space-y-4">
            <div className={`rounded-lg border p-4 space-y-1.5 ${statusTone}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold">
                  {result.status === 'filtered_school' ? (
                    <ShieldOff className="h-4 w-4 shrink-0" />
                  ) : result.status === 'partially_filtered' ? (
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                  ) : result.status === 'unfiltered' ? (
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                  ) : (
                    <WifiOff className="h-4 w-4 shrink-0" />
                  )}
                  <span>{result.headline}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {result.canaries.length} categories
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyNetworkReport()}
                    className="h-7 px-2.5 rounded border border-zinc-200/80 dark:border-white/[0.12] bg-white/80 dark:bg-[#0D1017] text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedReport ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedReport ? 'Copied' : 'Copy Audit'}</span>
                  </button>
                </div>
              </div>
              <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                {result.summary}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {result.canaries.map((canary) => {
                const reachable = canary.report.clientProbe.status === 'reachable';
                return (
                  <button
                    key={canary.domain}
                    type="button"
                    onClick={() => onInspectReport(canary.report)}
                    className="text-left rounded-lg border border-zinc-200/90 dark:border-white/[0.08] p-3.5 hover:border-blue-500/50 transition-colors space-y-2 cursor-pointer"
                  >
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {canary.categoryLabel}
                    </div>
                    <div className="text-sm font-bold font-mono text-zinc-900 dark:text-zinc-100 truncate">
                      {canary.domain}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-100 dark:border-white/[0.05] text-xs">
                      <span
                        className={`font-semibold ${
                          reachable
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {reachable ? 'Reached' : 'Blocked'}
                      </span>
                      <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {canary.report.clientProbe.latencyMs} ms
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-zinc-300 dark:border-white/[0.12] px-5 py-8 text-center space-y-2">
            <Wifi className="h-6 w-6 text-zinc-400 mx-auto" />
            <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
              Run <span className="font-semibold text-zinc-900 dark:text-zinc-200">Quick 4-Site</span>, <span className="font-semibold text-zinc-900 dark:text-zinc-200">Deep 8-Category</span>, or <span className="font-semibold text-zinc-900 dark:text-zinc-200">Full 16-Matrix</span> to map exactly which categories your current Wi-Fi blocks.
            </p>
          </div>
        )}
      </section>

      {/* School Filter Vendor Reference Guide */}
      <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
            School Web-Filter Vendor Identification Guide
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            How to tell Lightspeed Filter apart from GoGuardian, Securly, ContentKeeper, Cisco Umbrella, or Linewize.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50/70 dark:bg-[#0A0D13] border-b border-zinc-200/80 dark:border-white/[0.07] text-zinc-500 dark:text-zinc-400">
                <th className="py-2.5 pl-5 pr-3 font-semibold">Filter Vendor</th>
                <th className="py-2.5 px-3 font-semibold">Signature Hosts</th>
                <th className="py-2.5 pl-3 pr-5 font-semibold">How to Spot It</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-white/[0.05]">
              {SCHOOL_FILTER_VENDORS.map((v) => (
                <tr key={v.id}>
                  <td className="py-2.5 pl-5 pr-3 font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                    {v.name}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                    {v.blockHosts.join(', ')}
                  </td>
                  <td className="py-2.5 pl-3 pr-5 text-zinc-600 dark:text-zinc-300">
                    {v.howToIdentify}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/* ============================================================================
 * 2. Pinned Watchlist (Up to 50 Sites, Folders, Uptime %, Auto-Refresh & Change Log)
 * ========================================================================== */
const WATCHLIST_GROUPS: WatchlistGroup[] = [
  'General',
  'School',
  'Games',
  'Research',
  'Mirrors',
];

interface WatchlistMonitorPanelProps {
  watchlist: WatchlistEntry[];
  changeLog: WatchlistChangeEvent[];
  domainNotes: Record<string, string>;
  scanning: boolean;
  onAddDomain: (domain: string, group?: WatchlistGroup) => void;
  onBulkAddDomains: (domains: string[], group: WatchlistGroup) => void;
  onUpdateGroup: (domain: string, group: WatchlistGroup) => void;
  onRemoveDomain: (domain: string) => void;
  onClearChangeLog: () => void;
  onScanAll: () => void;
  onInspectReport: (report: CombinedLightspeedReport) => void;
  onOpenInBrowser: (url: string, title?: string) => void;
}

export function WatchlistMonitorPanel({
  watchlist,
  changeLog,
  domainNotes,
  scanning,
  onAddDomain,
  onBulkAddDomains,
  onUpdateGroup,
  onRemoveDomain,
  onClearChangeLog,
  onScanAll,
  onInspectReport,
  onOpenInBrowser,
}: WatchlistMonitorPanelProps) {
  const [newDomain, setNewDomain] = useState('');
  const [newGroup, setNewGroup] = useState<WatchlistGroup>('General');
  const [groupFilter, setGroupFilter] = useState<'all' | WatchlistGroup>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'changed' | 'blocked' | 'allowed'>('all');
  const [autoIntervalSec, setAutoIntervalSec] = useState<0 | 30 | 60 | 300 | 900>(0);
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const [soundAlert, setSoundAlert] = useState(false);
  const [showBulkAdd, setShowBulkAdd] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [copiedDomains, setCopiedDomains] = useState(false);

  const prevLogLenRef = useMemo(() => ({ count: changeLog.length }), []);
  useEffect(() => {
    if (soundAlert && changeLog.length > prevLogLenRef.count) {
      playSoftAlertChime();
    }
    prevLogLenRef.count = changeLog.length;
  }, [changeLog.length, soundAlert, prevLogLenRef]);

  useEffect(() => {
    if (autoIntervalSec === 0 || watchlist.length === 0) {
      setCountdownSec(0);
      return;
    }
    setCountdownSec(autoIntervalSec);
    const tick = window.setInterval(() => {
      setCountdownSec((prev) => {
        if (prev <= 1) {
          onScanAll();
          return autoIntervalSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(tick);
  }, [autoIntervalSec, watchlist.length, onScanAll]);

  const filteredWatchlist = useMemo(() => {
    return watchlist.filter((entry) => {
      const grp = entry.group || 'General';
      if (groupFilter !== 'all' && grp !== groupFilter) return false;
      if (statusFilter === 'changed') {
        return Boolean(
          entry.previousVerdict &&
            entry.lastVerdict &&
            entry.previousVerdict !== entry.lastVerdict,
        );
      }
      if (statusFilter === 'blocked') {
        return (
          entry.lastVerdict === 'blocked_by_lightspeed' ||
          entry.lastVerdict === 'likely_blocked'
        );
      }
      if (statusFilter === 'allowed') {
        return entry.lastVerdict === 'likely_allowed';
      }
      return true;
    });
  }, [watchlist, groupFilter, statusFilter]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newDomain.trim();
    if (!trimmed) return;
    onAddDomain(trimmed, newGroup);
    setNewDomain('');
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-zinc-950 dark:text-white">
              Pinned Watchlist, Folders & Auto-Refresh Monitor
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Pin up to 50 websites organized by folder, track pass rates, log status flips, and schedule automatic live scans.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSoundAlert((v) => !v)}
              title="Toggle alert chime on status change"
              className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                soundAlert
                  ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-blue-500/[0.06]'
                  : 'border-zinc-200 dark:border-white/[0.1] text-zinc-600 dark:text-zinc-400'
              }`}
            >
              {soundAlert ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
              <span>{soundAlert ? 'Chime On' : 'Muted'}</span>
            </button>

            <div className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs">
              <Timer className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
              <select
                aria-label="Watchlist auto-refresh interval"
                value={autoIntervalSec}
                onChange={(e) =>
                  setAutoIntervalSec(Number(e.target.value) as 0 | 30 | 60 | 300 | 900)
                }
                className="bg-transparent text-zinc-800 dark:text-zinc-200 focus:outline-none cursor-pointer"
              >
                <option value={0}>Auto-scan: Off</option>
                <option value={30}>Every 30s</option>
                <option value={60}>Every 1 min</option>
                <option value={300}>Every 5 min</option>
                <option value={900}>Every 15 min</option>
              </select>
              {autoIntervalSec > 0 && countdownSec > 0 && (
                <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400 pl-1">
                  {countdownSec}s
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={scanning || watchlist.length === 0}
              onClick={onScanAll}
              className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {scanning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span>Scanning {watchlist.length}…</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                  <span>Scan All ({watchlist.length}/50)</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Add Single / Bulk + Copy */}
        <form onSubmit={handleSubmit} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            placeholder="Pin a domain to monitor (e.g. poki.com, coolmathgames.com)"
            spellCheck={false}
            className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-blue-500"
          />
          <select
            aria-label="Folder for pinned site"
            value={newGroup}
            onChange={(e) => setNewGroup(e.target.value as WatchlistGroup)}
            className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer"
          >
            {WATCHLIST_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!newDomain.trim() || watchlist.length >= 50}
            className="h-9 px-3.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Pin Site</span>
          </button>
          <button
            type="button"
            onClick={() => setShowBulkAdd((v) => !v)}
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 cursor-pointer"
          >
            {showBulkAdd ? 'Close Bulk' : 'Bulk Add'}
          </button>
          {watchlist.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    watchlist.map((w) => w.domain).join('\n'),
                  );
                  setCopiedDomains(true);
                  window.setTimeout(() => setCopiedDomains(false), 2000);
                } catch {
                  // Ignore
                }
              }}
              className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedDomains ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              <span>Copy List</span>
            </button>
          )}
        </form>

        {showBulkAdd && (
          <div className="rounded-lg border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#0A0D13] p-3 space-y-2">
            <textarea
              rows={3}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder="Paste multiple domains separated by newlines or commas…"
              spellCheck={false}
              className="w-full p-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const list = bulkText
                    .split(/[\n,\s]+/)
                    .map((s) => s.trim())
                    .filter((s) => s.includes('.'));
                  if (list.length > 0) {
                    onBulkAddDomains(list, newGroup);
                    setBulkText('');
                    setShowBulkAdd(false);
                  }
                }}
                className="h-8 px-3 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Pin All to {newGroup}
              </button>
            </div>
          </div>
        )}

        {/* Group & Status Filters */}
        {watchlist.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1">
              {(['all', ...WATCHLIST_GROUPS] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroupFilter(g)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                    groupFilter === g
                      ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {g === 'all' ? 'All Folders' : g}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'changed', label: 'Changed' },
                  { id: 'blocked', label: 'Blocked' },
                  { id: 'allowed', label: 'Allowed' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                    statusFilter === f.id
                      ? 'bg-blue-600 text-white'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {filteredWatchlist.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-300 dark:border-white/[0.12] px-5 py-8 text-center space-y-1.5">
            <BookmarkCheck className="h-6 w-6 text-zinc-400 mx-auto" />
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {watchlist.length === 0
                ? 'No pinned websites yet. Pin any site above or click Pin on any check result.'
                : 'No pinned sites match your current folder/status filter.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] border border-zinc-200/80 dark:border-white/[0.07] rounded-lg overflow-hidden">
            {filteredWatchlist.map((entry) => {
              const changed =
                entry.previousVerdict &&
                entry.lastVerdict &&
                entry.previousVerdict !== entry.lastVerdict;
              const targetUrl =
                entry.lastReport?.normalizedUrl || `https://${entry.domain}`;
              const note = domainNotes[entry.domain.toLowerCase()];
              const scans = entry.scanCount ?? (entry.lastReport ? 1 : 0);
              const allowedScans =
                entry.allowedCount ??
                (entry.lastVerdict === 'likely_allowed' ? 1 : 0);
              const passPct = scans > 0 ? Math.round((allowedScans / scans) * 100) : null;

              return (
                <div
                  key={entry.domain}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 bg-white dark:bg-[#0D1017] hover:bg-zinc-50 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (entry.lastReport) onInspectReport(entry.lastReport);
                        }}
                        className="text-xs font-bold font-mono text-zinc-900 dark:text-zinc-100 hover:text-blue-600 dark:hover:text-blue-400 truncate cursor-pointer"
                      >
                        {entry.domain}
                      </button>
                      {entry.lastVerdict ? (
                        <span
                          className={`text-xs font-semibold ${getVerdictTextClass(entry.lastVerdict)}`}
                        >
                          {getVerdictShortLabel(entry.lastVerdict)}
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-400">Not scanned yet</span>
                      )}
                      {passPct !== null && (
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          {passPct}% allowed ({scans} scan{scans === 1 ? '' : 's'})
                        </span>
                      )}
                      {changed && entry.previousVerdict && entry.lastVerdict && (
                        <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                          Flipped: {getVerdictShortLabel(entry.previousVerdict)} →{' '}
                          {getVerdictShortLabel(entry.lastVerdict)}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums truncate">
                      {entry.lastReport
                        ? `${entry.lastReport.server.lightspeedCategory} · Server ${entry.lastReport.server.latencyMs} ms`
                        : 'Ready for first scan'}
                      {note ? ` · Note: ${note}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <select
                      aria-label={`Folder for ${entry.domain}`}
                      value={entry.group || 'General'}
                      onChange={(e) =>
                        onUpdateGroup(entry.domain, e.target.value as WatchlistGroup)
                      }
                      className="h-8 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#080A0F] text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                    >
                      {WATCHLIST_GROUPS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                    {isSafeHttpUrl(targetUrl) && (
                      <button
                        type="button"
                        onClick={() => onOpenInBrowser(targetUrl, entry.domain)}
                        title="Open in adamx Browser"
                        className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Compass className="h-3.5 w-3.5 shrink-0" />
                        <span>Open</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveDomain(entry.domain)}
                      title="Unpin from Watchlist"
                      className="h-8 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/40 cursor-pointer"
                    >
                      <PinOff className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Watchlist Change-Event Activity Log */}
      <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-amber-500 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                Status Change Activity Log ({changeLog.length})
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Automatically logs whenever a watched website flips between Allowed, Flagged, or Blocked.
              </p>
            </div>
          </div>
          {changeLog.length > 0 && (
            <button
              type="button"
              onClick={onClearChangeLog}
              className="text-xs text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
            >
              Clear Log
            </button>
          )}
        </div>

        {changeLog.length === 0 ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            No status flips recorded yet. Re-scan your Watchlist over time to track district filter updates.
          </p>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-white/[0.05] max-h-48 overflow-y-auto text-xs">
            {changeLog.map((ev) => (
              <div key={ev.id} className="py-2 flex items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                    {ev.domain}
                  </span>
                  <span className={getVerdictTextClass(ev.fromVerdict)}>
                    {getVerdictShortLabel(ev.fromVerdict)}
                  </span>
                  <span className="text-zinc-400">→</span>
                  <span className={`font-semibold ${getVerdictTextClass(ev.toVerdict)}`}>
                    {getVerdictShortLabel(ev.toVerdict)}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-zinc-400 shrink-0">
                  {new Date(ev.detectedAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ============================================================================
 * 3. 2-Way / 3-Way Domain Comparison + 12-URL Mirror Speed Racer
 * ========================================================================== */
interface DomainComparePanelProps {
  comparing: boolean;
  initialLeftDomain?: string;
  leftReport: CombinedLightspeedReport | null;
  rightReport: CombinedLightspeedReport | null;
  thirdReport: CombinedLightspeedReport | null;
  error: string | null;
  onRunCompare: (urls: string[]) => void;
  racing: boolean;
  raceResults: CombinedLightspeedReport[];
  raceWinner: CombinedLightspeedReport | null;
  raceError: string | null;
  onRunRace: (urls: string[]) => void;
  onPinRaceMirrors: (reports: CombinedLightspeedReport[]) => void;
  onOpenInBrowser: (url: string, title?: string) => void;
}

const COMPARE_PRESETS: Array<{ label: string; a: string; b: string; c?: string }> = [
  { label: 'Poki vs Coolmath', a: 'poki.com', b: 'coolmathgames.com' },
  { label: 'ChatGPT vs Gemini vs Claude', a: 'chatgpt.com', b: 'gemini.google.com', c: 'claude.ai' },
  { label: 'YouTube vs Khan Academy', a: 'youtube.com', b: 'khanacademy.org' },
  { label: 'GitHub vs Replit', a: 'github.com', b: 'replit.com' },
];

const RACE_PRESETS: Array<{ label: string; mirrors: string[] }> = [
  {
    label: 'Math & Games',
    mirrors: ['coolmathgames.com', 'hoodamath.com', 'scratch.mit.edu', 'poki.com', 'crazygames.com'],
  },
  {
    label: 'AI Assistants',
    mirrors: ['chatgpt.com', 'gemini.google.com', 'claude.ai', 'perplexity.ai', 'wolframalpha.com'],
  },
  {
    label: 'Reference',
    mirrors: ['wikipedia.org', 'khanacademy.org', 'britannica.com', 'desmos.com', 'quizlet.com'],
  },
];

export function DomainComparePanel({
  comparing,
  initialLeftDomain,
  leftReport,
  rightReport,
  thirdReport,
  error,
  onRunCompare,
  racing,
  raceResults,
  raceWinner,
  raceError,
  onRunRace,
  onPinRaceMirrors,
  onOpenInBrowser,
}: DomainComparePanelProps) {
  const [leftInput, setLeftInput] = useState(
    initialLeftDomain || leftReport?.hostname || 'poki.com',
  );
  const [rightInput, setRightInput] = useState(
    rightReport?.hostname || 'coolmathgames.com',
  );
  const [thirdInput, setThirdInput] = useState(thirdReport?.hostname || '');
  const [raceInput, setRaceInput] = useState(RACE_PRESETS[0].mirrors.join('\n'));
  const [copiedWinner, setCopiedWinner] = useState(false);

  useEffect(() => {
    if (initialLeftDomain) {
      setLeftInput(initialLeftDomain);
    }
  }, [initialLeftDomain]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const list = [leftInput.trim(), rightInput.trim(), thirdInput.trim()].filter(Boolean);
    if (list.length < 2) return;
    onRunCompare(list);
  };

  const reportsToShow = [leftReport, rightReport, thirdReport].filter(
    (r): r is CombinedLightspeedReport => Boolean(r),
  );

  const headerScoreLabel = (r: CombinedLightspeedReport) => {
    const h = r.server.securityHeaders;
    if (!h) return 'Basic';
    const count = [h.hsts, h.cspPresent, h.xContentTypeOptions, Boolean(h.referrerPolicy)].filter(
      Boolean,
    ).length;
    return `${count}/4 headers (${r.server.tlsValid ? 'HTTPS' : 'HTTP'})`;
  };

  return (
    <div className="space-y-5">
      {/* 2-Way & 3-Way Comparison Matrix */}
      <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
        <div className="space-y-1 pb-3 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <h2 className="text-base font-bold text-zinc-950 dark:text-white">
            Side-by-Side & 3-Way Domain Comparison Matrix
          </h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Compare 2 or 3 websites simultaneously across Lightspeed verdict, latency, security headers, and proxy need.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_1fr_auto] gap-2"
        >
          <input
            type="text"
            value={leftInput}
            onChange={(e) => setLeftInput(e.target.value)}
            placeholder="First website (e.g. poki.com)"
            spellCheck={false}
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            title="Swap first and second website"
            onClick={() => {
              const tmp = leftInput;
              setLeftInput(rightInput);
              setRightInput(tmp);
            }}
            className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 inline-flex items-center justify-center cursor-pointer"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </button>
          <input
            type="text"
            value={rightInput}
            onChange={(e) => setRightInput(e.target.value)}
            placeholder="Second website (e.g. coolmathgames.com)"
            spellCheck={false}
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
          />
          <input
            type="text"
            value={thirdInput}
            onChange={(e) => setThirdInput(e.target.value)}
            placeholder="Optional 3rd site (e.g. scratch.mit.edu)"
            spellCheck={false}
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={comparing || !leftInput.trim() || !rightInput.trim()}
            className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            {comparing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                <span>Comparing…</span>
              </>
            ) : (
              <>
                <GitCompareArrows className="h-3.5 w-3.5 shrink-0" />
                <span>Compare</span>
              </>
            )}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-zinc-500 dark:text-zinc-400">Quick compare:</span>
          {COMPARE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={comparing}
              onClick={() => {
                setLeftInput(preset.a);
                setRightInput(preset.b);
                setThirdInput(preset.c || '');
                onRunCompare([preset.a, preset.b, ...(preset.c ? [preset.c] : [])]);
              }}
              className="px-2.5 py-1 rounded-md border border-zinc-200/80 dark:border-white/[0.08] hover:border-blue-500/50 text-zinc-700 dark:text-zinc-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/[0.07] px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {reportsToShow.length >= 2 && (
          <div className="overflow-x-auto border border-zinc-200/80 dark:border-white/[0.07] rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-zinc-50/80 dark:bg-[#0A0D13] border-b border-zinc-200/80 dark:border-white/[0.07]">
                  <th className="py-2.5 px-4 font-semibold text-zinc-500 dark:text-zinc-400 w-44">
                    Metric
                  </th>
                  {reportsToShow.map((rep) => (
                    <th
                      key={rep.id}
                      className="py-2.5 px-4 font-bold font-mono text-zinc-900 dark:text-zinc-100"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate">{rep.hostname}</span>
                        {isSafeHttpUrl(rep.normalizedUrl) && (
                          <button
                            type="button"
                            onClick={() => onOpenInBrowser(rep.normalizedUrl, rep.hostname)}
                            className="text-[11px] font-sans font-medium text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                          >
                            Open
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 dark:divide-white/[0.05]">
                <tr>
                  <td className="py-2.5 px-4 font-medium text-zinc-500 dark:text-zinc-400">
                    Lightspeed Verdict
                  </td>
                  {reportsToShow.map((r) => (
                    <td
                      key={r.id}
                      className={`py-2.5 px-4 font-semibold ${getVerdictTextClass(r.verdict)}`}
                    >
                      {r.verdictLabel}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-zinc-500 dark:text-zinc-400">
                    Lightspeed Category
                  </td>
                  {reportsToShow.map((r) => (
                    <td key={r.id} className="py-2.5 px-4 text-zinc-800 dark:text-zinc-200">
                      {r.server.lightspeedCategory}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-zinc-500 dark:text-zinc-400">
                    Your Device Probe
                  </td>
                  {reportsToShow.map((r) => (
                    <td
                      key={r.id}
                      className="py-2.5 px-4 font-mono tabular-nums text-zinc-800 dark:text-zinc-200"
                    >
                      {r.clientProbe.status === 'reachable'
                        ? `Reachable (${r.clientProbe.latencyMs} ms)`
                        : 'Blocked / Unreachable'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-zinc-500 dark:text-zinc-400">
                    Public Server Speed
                  </td>
                  {reportsToShow.map((r) => (
                    <td
                      key={r.id}
                      className="py-2.5 px-4 font-mono tabular-nums text-zinc-800 dark:text-zinc-200"
                    >
                      {r.server.httpOk
                        ? `HTTP ${r.server.statusCode} · ${r.server.latencyMs} ms`
                        : 'Offline'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-zinc-500 dark:text-zinc-400">
                    Security Header Battle
                  </td>
                  {reportsToShow.map((r) => (
                    <td
                      key={r.id}
                      className="py-2.5 px-4 font-mono tabular-nums text-zinc-800 dark:text-zinc-200"
                    >
                      {headerScoreLabel(r)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-zinc-500 dark:text-zinc-400">
                    Edge CDN & Frame Policy
                  </td>
                  {reportsToShow.map((r) => (
                    <td key={r.id} className="py-2.5 px-4 text-zinc-800 dark:text-zinc-200">
                      {r.server.serverProvider || 'Standard'} · {r.server.framePolicy || 'Unknown'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-zinc-500 dark:text-zinc-400">
                    Proxy Guidance
                  </td>
                  {reportsToShow.map((r) => (
                    <td key={r.id} className="py-2.5 px-4 text-zinc-800 dark:text-zinc-200">
                      {r.server.proxyRecommended ? 'Use adamx Browser Proxy' : 'Direct Access OK'}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Mirror Speed Racer (Up to 12 URLs) */}
      <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-zinc-950 dark:text-white">
              Mirror Speed Racer (Up to 12 URLs)
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Race up to 12 mirror links simultaneously to rank the fastest working, unblocked option.
            </p>
          </div>
          <button
            type="button"
            disabled={racing}
            onClick={() => onRunRace(raceInput.split(/[\n,]+/).filter(Boolean))}
            className="h-9 px-4 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-60 text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {racing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                <span>Racing Mirrors…</span>
              </>
            ) : (
              <>
                <Trophy className="h-3.5 w-3.5 shrink-0" />
                <span>Start Mirror Race</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-zinc-500 dark:text-zinc-400">Race presets:</span>
          {RACE_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setRaceInput(p.mirrors.join('\n'))}
              className="px-2.5 py-1 rounded-md border border-zinc-200/80 dark:border-white/[0.08] text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 cursor-pointer"
            >
              {p.label}
            </button>
          ))}
        </div>

        <textarea
          rows={4}
          value={raceInput}
          onChange={(e) => setRaceInput(e.target.value)}
          placeholder={'mirror1.example.com\nmirror2.example.com\nmirror3.example.com'}
          spellCheck={false}
          className="w-full p-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500 resize-y"
        />

        {raceError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/[0.07] px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {raceError}
          </div>
        )}

        {raceResults.length > 0 && (
          <div className="space-y-3">
            {raceWinner && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/[0.07] px-4 py-3 text-xs">
                <div>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    Fastest Working Winner: {raceWinner.hostname}
                  </span>
                  <span className="ml-2 font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                    Server {raceWinner.server.latencyMs} ms · Device {raceWinner.clientProbe.latencyMs} ms
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(raceWinner.normalizedUrl);
                        setCopiedWinner(true);
                        window.setTimeout(() => setCopiedWinner(false), 2000);
                      } catch {
                        // Ignore
                      }
                    }}
                    className="h-7 px-2.5 rounded-md border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-medium whitespace-nowrap cursor-pointer"
                  >
                    {copiedWinner ? 'Copied URL' : 'Copy Winner'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onPinRaceMirrors(raceResults)}
                    className="h-7 px-2.5 rounded-md border border-zinc-300 dark:border-white/[0.15] text-zinc-700 dark:text-zinc-200 font-medium whitespace-nowrap cursor-pointer"
                  >
                    Pin All to Watchlist
                  </button>
                  {isSafeHttpUrl(raceWinner.normalizedUrl) && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenInBrowser(raceWinner.normalizedUrl, raceWinner.hostname)
                      }
                      className="h-7 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Open Winner
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] border border-zinc-200/80 dark:border-white/[0.07] rounded-lg overflow-hidden">
              {raceResults.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono tabular-nums font-bold text-zinc-400 w-5">
                      #{idx + 1}
                    </span>
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {item.hostname}
                    </span>
                    <span className={`font-semibold ${getVerdictTextClass(item.verdict)}`}>
                      {getVerdictShortLabel(item.verdict)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                    <span>
                      {item.clientProbe.status === 'reachable'
                        ? `${item.clientProbe.latencyMs}ms`
                        : 'blocked'}{' '}
                      / {item.server.latencyMs}ms
                    </span>
                    {isSafeHttpUrl(item.normalizedUrl) && (
                      <button
                        type="button"
                        onClick={() => onOpenInBrowser(item.normalizedUrl, item.hostname)}
                        className="font-sans text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Open
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/* ============================================================================
 * 4. Searchable 260-Feature Directory (130 Main + 130 Normal Features)
 * ========================================================================== */
const FEATURE_GROUPS: Array<'All' | FeatureGroupName> = [
  'All',
  'Scanning',
  'Deep Audit',
  'DNS & TLS',
  'Network',
  'Watchlist',
  'Compare',
  'Rules & Policy',
  'URL & Text',
  'Export & Share',
  'Analytics',
  'Productivity',
];

interface FeatureDirectoryPanelProps {
  onClose: () => void;
  onJumpToTab: (tab: LightspeedTabId) => void;
}

export function FeatureDirectoryPanel({
  onClose,
  onJumpToTab,
}: FeatureDirectoryPanelProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'main' | 'normal'>('all');
  const [groupFilter, setGroupFilter] = useState<'All' | FeatureGroupName>('All');

  const q = query.trim().toLowerCase();

  const filteredMain = useMemo(
    () =>
      LIGHTSPEED_MAIN_FEATURES.filter((f) => {
        if (groupFilter !== 'All' && f.group !== groupFilter) return false;
        if (!q) return true;
        return `${f.number} ${f.title} ${f.description} ${f.group}`.toLowerCase().includes(q);
      }),
    [q, groupFilter],
  );

  const filteredNormal = useMemo(
    () =>
      LIGHTSPEED_NORMAL_FEATURES.filter((f) => {
        if (groupFilter !== 'All' && f.group !== groupFilter) return false;
        if (!q) return true;
        return `${f.number} ${f.title} ${f.description} ${f.group}`.toLowerCase().includes(q);
      }),
    [q, groupFilter],
  );

  const showMain = typeFilter === 'all' || typeFilter === 'main';
  const showNormal = typeFilter === 'all' || typeFilter === 'normal';

  return (
    <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-200/80 dark:border-white/[0.07]">
        <div>
          <h2 className="text-base font-bold text-zinc-950 dark:text-white">
            All {LIGHTSPEED_MAIN_FEATURES.length + LIGHTSPEED_NORMAL_FEATURES.length} Lightspeed Block Checker Features
          </h2>
          <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
            {LIGHTSPEED_MAIN_FEATURES.length} main diagnostic features and {LIGHTSPEED_NORMAL_FEATURES.length} everyday utilities — click any feature to open its workspace tab.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 260 features…"
              className="w-full h-8 pl-8 pr-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close 260 features directory"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Filter Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#080A0F] self-start">
          {(
            [
              { id: 'all', label: `All (${filteredMain.length + filteredNormal.length})` },
              { id: 'main', label: `Main (${filteredMain.length}/${LIGHTSPEED_MAIN_FEATURES.length})` },
              { id: 'normal', label: `Normal (${filteredNormal.length}/${LIGHTSPEED_NORMAL_FEATURES.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTypeFilter(t.id)}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                typeFilter === t.id
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter features by group"
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value as 'All' | FeatureGroupName)}
          className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer self-start sm:self-auto"
        >
          {FEATURE_GROUPS.map((g) => (
            <option key={g} value={g}>
              {g === 'All' ? 'All Categories' : g}
            </option>
          ))}
        </select>
      </div>

      <div
        className={`grid grid-cols-1 ${showMain && showNormal ? 'lg:grid-cols-2' : ''} gap-6 max-h-[540px] overflow-y-auto pr-1`}
      >
        {showMain && (
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between border-b border-zinc-200/70 dark:border-white/[0.06] pb-2 sticky top-0 bg-white dark:bg-[#0D1017] z-10">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {LIGHTSPEED_MAIN_FEATURES.length} Main Features
              </h3>
              <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                {filteredMain.length}/{LIGHTSPEED_MAIN_FEATURES.length} shown
              </span>
            </div>
            <ol className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
              {filteredMain.map((feat) => (
                <li key={feat.number} className="py-2">
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToTab(feat.targetTab);
                      onClose();
                    }}
                    className="w-full flex items-start justify-between gap-3 text-left group cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        <span className="font-mono tabular-nums text-zinc-400 dark:text-zinc-500 mr-2">
                          {String(feat.number).padStart(3, '0')}.
                        </span>
                        {feat.title}
                        <span className="ml-2 font-normal text-[11px] text-zinc-400 dark:text-zinc-500">
                          · {feat.group}
                        </span>
                      </div>
                      <p className="mt-0.5 pl-9 text-xs text-zinc-600 dark:text-zinc-400">
                        {feat.description}
                      </p>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-zinc-400 group-hover:text-blue-500 shrink-0 mt-0.5 transition-colors" />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}

        {showNormal && (
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between border-b border-zinc-200/70 dark:border-white/[0.06] pb-2 sticky top-0 bg-white dark:bg-[#0D1017] z-10">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {LIGHTSPEED_NORMAL_FEATURES.length} Normal Features
              </h3>
              <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                {filteredNormal.length}/{LIGHTSPEED_NORMAL_FEATURES.length} shown
              </span>
            </div>
            <ol className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
              {filteredNormal.map((feat) => (
                <li key={feat.number} className="py-2">
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToTab(feat.targetTab);
                      onClose();
                    }}
                    className="w-full flex items-start justify-between gap-3 text-left group cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        <span className="font-mono tabular-nums text-zinc-400 dark:text-zinc-500 mr-2">
                          {String(feat.number).padStart(3, '0')}.
                        </span>
                        {feat.title}
                        <span className="ml-2 font-normal text-[11px] text-zinc-400 dark:text-zinc-500">
                          · {feat.group}
                        </span>
                      </div>
                      <p className="mt-0.5 pl-9 text-xs text-zinc-600 dark:text-zinc-400">
                        {feat.description}
                      </p>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-zinc-400 group-hover:text-blue-500 shrink-0 mt-0.5 transition-colors" />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}
