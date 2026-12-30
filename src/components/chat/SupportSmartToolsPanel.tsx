import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Globe,
  ImagePlus,
  Loader2,
  Monitor,
  Radar,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  buildDiagnosticReportText,
  clearRecordedErrors,
  type CapturedScreenshot,
  type ClientDiagnosticsSnapshot,
  type SupportRepairActionId,
} from '../../lib/supportDiagnostics';
import {
  runUrlProxyDoctor,
  type ServerDiagnosticsResponse,
  type UrlDoctorResponse,
} from '../../lib/supportService';

interface SupportSmartToolsPanelProps {
  currentUserEmail: string;
  currentUserName: string;
  isVerifiedModerator: boolean;
  clientDiag: ClientDiagnosticsSnapshot;
  serverDiag: ServerDiagnosticsResponse | null;
  scanningDiag: boolean;
  autoErrorShot: CapturedScreenshot | null;
  capturingShot: boolean;
  busyActionId: SupportRepairActionId | null;
  triageSummary: string;
  onRescanDiagnostics: () => void;
  onSnapWorkspace: () => void;
  onSnapScreen: () => void;
  onTriggerUpload: () => void;
  onUseAutoErrorShot: () => void;
  onDiagnoseAllProblems: () => void;
  onRunRepairAction: (actionId: SupportRepairActionId) => void;
  onAskAiAboutUrl: (result: UrlDoctorResponse) => void;
  onFlashToast: (kind: 'ok' | 'err', text: string) => void;
}

const QUICK_REPAIRS: Array<{
  id: SupportRepairActionId;
  label: string;
  hint: string;
}> = [
  { id: 'reset_proxy_session', label: 'Reset Proxy Session', hint: 'Clears stuck cookies & walls' },
  { id: 'switch_proxy_direct', label: 'Direct Server Proxy', hint: 'Best for frame-blocked sites' },
  { id: 'switch_proxy_sw', label: 'Service Worker Proxy', hint: 'Best for dynamic web apps' },
  { id: 'clear_stale_cache', label: 'Clean Stale Cache', hint: 'Keeps login & whitelist safe' },
  { id: 'resync_access', label: 'Re-Sync Access', hint: 'Refreshes whitelist & settings' },
  { id: 'open_proxys', label: 'W3Schools Scripts', hint: 'Open Proxys announcements' },
];

export function SupportSmartToolsPanel({
  currentUserEmail,
  currentUserName,
  isVerifiedModerator,
  clientDiag,
  serverDiag,
  scanningDiag,
  autoErrorShot,
  capturingShot,
  busyActionId,
  triageSummary,
  onRescanDiagnostics,
  onSnapWorkspace,
  onSnapScreen,
  onTriggerUpload,
  onUseAutoErrorShot,
  onDiagnoseAllProblems,
  onRunRepairAction,
  onAskAiAboutUrl,
  onFlashToast,
}: SupportSmartToolsPanelProps) {
  const [urlInput, setUrlInput] = useState('');
  const [testingUrl, setTestingUrl] = useState(false);
  const [urlResult, setUrlResult] = useState<UrlDoctorResponse | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const serverIssues = (serverDiag?.checks || []).filter((c) => c.status !== 'ok');
  const totalIssues = clientDiag.detectedProblems.length + serverIssues.length;

  const handleTestUrl = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned || testingUrl) return;
    setTestingUrl(true);
    setUrlError(null);
    try {
      const res = await runUrlProxyDoctor({
        email: currentUserEmail,
        username: currentUserName,
        url: cleaned,
        includeStaffToken: isVerifiedModerator,
      });
      setUrlResult(res);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Could not test that website.');
    } finally {
      setTestingUrl(false);
    }
  };

  const getFullReportText = () => {
    const serverSummary = serverDiag
      ? serverDiag.checks.map((c) => `[${c.status.toUpperCase()}] ${c.label}: ${c.detail}`).join('\n')
      : undefined;
    return buildDiagnosticReportText({
      userEmail: currentUserEmail,
      userName: currentUserName,
      client: clientDiag,
      serverSummary,
      triageSummary,
    });
  };

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(getFullReportText());
      setCopiedReport(true);
      onFlashToast('ok', 'Full diagnostic report copied to clipboard.');
      window.setTimeout(() => setCopiedReport(false), 2200);
    } catch {
      onFlashToast('err', 'Clipboard permission denied. Use Download instead.');
    }
  };

  const handleDownloadReport = () => {
    const text = getFullReportText();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `adamx-diagnostics-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onFlashToast('ok', 'Diagnostic report downloaded.');
  };

  return (
    <div className="space-y-4">
      {/* 1. Autonomous Problem Scanner */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            <Radar className="h-3.5 w-3.5 text-emerald-500" />
            <span>Auto Problem Scanner</span>
          </div>
          <div className="flex items-center gap-1.5">
            {clientDiag.recentErrors.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearRecordedErrors();
                  onRescanDiagnostics();
                }}
                title="Clear recorded error log"
                className="p-1 rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              disabled={scanningDiag}
              onClick={onRescanDiagnostics}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/50 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${scanningDiag ? 'animate-spin' : ''}`} />
              <span>Scan</span>
            </button>
          </div>
        </div>

        {/* Summary Health Strip */}
        <div
          className={`rounded-xl p-2.5 border text-xs space-y-2 ${
            totalIssues === 0
              ? 'bg-emerald-500/8 border-emerald-500/25 text-emerald-800 dark:text-emerald-200'
              : 'bg-amber-500/10 border-amber-500/35 text-amber-900 dark:text-amber-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {totalIssues === 0 ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              )}
              <span>
                {totalIssues === 0
                  ? 'All systems look healthy'
                  : `${totalIssues} issue${totalIssues === 1 ? '' : 's'} detected automatically`}
              </span>
            </span>
            <span className="font-mono tabular-nums text-[10px] opacity-75">
              {clientDiag.proxyMode}
            </span>
          </div>

          <div className="text-[11px] text-zinc-600 dark:text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
            <span>{clientDiag.online ? 'Online' : 'Offline'}</span>
            <span>·</span>
            <span>{clientDiag.recentErrors.length} err logs</span>
            <span>·</span>
            <span>{clientDiag.localStorageApproxKb} KB cache</span>
          </div>

          {totalIssues > 0 && (
            <button
              type="button"
              onClick={onDiagnoseAllProblems}
              className="w-full h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Sparkles className="h-3 w-3" />
              <span>Auto-Diagnose & Fix With AI</span>
            </button>
          )}
        </div>

        {/* Detected Client Problems */}
        {clientDiag.detectedProblems.length > 0 && (
          <div className="space-y-1.5">
            {clientDiag.detectedProblems.map((prob) => (
              <div
                key={prob.id}
                className="rounded-lg p-2.5 bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 space-y-1.5"
              >
                <div className="flex items-start gap-1.5">
                  {prob.severity === 'critical' ? (
                    <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">
                      {prob.title}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words leading-snug mt-0.5">
                      {prob.detail}
                    </div>
                  </div>
                </div>
                {prob.fixActionId && (
                  <button
                    type="button"
                    disabled={busyActionId === prob.fixActionId}
                    onClick={() => onRunRepairAction(prob.fixActionId!)}
                    className="h-7 px-2.5 rounded-md text-[11px] font-semibold bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/20 inline-flex items-center gap-1 transition-colors"
                  >
                    {busyActionId === prob.fixActionId ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Wrench className="h-3 w-3" />
                    )}
                    <span>{prob.fixLabel || 'Run Quick Fix'}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Server Live Checks */}
        {serverDiag && serverDiag.checks.length > 0 && (
          <div className="space-y-1">
            {serverDiag.checks.map((chk) => (
              <div
                key={chk.id}
                className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/70 dark:bg-[#11141B]/70 border border-zinc-200/70 dark:border-zinc-800/70 text-[11px]"
              >
                <div className="min-w-0">
                  <div className="font-medium text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                    {chk.status === 'ok' ? (
                      <CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0" />
                    ) : chk.status === 'warning' ? (
                      <AlertTriangle className="h-3 w-3 text-amber-500 shrink-0" />
                    ) : (
                      <AlertCircle className="h-3 w-3 text-rose-500 shrink-0" />
                    )}
                    <span className="truncate">{chk.label}</span>
                  </div>
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                    {chk.detail}
                  </p>
                </div>
                {chk.fixActionId && (
                  <button
                    type="button"
                    onClick={() => onRunRepairAction(chk.fixActionId!)}
                    className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
                  >
                    Fix
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

      {/* 2. Error Screenshot Capture Lab */}
      <section className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
          <Camera className="h-3.5 w-3.5 text-emerald-500" />
          <span>Error Screenshot Vision</span>
        </div>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
          Capture an error screen or paste with <span className="font-mono">Ctrl+V</span> so AI sees the exact issue.
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={capturingShot}
            onClick={onSnapWorkspace}
            className="h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 hover:border-emerald-500/60 inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
          >
            {capturingShot ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
            ) : (
              <Camera className="h-3.5 w-3.5 text-emerald-500" />
            )}
            <span>Snap App</span>
          </button>
          <button
            type="button"
            disabled={capturingShot}
            onClick={onSnapScreen}
            className="h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 hover:border-emerald-500/60 inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Monitor className="h-3.5 w-3.5 text-sky-500" />
            <span>Snap Tab</span>
          </button>
        </div>
        <button
          type="button"
          onClick={onTriggerUpload}
          className="w-full h-8 px-2.5 rounded-lg text-[11px] font-medium bg-white/70 dark:bg-[#11141B]/70 border border-dashed border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:border-emerald-500/60 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <ImagePlus className="h-3.5 w-3.5" />
          <span>Upload Error Image</span>
        </button>

        {autoErrorShot && (
          <div className="rounded-lg p-2 bg-rose-500/8 border border-rose-500/30 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
              <span>Auto-Captured Crash Shot</span>
            </div>
            <img
              src={autoErrorShot.dataUrl}
              alt="Auto-captured error screenshot"
              className="w-full h-20 object-cover rounded border border-rose-500/20"
            />
            <button
              type="button"
              onClick={onUseAutoErrorShot}
              className="w-full h-7 rounded-md text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors"
            >
              Inspect This Error With AI
            </button>
          </div>
        )}
      </section>

      <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

      {/* 3. Live Website & Proxy Doctor */}
      <section className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
          <Globe className="h-3.5 w-3.5 text-emerald-500" />
          <span>Live Website & Proxy Doctor</span>
        </div>
        <form onSubmit={handleTestUrl} className="flex items-center gap-1.5">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="e.g. coolmathgames.com"
            className="flex-1 min-w-0 h-8 px-2.5 rounded-lg text-xs bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
          <button
            type="submit"
            disabled={testingUrl || !urlInput.trim()}
            className="h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white inline-flex items-center gap-1 shrink-0 transition-colors"
          >
            {testingUrl ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />}
            <span>Test</span>
          </button>
        </form>

        {urlError && (
          <p className="text-[11px] text-rose-600 dark:text-rose-400">{urlError}</p>
        )}

        {urlResult && (
          <div className="rounded-lg p-2.5 bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {urlResult.host}
              </span>
              <span className="font-mono tabular-nums text-[10px] text-zinc-500 shrink-0">
                {urlResult.statusCode ? `HTTP ${urlResult.statusCode}` : 'No resp'} · {urlResult.latencyMs}ms
              </span>
            </div>
            <p className="text-zinc-600 dark:text-zinc-300 leading-snug">
              {urlResult.explanation}
            </p>
            <div className="space-y-1">
              {urlResult.checks.map((c) => (
                <div key={c.label} className="flex items-start gap-1.5 text-[10px] text-zinc-500 dark:text-zinc-400">
                  {c.status === 'ok' ? (
                    <CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0 mt-0.5" />
                  ) : c.status === 'warning' ? (
                    <AlertTriangle className="h-3 w-3 text-amber-500 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-3 w-3 text-rose-500 shrink-0 mt-0.5" />
                  )}
                  <span>
                    <strong className="text-zinc-700 dark:text-zinc-200">{c.label}:</strong> {c.detail}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-1.5 pt-0.5">
              {urlResult.recommendedActionId && (
                <button
                  type="button"
                  onClick={() => onRunRepairAction(urlResult.recommendedActionId!)}
                  className="flex-1 h-7 px-2 rounded-md text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  Apply Fix
                </button>
              )}
              <button
                type="button"
                onClick={() => onAskAiAboutUrl(urlResult)}
                className="flex-1 h-7 px-2 rounded-md text-[11px] font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-100 transition-colors"
              >
                Ask AI
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

      {/* 4. One-Click Auto-Repair Toolkit */}
      <section className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
          <Wrench className="h-3.5 w-3.5 text-emerald-500" />
          <span>One-Click Auto-Repair</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {QUICK_REPAIRS.map((item) => {
            const busy = busyActionId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={busy}
                onClick={() => onRunRepairAction(item.id)}
                title={item.hint}
                className="text-left p-2 rounded-lg bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 hover:border-emerald-500/60 transition-colors disabled:opacity-50"
              >
                <div className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1 truncate">
                  {busy && <Loader2 className="h-3 w-3 animate-spin text-emerald-500 shrink-0" />}
                  <span className="truncate">{item.label}</span>
                </div>
                <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {item.hint}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

      {/* 5. Diagnostic Bundle Export */}
      <section className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
          <Activity className="h-3.5 w-3.5 text-emerald-500" />
          <span>Diagnostic Report Export</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyReport()}
            className="h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/50 inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            {copiedReport ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5" />
            )}
            <span>{copiedReport ? 'Copied' : 'Copy Report'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadReport}
            className="h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/50 inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download</span>
          </button>
        </div>
      </section>
    </div>
  );
}
