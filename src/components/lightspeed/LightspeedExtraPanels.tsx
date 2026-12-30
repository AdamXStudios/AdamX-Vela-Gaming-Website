import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookMarked,
  BookOpen,
  Check,
  Copy,
  Database,
  Download,
  FileSearch,
  FolderKanban,
  Link2,
  Mail,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Shuffle,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_QUICK_PRESETS,
  buildNetscapeBookmarksHtml,
  cleanPastedUrl,
  fetchServerCheckerStats,
  triggerFileDownload,
  type CombinedLightspeedReport,
  type CustomDomainOverride,
  type LightspeedCategoryRisk,
  type LightspeedPolicyProfile,
  type ServerCheckerStats,
  type WatchlistEntry,
  type WorkspaceProfileSnapshot,
} from '../../lib/lightspeedChecker';
import {
  DISTRICT_PRESET_PROFILES,
  LIGHTSPEED_CATEGORY_DIRECTORY,
  QUICK_PRESET_PACKS,
  UNBLOCK_EMAIL_TEMPLATES,
  analyzeUrlStructure,
  extractDomainsFromMessyText,
  generateDomainPermutations,
  generateItUnblockEmail,
  matchesDomainRulePattern,
  type UnblockTemplateId,
} from '../../lib/lightspeedFeatures';
import { getVerdictShortLabel, getVerdictTextClass } from './LightspeedToolsPanels';

/* ============================================================================
 * TAB 6: Tools, District Rules, URL Lab, Permutator, Profiles, Email & 25-Cat Directory
 * ========================================================================== */
interface ToolsAndRulesPanelProps {
  districtPresetId: string;
  onApplyDistrictPreset: (presetId: string, policy: LightspeedPolicyProfile) => void;
  overrides: CustomDomainOverride[];
  onAddOverride: (domain: string, rule: 'allow' | 'block', note: string) => void;
  onRemoveOverride: (domain: string) => void;
  onClearAllOverrides: () => void;
  quickPresets: string[];
  onUpdateQuickPresets: (next: string[]) => void;
  onSendExtractedToBatch: (domains: string[]) => void;
  onTestDomainNow: (domain: string) => void;
  initialEmailDomain?: string;
  initialEmailCategory?: string;
  history: CombinedLightspeedReport[];
  watchlist: WatchlistEntry[];
  domainNotes: Record<string, string>;
  profiles: WorkspaceProfileSnapshot[];
  onSaveProfile: (name: string) => void;
  onLoadProfile: (profile: WorkspaceProfileSnapshot) => void;
  onDeleteProfile: (id: string) => void;
  onRestoreBackup: (payload: {
    watchlist?: WatchlistEntry[];
    overrides?: CustomDomainOverride[];
    notes?: Record<string, string>;
    quickPresets?: string[];
  }) => void;
}

export function ToolsAndRulesPanel({
  districtPresetId,
  onApplyDistrictPreset,
  overrides,
  onAddOverride,
  onRemoveOverride,
  onClearAllOverrides,
  quickPresets,
  onUpdateQuickPresets,
  onSendExtractedToBatch,
  onTestDomainNow,
  initialEmailDomain,
  initialEmailCategory,
  history,
  watchlist,
  domainNotes,
  profiles,
  onSaveProfile,
  onLoadProfile,
  onDeleteProfile,
  onRestoreBackup,
}: ToolsAndRulesPanelProps) {
  // Custom Override Form & Live Rule Tester
  const [ovDomain, setOvDomain] = useState('');
  const [ovRule, setOvRule] = useState<'allow' | 'block'>('allow');
  const [ovNote, setOvNote] = useState('');
  const [ovSearch, setOvSearch] = useState('');
  const [confirmClearOverrides, setConfirmClearOverrides] = useState(false);
  const [ruleTestDomain, setRuleTestDomain] = useState('play.poki.com');

  // Custom Quick Presets
  const [newPreset, setNewPreset] = useState('');

  // Bulk URL Extractor
  const [messyText, setMessyText] = useState('');
  const [copiedExtracted, setCopiedExtracted] = useState(false);
  const extractedUrls = useMemo(
    () => extractDomainsFromMessyText(messyText, 50),
    [messyText],
  );

  // URL Structure Inspector & Encoder/Decoder
  const [inspectUrlInput, setInspectUrlInput] = useState(
    'https://www.khanacademy.org/math/algebra?utm_source=classroom&topic=quadratics#unit1',
  );
  const [copiedCleanUrl, setCopiedCleanUrl] = useState(false);
  const [codecInput, setCodecInput] = useState('');
  const [codecOutput, setCodecOutput] = useState('');

  const urlAnalysis = useMemo(
    () => analyzeUrlStructure(inspectUrlInput),
    [inspectUrlInput],
  );

  // Domain Mirror & TLD Permutator
  const [permInput, setPermInput] = useState('coolmathgames.com');
  const permutations = useMemo(
    () => generateDomainPermutations(permInput),
    [permInput],
  );

  // Category Directory Search & Risk Filter
  const [catQuery, setCatQuery] = useState('');
  const [catRiskFilter, setCatRiskFilter] = useState<'all' | LightspeedCategoryRisk>('all');
  const filteredCategories = useMemo(() => {
    const q = catQuery.trim().toLowerCase();
    return LIGHTSPEED_CATEGORY_DIRECTORY.filter((c) => {
      if (catRiskFilter !== 'all' && c.defaultRisk !== catRiskFilter) return false;
      if (!q) return true;
      return `${c.name} ${c.k12Behavior} ${c.examples.join(' ')}`.toLowerCase().includes(q);
    });
  }, [catQuery, catRiskFilter]);

  // 6-Template IT Unblock Request Generator
  const [emailTemplate, setEmailTemplate] = useState<UnblockTemplateId>('teacher');
  const [emailDomain, setEmailDomain] = useState(initialEmailDomain || 'desmos.com');
  const [emailCategory, setEmailCategory] = useState(
    initialEmailCategory || 'Uncategorized / Newly Seen',
  );
  const [emailClass, setEmailClass] = useState('AP Science / Math');
  const [emailPurpose, setEmailPurpose] = useState(
    'completing an interactive lab and research assignment',
  );
  const [emailStudent, setEmailStudent] = useState('');
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Workspace Profiles
  const [newProfileName, setNewProfileName] = useState('');

  useEffect(() => {
    if (initialEmailDomain) setEmailDomain(initialEmailDomain);
    if (initialEmailCategory) setEmailCategory(initialEmailCategory);
  }, [initialEmailDomain, initialEmailCategory]);

  const emailDraft = useMemo(
    () =>
      generateItUnblockEmail({
        domain: emailDomain,
        category: emailCategory,
        className: emailClass,
        purpose: emailPurpose,
        studentName: emailStudent,
        templateId: emailTemplate,
      }),
    [emailDomain, emailCategory, emailClass, emailPurpose, emailStudent, emailTemplate],
  );

  const filteredOverrides = useMemo(() => {
    const q = ovSearch.trim().toLowerCase();
    if (!q) return overrides;
    return overrides.filter((o) =>
      `${o.domain} ${o.note} ${o.rule}`.toLowerCase().includes(q),
    );
  }, [overrides, ovSearch]);

  const matchedRuleForTest = useMemo(() => {
    const host = ruleTestDomain.trim().replace(/^https?:\/\//i, '').split('/')[0];
    if (!host) return null;
    return overrides.find((o) => matchesDomainRulePattern(host, o.domain)) || null;
  }, [ruleTestDomain, overrides]);

  // Server Cache Stats + Backup/Restore
  const [serverStats, setServerStats] = useState<ServerCheckerStats | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);

  const loadStats = async () => {
    const stats = await fetchServerCheckerStats();
    if (stats) setServerStats(stats);
  };

  useEffect(() => {
    void loadStats();
  }, []);

  const cacheHitRate = useMemo(() => {
    if (history.length === 0) return 0;
    const hits = history.filter((h) => h.server.cached).length;
    return Math.round((hits / history.length) * 100);
  }, [history]);

  const handleExportBackup = () => {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      watchlist,
      overrides,
      notes: domainNotes,
      quickPresets,
    };
    triggerFileDownload(
      JSON.stringify(payload, null, 2),
      'adamx-lightspeed-backup.json',
      'application/json;charset=utf-8',
    );
    setBackupMessage('Workspace backup downloaded.');
  };

  const handleExportBookmarks = () => {
    const allowedSites = history
      .filter((h) => h.verdict === 'likely_allowed')
      .map((h) => ({ title: h.server.pageTitle || h.hostname, url: h.normalizedUrl }));
    const watchSites = watchlist.map((w) => ({
      title: w.domain,
      url: w.lastReport?.normalizedUrl || `https://${w.domain}`,
    }));
    const combined = allowedSites.length > 0 ? allowedSites : watchSites;
    if (combined.length === 0) {
      setBackupMessage('Check or pin at least one website first to export bookmarks.');
      return;
    }
    const html = buildNetscapeBookmarksHtml(combined);
    triggerFileDownload(html, 'adamx-working-sites-bookmarks.html', 'text/html;charset=utf-8');
    setBackupMessage(`Exported ${combined.length} sites to bookmarks.html.`);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 256 * 1024) {
      setBackupMessage('Backup file is too large (max 256 KB).');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as {
          watchlist?: WatchlistEntry[];
          overrides?: CustomDomainOverride[];
          notes?: Record<string, string>;
          quickPresets?: string[];
        };
        onRestoreBackup(parsed);
        setBackupMessage('Backup restored cleanly.');
      } catch {
        setBackupMessage('Invalid backup JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      {/* 1. 10 District Preset Profiles + Wildcard/Regex School Overrides & Rule Tester */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <Sliders className="h-4 w-4 text-blue-500 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                District Preset Profiles ({DISTRICT_PRESET_PROFILES.length} Presets)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Choose the K-12 policy profile closest to your school district.
              </p>
            </div>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {DISTRICT_PRESET_PROFILES.map((preset) => {
              const active = districtPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onApplyDistrictPreset(preset.id, preset.policy)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-500 bg-blue-500/[0.06] dark:bg-blue-500/[0.12]'
                      : 'border-zinc-200/80 dark:border-white/[0.07] hover:border-zinc-300 dark:hover:border-white/[0.15]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      {preset.name}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                      {active ? 'Active' : preset.gradeBand}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Wildcard & Regex Custom School Override Rules + Rule Tester */}
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-emerald-500 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Wildcard & Regex School Override Rules ({overrides.length})
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Supports exact domains, wildcards (<span className="font-mono">*.games.*</span>), or regex (<span className="font-mono">re:^play\.</span>).
                </p>
              </div>
            </div>
            {overrides.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (!confirmClearOverrides) {
                    setConfirmClearOverrides(true);
                    window.setTimeout(() => setConfirmClearOverrides(false), 3500);
                    return;
                  }
                  onClearAllOverrides();
                  setConfirmClearOverrides(false);
                }}
                className={`text-xs font-medium cursor-pointer ${
                  confirmClearOverrides
                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                    : 'text-zinc-500 hover:text-rose-600'
                }`}
              >
                {confirmClearOverrides ? 'Confirm Clear?' : 'Clear All'}
              </button>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = ovDomain.trim();
              if (!trimmed) return;
              const isPattern = trimmed.startsWith('re:') || trimmed.includes('*');
              const clean = isPattern
                ? trimmed
                : cleanPastedUrl(trimmed).replace(/^https?:\/\//i, '').split('/')[0];
              if (!clean) return;
              onAddOverride(clean, ovRule, ovNote.trim());
              setOvDomain('');
              setOvNote('');
            }}
            className="space-y-2"
          >
            <div className="flex gap-2">
              <input
                type="text"
                value={ovDomain}
                onChange={(e) => setOvDomain(e.target.value)}
                placeholder="coolmathgames.com, *.vercel.app, or re:^play\."
                spellCheck={false}
                className="flex-1 h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
              />
              <select
                value={ovRule}
                onChange={(e) => setOvRule(e.target.value as 'allow' | 'block')}
                aria-label="Override rule action"
                className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
              >
                <option value="allow">Force Allow</option>
                <option value="block">Force Block</option>
              </select>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={ovNote}
                onChange={(e) => setOvNote(e.target.value)}
                placeholder="Optional note (e.g. Whitelisted by math department)"
                className="flex-1 h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={!ovDomain.trim()}
                className="h-9 px-3.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Rule</span>
              </button>
            </div>
          </form>

          {overrides.length > 3 && (
            <input
              type="text"
              value={ovSearch}
              onChange={(e) => setOvSearch(e.target.value)}
              placeholder="Filter saved override rules…"
              className="w-full h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100"
            />
          )}

          {filteredOverrides.length === 0 ? (
            <div className="text-xs text-zinc-500 dark:text-zinc-400 py-2">
              No custom school overrides saved yet.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-white/[0.05] max-h-36 overflow-y-auto border border-zinc-200/80 dark:border-white/[0.07] rounded-lg">
              {filteredOverrides.map((ov) => (
                <div
                  key={ov.domain}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                      {ov.domain}
                    </span>
                    <span
                      className={`ml-2 font-semibold ${
                        ov.rule === 'allow'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {ov.rule === 'allow' ? 'Allowed' : 'Blocked'}
                    </span>
                    {ov.note && (
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {ov.note}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveOverride(ov.domain)}
                    aria-label={`Remove ${ov.domain} rule`}
                    className="p-1 text-zinc-400 hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Live Rule Tester */}
          <div className="pt-2 border-t border-zinc-200/70 dark:border-white/[0.06] space-y-1.5 text-xs">
            <div className="font-semibold text-zinc-700 dark:text-zinc-300">
              Live Rule Match Tester
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={ruleTestDomain}
                onChange={(e) => setRuleTestDomain(e.target.value)}
                placeholder="Type any domain to test rule matching…"
                spellCheck={false}
                className="flex-1 h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] font-mono text-zinc-900 dark:text-zinc-100"
              />
              <span className="font-medium whitespace-nowrap">
                {matchedRuleForTest ? (
                  <span
                    className={
                      matchedRuleForTest.rule === 'allow'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    Matches {matchedRuleForTest.domain} ({matchedRuleForTest.rule})
                  </span>
                ) : (
                  <span className="text-zinc-500 dark:text-zinc-400">Uses district policy</span>
                )}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* 2. URL Inspector / Cleaner / Punycode / Encoder + Domain Mirror Permutator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
          <div className="flex items-center gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <Link2 className="h-4 w-4 text-blue-500 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                URL Inspector, Tracker Stripper, Punycode & Encoder
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Inspect query params, remove utm/fbclid trackers, flag Punycode spoofing, and encode/decode URLs.
              </p>
            </div>
          </div>

          <input
            type="text"
            value={inspectUrlInput}
            onChange={(e) => setInspectUrlInput(e.target.value)}
            placeholder="Paste any URL with tracking parameters…"
            spellCheck={false}
            className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
          />

          {urlAnalysis && (
            <div className="space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                <div>Host: {urlAnalysis.hostname}</div>
                <div>
                  TLD: {urlAnalysis.tld || '—'} · Subdomain depth: {urlAnalysis.subdomainDepth}
                </div>
                <div>Path: {urlAnalysis.pathname}</div>
                <div>
                  Trackers stripped: {urlAnalysis.removedTrackerCount} · IDN/Punycode:{' '}
                  {urlAnalysis.isPunycode || urlAnalysis.hasNonAscii ? 'Flagged' : 'Clean ASCII'}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#080A0F] px-2.5 py-1.5">
                <span className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 truncate">
                  {urlAnalysis.cleanedUrl}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(urlAnalysis.cleanedUrl);
                      setCopiedCleanUrl(true);
                      window.setTimeout(() => setCopiedCleanUrl(false), 1800);
                    } catch {
                      // Ignore
                    }
                  }}
                  className="text-blue-600 dark:text-blue-400 font-semibold whitespace-nowrap cursor-pointer"
                >
                  {copiedCleanUrl ? 'Copied' : 'Copy Clean'}
                </button>
              </div>
            </div>
          )}

          {/* URL Percent Encoder / Decoder */}
          <div className="pt-2 border-t border-zinc-200/70 dark:border-white/[0.06] space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={codecInput}
                onChange={(e) => setCodecInput(e.target.value)}
                placeholder="Text or URL to encode / decode…"
                className="flex-1 h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100"
              />
              <button
                type="button"
                onClick={() => setCodecOutput(encodeURIComponent(codecInput))}
                className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Encode
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    setCodecOutput(decodeURIComponent(codecInput));
                  } catch {
                    setCodecOutput('Invalid percent-encoded input.');
                  }
                }}
                className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Decode
              </button>
            </div>
            {codecOutput && (
              <div className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300 break-all bg-zinc-50 dark:bg-[#080A0F] p-2 rounded border border-zinc-200/70 dark:border-white/[0.07]">
                {codecOutput}
              </div>
            )}
          </div>
        </section>

        {/* Domain Mirror & TLD Permutator */}
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <Shuffle className="h-4 w-4 text-amber-500 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Domain Mirror & TLD Permutator
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Generate alternate TLDs and subdomains to scan in Batch mode in one click.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={permutations.length === 0}
              onClick={() => onSendExtractedToBatch(permutations)}
              className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Send {permutations.length} to Batch
            </button>
          </div>

          <input
            type="text"
            value={permInput}
            onChange={(e) => setPermInput(e.target.value)}
            placeholder="Base domain (e.g. coolmathgames.com)"
            spellCheck={false}
            className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
          />

          <div className="flex flex-wrap gap-2 text-xs font-mono">
            {permutations.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onTestDomainNow(d)}
                className="px-2 py-1 rounded border border-zinc-200/80 dark:border-white/[0.08] text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
              >
                {d}
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* 3. Multi-Format URL Extractor + 6-Template Unblock Request Generator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <FileSearch className="h-4 w-4 text-blue-500 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Bulk Text, HTML, Markdown & JSON URL Extractor
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Pull up to 50 unique website links from any messy paste straight into Batch Scanner.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  setMessyText(
                    'Try [Khan](https://khanacademy.org), <a href="https://desmos.com">Desmos</a>, poki.com, and {"url":"scratch.mit.edu"}',
                  )
                }
                className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Sample
              </button>
              {messyText && (
                <button
                  type="button"
                  onClick={() => setMessyText('')}
                  className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <textarea
            rows={4}
            value={messyText}
            onChange={(e) => setMessyText(e.target.value)}
            placeholder="Paste messy text, HTML links, Markdown, JSON, or chat messages…"
            className="w-full p-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500 resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              {extractedUrls.length} unique URL{extractedUrls.length === 1 ? '' : 's'} detected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={extractedUrls.length === 0}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(extractedUrls.join('\n'));
                    setCopiedExtracted(true);
                    window.setTimeout(() => setCopiedExtracted(false), 1800);
                  } catch {
                    // Ignore
                  }
                }}
                className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] disabled:opacity-50 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                {copiedExtracted ? 'Copied List' : 'Copy List'}
              </button>
              <button
                type="button"
                disabled={extractedUrls.length === 0}
                onClick={() => onSendExtractedToBatch(extractedUrls)}
                className="h-8 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Send to Batch Scanner
              </button>
            </div>
          </div>
        </section>

        {/* 6-Template Unblock Request Generator */}
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-sky-500 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Multi-Template Unblock Request Generator (6 Templates)
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Draft a polite school unblock request for teachers, IT helpdesk, librarians, or clubs.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      `Subject: ${emailDraft.subject}\n\n${emailDraft.body}`,
                    );
                    setCopiedEmail(true);
                    window.setTimeout(() => setCopiedEmail(false), 2000);
                  } catch {
                    // Ignore
                  }
                }}
                className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:border-blue-500/50 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedEmail ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedEmail ? 'Copied' : 'Copy'}</span>
              </button>
              <a
                href={`mailto:?subject=${encodeURIComponent(emailDraft.subject)}&body=${encodeURIComponent(emailDraft.body)}`}
                className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-blue-600 dark:text-blue-400 hover:border-blue-500/50 inline-flex items-center"
              >
                Mailto
              </a>
            </div>
          </div>

          <div className="flex flex-wrap gap-1 text-xs">
            {UNBLOCK_EMAIL_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setEmailTemplate(tpl.id)}
                className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                  emailTemplate === tpl.id
                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={emailDomain}
              onChange={(e) => setEmailDomain(e.target.value)}
              placeholder="Website domain"
              className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100"
            />
            <input
              type="text"
              value={emailClass}
              onChange={(e) => setEmailClass(e.target.value)}
              placeholder="Class name (e.g. Chemistry)"
              className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100"
            />
            <input
              type="text"
              value={emailPurpose}
              onChange={(e) => setEmailPurpose(e.target.value)}
              placeholder="Educational reason"
              className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100"
            />
            <input
              type="text"
              value={emailStudent}
              onChange={(e) => setEmailStudent(e.target.value)}
              placeholder="Your name (optional)"
              className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100"
            />
          </div>

          <pre className="p-3 rounded-lg border border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50/80 dark:bg-[#080A0F] text-[11px] font-mono text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
            {`Subject: ${emailDraft.subject}\n\n${emailDraft.body}`}
          </pre>
        </section>
      </div>

      {/* 4. Quick Presets + Profiles + Cache Telemetry, Backup & Bookmarks Export */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <div>
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Custom Quick-Preset Bar & Curated Packs
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Customize one-click test domains or load a curated preset pack.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUpdateQuickPresets(DEFAULT_QUICK_PRESETS)}
              className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-zinc-500 dark:text-zinc-400">Load pack:</span>
            {QUICK_PRESET_PACKS.map((pack) => (
              <button
                key={pack.id}
                type="button"
                onClick={() => onUpdateQuickPresets(pack.domains)}
                className="px-2 py-0.5 rounded border border-zinc-200/80 dark:border-white/[0.08] text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 cursor-pointer"
              >
                {pack.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = cleanPastedUrl(newPreset)
                .replace(/^https?:\/\//i, '')
                .split('/')[0]
                ?.toLowerCase();
              if (!clean || !clean.includes('.')) return;
              if (!quickPresets.includes(clean)) {
                onUpdateQuickPresets([...quickPresets, clean].slice(0, 16));
              }
              setNewPreset('');
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={newPreset}
              onChange={(e) => setNewPreset(e.target.value)}
              placeholder="Add preset domain (e.g. coolmathgames.com)"
              spellCheck={false}
              className="flex-1 h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={!newPreset.trim() || quickPresets.length >= 16}
              className="h-8 px-3 rounded-md bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 disabled:opacity-50 text-xs font-semibold cursor-pointer"
            >
              Add
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {quickPresets.map((domain) => (
              <div
                key={domain}
                className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-md border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50 dark:bg-white/[0.02] text-xs font-mono text-zinc-700 dark:text-zinc-300"
              >
                <span>{domain}</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateQuickPresets(quickPresets.filter((p) => p !== domain))
                  }
                  aria-label={`Remove ${domain} preset`}
                  className="p-0.5 text-zinc-400 hover:text-rose-500 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>

          {/* Multi-Profile Workspace Switcher */}
          <div className="pt-3 border-t border-zinc-200/70 dark:border-white/[0.06] space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100">
              <FolderKanban className="h-3.5 w-3.5 text-blue-500" />
              <span>Workspace Profiles ({profiles.length})</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newProfileName.trim()) return;
                onSaveProfile(newProfileName.trim());
                setNewProfileName('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="Save current setup as profile (e.g. Library Wi-Fi)"
                className="flex-1 h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100"
              />
              <button
                type="submit"
                disabled={!newProfileName.trim()}
                className="h-8 px-3 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:border-blue-500/50 cursor-pointer"
              >
                Save Profile
              </button>
            </form>
            {profiles.length > 0 && (
              <div className="space-y-1">
                {profiles.map((prof) => (
                  <div
                    key={prof.id}
                    className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-md border border-zinc-200/70 dark:border-white/[0.06]"
                  >
                    <button
                      type="button"
                      onClick={() => onLoadProfile(prof)}
                      className="font-semibold text-zinc-800 dark:text-zinc-200 hover:text-blue-600 dark:hover:text-blue-400 truncate cursor-pointer"
                    >
                      {prof.name}
                      <span className="ml-2 font-normal text-zinc-400">
                        ({prof.overrides.length} rules · {prof.watchlist.length} pinned)
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProfile(prof.id)}
                      className="text-zinc-400 hover:text-rose-500 cursor-pointer"
                      aria-label={`Delete ${prof.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Cache Telemetry, Workspace Backup & Bookmarks.html Export */}
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-emerald-500 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Speed Engine Stats, Backup & Bookmarks Export
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Live 1,000-entry server cache telemetry plus workspace backup and browser bookmarks export.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadStats()}
              title="Refresh cache stats"
              className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-zinc-200/80 dark:border-white/[0.07] p-3">
              <div className="text-zinc-500 dark:text-zinc-400">Server Cache</div>
              <div className="mt-1 text-sm font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {serverStats
                  ? `${serverStats.cacheEntries}/${serverStats.maxCacheEntries}`
                  : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-zinc-200/80 dark:border-white/[0.07] p-3">
              <div className="text-zinc-500 dark:text-zinc-400">Cache Hit Rate</div>
              <div className="mt-1 text-sm font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {cacheHitRate}%
              </div>
            </div>
            <div className="rounded-lg border border-zinc-200/80 dark:border-white/[0.07] p-3">
              <div className="text-zinc-500 dark:text-zinc-400">Batch Limit</div>
              <div className="mt-1 text-sm font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {serverStats?.maxBatchUrls ?? 50} URLs
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleExportBackup}
              className="h-8 px-3 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:border-blue-500/50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON Backup</span>
            </button>

            <input
              ref={backupFileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportBackup}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => backupFileRef.current?.click()}
              className="h-8 px-3 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:border-blue-500/50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Restore Backup</span>
            </button>

            <button
              type="button"
              onClick={handleExportBookmarks}
              className="h-8 px-3 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:border-blue-500/50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BookMarked className="h-3.5 w-3.5" />
              <span>Export bookmarks.html</span>
            </button>
          </div>

          {backupMessage && (
            <div className="text-xs text-emerald-600 dark:text-emerald-400">
              {backupMessage}
            </div>
          )}
        </section>
      </div>

      {/* 5. 25-Category Lightspeed Filter Directory Explorer */}
      <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200/80 dark:border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-amber-500 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Lightspeed Filter Category Directory ({LIGHTSPEED_CATEGORY_DIRECTORY.length} Categories)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Reference guide to standard K-12 Lightspeed Filter categories — click any example site to test it live.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter categories by risk"
              value={catRiskFilter}
              onChange={(e) => setCatRiskFilter(e.target.value as 'all' | LightspeedCategoryRisk)}
              className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer"
            >
              <option value="all">All Risk Levels</option>
              <option value="blocked">Usually Blocked (Strict)</option>
              <option value="usually_blocked">Often Blocked</option>
              <option value="district_dependent">District Dependent</option>
              <option value="usually_allowed">Usually Allowed</option>
              <option value="uncategorized">Uncategorized</option>
            </select>

            <div className="relative w-48">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={catQuery}
                onChange={(e) => setCatQuery(e.target.value)}
                placeholder="Search categories…"
                className="w-full h-8 pl-8 pr-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-zinc-50 dark:bg-[#0A0D13] border-b border-zinc-200/80 dark:border-white/[0.07] text-zinc-500 dark:text-zinc-400">
                <th className="py-2.5 pl-5 pr-3 font-semibold">Category</th>
                <th className="py-2.5 px-3 font-semibold">Default K-12 Rule</th>
                <th className="py-2.5 pl-3 pr-5 font-semibold">Examples</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-white/[0.05]">
              {filteredCategories.map((cat) => (
                <tr key={cat.id}>
                  <td className="py-2.5 pl-5 pr-3 font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                    {cat.name}
                  </td>
                  <td className="py-2.5 px-3 text-zinc-600 dark:text-zinc-300">
                    {cat.k12Behavior}
                  </td>
                  <td className="py-2.5 pl-3 pr-5">
                    <div className="flex flex-wrap gap-2">
                      {cat.examples.map((ex) =>
                        ex.includes('.') && !ex.includes('*') && !ex.includes(' ') ? (
                          <button
                            key={ex}
                            type="button"
                            onClick={() => onTestDomainNow(ex)}
                            className="font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            {ex}
                          </button>
                        ) : (
                          <span key={ex} className="font-mono text-zinc-500 dark:text-zinc-400">
                            {ex}
                          </span>
                        ),
                      )}
                    </div>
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
 * TAB 7: Expanded Analytics (P50/P90/P99, Headers, CDN, TLD, Redirects & Leaderboards)
 * ========================================================================== */
interface AnalyticsDashboardPanelProps {
  history: CombinedLightspeedReport[];
  starredDomains: string[];
  watchlistDomains: string[];
  onInspectReport: (report: CombinedLightspeedReport) => void;
  onJumpToScanner: () => void;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function AnalyticsDashboardPanel({
  history,
  starredDomains,
  watchlistDomains,
  onInspectReport,
  onJumpToScanner,
}: AnalyticsDashboardPanelProps) {
  const [scope, setScope] = useState<'all' | 'starred' | 'watchlist'>('all');
  const [copiedSummary, setCopiedSummary] = useState(false);

  const scopedHistory = useMemo(() => {
    if (scope === 'starred') {
      const set = new Set(starredDomains.map((d) => d.toLowerCase()));
      return history.filter((h) => set.has(h.hostname.toLowerCase()));
    }
    if (scope === 'watchlist') {
      const set = new Set(watchlistDomains.map((d) => d.toLowerCase()));
      return history.filter((h) => set.has(h.hostname.toLowerCase()));
    }
    return history;
  }, [history, scope, starredDomains, watchlistDomains]);

  const stats = useMemo(() => {
    const total = scopedHistory.length;
    if (total === 0) {
      return null;
    }

    let blocked = 0;
    let likelyBlocked = 0;
    let dependent = 0;
    let allowed = 0;
    let offline = 0;
    let serverMsSum = 0;
    let deviceMsSum = 0;
    let deviceCount = 0;
    let httpsCount = 0;
    let hstsCount = 0;
    let cspCount = 0;
    let xctoCount = 0;
    let proxyNeedCount = 0;
    let dynamicHostCount = 0;
    let cachedCount = 0;
    let redirectedCount = 0;
    let redirectHopsSum = 0;
    let bothReachable = 0;
    let serverOnlyDeviceBlocked = 0;

    const catMap = new Map<string, { count: number; msSum: number }>();
    const cdnMap = new Map<string, number>();
    const tldMap = new Map<string, number>();

    for (const item of scopedHistory) {
      if (item.verdict === 'blocked_by_lightspeed') blocked += 1;
      else if (item.verdict === 'likely_blocked') likelyBlocked += 1;
      else if (item.verdict === 'district_dependent') dependent += 1;
      else if (item.verdict === 'likely_allowed') allowed += 1;
      else offline += 1;

      serverMsSum += item.server.latencyMs;
      if (item.clientProbe.latencyMs > 0) {
        deviceMsSum += item.clientProbe.latencyMs;
        deviceCount += 1;
      }
      if (item.server.tlsValid) httpsCount += 1;
      if (item.server.securityHeaders?.hsts) hstsCount += 1;
      if (item.server.securityHeaders?.cspPresent) cspCount += 1;
      if (item.server.securityHeaders?.xContentTypeOptions) xctoCount += 1;
      if (item.server.proxyRecommended) proxyNeedCount += 1;
      if (item.server.dynamicHostFlag) dynamicHostCount += 1;
      if (item.server.cached) cachedCount += 1;
      if (item.server.redirected) {
        redirectedCount += 1;
        redirectHopsSum += item.server.redirectCount;
      }
      if (item.server.httpOk && item.clientProbe.status === 'reachable') bothReachable += 1;
      if (item.server.httpOk && item.clientProbe.status !== 'reachable') serverOnlyDeviceBlocked += 1;

      const prevCat = catMap.get(item.server.lightspeedCategory) || { count: 0, msSum: 0 };
      catMap.set(item.server.lightspeedCategory, {
        count: prevCat.count + 1,
        msSum: prevCat.msSum + item.server.latencyMs,
      });

      const cdn = item.server.serverProvider || 'Standard';
      cdnMap.set(cdn, (cdnMap.get(cdn) ?? 0) + 1);

      const parts = item.hostname.split('.');
      const tld = parts.length >= 2 ? `.${parts[parts.length - 1]}` : 'other';
      tldMap.set(tld, (tldMap.get(tld) ?? 0) + 1);
    }

    const onlineOnly = scopedHistory.filter((h) => h.server.httpOk);
    const sortedLatencies = onlineOnly.map((h) => h.server.latencyMs).sort((a, b) => a - b);

    const categories = Array.from(catMap.entries())
      .map(([name, v]) => ({
        name,
        count: v.count,
        pct: Math.round((v.count / total) * 100),
        avgMs: Math.round(v.msSum / v.count),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const cdns = Array.from(cdnMap.entries())
      .map(([name, count]) => ({ name, count, pct: Math.round((count / total) * 100) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const tlds = Array.from(tldMap.entries())
      .map(([name, count]) => ({ name, count, pct: Math.round((count / total) * 100) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const fastest = [...onlineOnly].sort((a, b) => a.server.latencyMs - b.server.latencyMs).slice(0, 5);
    const slowest = [...onlineOnly].sort((a, b) => b.server.latencyMs - a.server.latencyMs).slice(0, 5);
    const topRedirected = [...scopedHistory]
      .filter((h) => h.server.redirectCount > 0)
      .sort((a, b) => b.server.redirectCount - a.server.redirectCount)
      .slice(0, 5);
    const deviceBottlenecks = [...onlineOnly]
      .filter((h) => h.clientProbe.status !== 'reachable' || h.clientProbe.latencyMs > h.server.latencyMs + 150)
      .sort((a, b) => b.clientProbe.latencyMs - a.clientProbe.latencyMs)
      .slice(0, 5);

    const avgServerMs = Math.round(serverMsSum / total);
    const avgDeviceMs = deviceCount > 0 ? Math.round(deviceMsSum / deviceCount) : 0;

    return {
      total,
      blockedPct: Math.round(((blocked + likelyBlocked) / total) * 100),
      allowedPct: Math.round((allowed / total) * 100),
      proxyNeedPct: Math.round((proxyNeedCount / total) * 100),
      avgServerMs,
      avgDeviceMs,
      deltaMs: Math.max(0, avgDeviceMs - avgServerMs),
      p50: percentile(sortedLatencies, 50),
      p90: percentile(sortedLatencies, 90),
      p99: percentile(sortedLatencies, 99),
      httpsPct: Math.round((httpsCount / total) * 100),
      hstsPct: Math.round((hstsCount / total) * 100),
      cspPct: Math.round((cspCount / total) * 100),
      xctoPct: Math.round((xctoCount / total) * 100),
      cachePct: Math.round((cachedCount / total) * 100),
      dynamicPct: Math.round((dynamicHostCount / total) * 100),
      redirectPct: Math.round((redirectedCount / total) * 100),
      avgRedirectHops: redirectedCount > 0 ? (redirectHopsSum / redirectedCount).toFixed(1) : '0.0',
      bothReachable,
      serverOnlyDeviceBlocked,
      verdicts: [
        { label: 'Blocked by Lightspeed', count: blocked, pct: Math.round((blocked / total) * 100), barClass: 'bg-rose-500' },
        { label: 'Likely Blocked', count: likelyBlocked, pct: Math.round((likelyBlocked / total) * 100), barClass: 'bg-amber-500' },
        { label: 'Depends on School', count: dependent, pct: Math.round((dependent / total) * 100), barClass: 'bg-sky-500' },
        { label: 'Allowed', count: allowed, pct: Math.round((allowed / total) * 100), barClass: 'bg-emerald-500' },
        { label: 'Offline', count: offline, pct: Math.round((offline / total) * 100), barClass: 'bg-zinc-400' },
      ],
      categories,
      cdns,
      tlds,
      fastest,
      slowest,
      topRedirected,
      deviceBottlenecks,
    };
  }, [scopedHistory]);

  const handleCopyBrief = async () => {
    if (!stats) return;
    const text = [
      `Lightspeed Block Checker Analytics Brief (${scope})`,
      `Sites Analyzed: ${stats.total}`,
      `Blocked/Flagged: ${stats.blockedPct}% · Allowed: ${stats.allowedPct}% · Proxy Needed: ${stats.proxyNeedPct}%`,
      `Latency: P50 ${stats.p50}ms · P90 ${stats.p90}ms · P99 ${stats.p99}ms (Avg Server ${stats.avgServerMs}ms vs Device ${stats.avgDeviceMs}ms)`,
      `Security Adoption: HTTPS ${stats.httpsPct}% · HSTS ${stats.hstsPct}% · CSP ${stats.cspPct}% · nosniff ${stats.xctoPct}%`,
      `Top Categories: ${stats.categories.slice(0, 4).map((c) => `${c.name} (${c.count})`).join(', ')}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-5">
      {/* Scope Switcher + Export Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] text-xs">
          {(
            [
              { id: 'all', label: `All Checked (${history.length})` },
              { id: 'starred', label: `Starred (${starredDomains.length})` },
              { id: 'watchlist', label: `Watchlist (${watchlistDomains.length})` },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setScope(opt.id)}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                scope === opt.id
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {stats && (
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => void handleCopyBrief()}
              className="h-8 px-3 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1017] text-zinc-700 dark:text-zinc-200 font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedSummary ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedSummary ? 'Copied Brief' : 'Copy Brief'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-8 px-3 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1017] text-zinc-700 dark:text-zinc-200 font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </button>
          </div>
        )}
      </div>

      {!stats ? (
        <section className="rounded-xl border border-dashed border-zinc-300 dark:border-white/[0.12] bg-white/60 dark:bg-[#0D1017]/60 px-6 py-12 text-center space-y-3">
          <BarChart3 className="h-7 w-7 text-zinc-400 mx-auto" />
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
            No Analytics Data in This Scope Yet
          </h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
            Check a few websites in the Scanner or run a Batch / Network Test to populate P50/P90/P99 latency percentiles, security adoption, CDN distribution, and leaderboards.
          </p>
          <button
            type="button"
            onClick={onJumpToScanner}
            className="h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            Go to Scanner
          </button>
        </section>
      ) : (
        <>
          {/* 6 KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-3.5">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Sites Analyzed</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                {stats.total}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-3.5">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Blocked / Flagged</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                {stats.blockedPct}%
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-3.5">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Allowed Rate</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {stats.allowedPct}%
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-3.5">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">P50 / P90 / P99</div>
              <div className="mt-1 text-xs font-bold font-mono tabular-nums text-zinc-950 dark:text-white leading-snug">
                {stats.p50} / {stats.p90} / {stats.p99} ms
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-3.5">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Device Overhead</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                +{stats.deltaMs} ms
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-3.5">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Proxy Needed</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {stats.proxyNeedPct}%
              </div>
            </div>
          </div>

          {/* Verdict Breakdown & Top Categories with Avg Latency */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Verdict & Reachability Breakdown
              </h2>
              <div className="space-y-2.5">
                {stats.verdicts.map((v) => (
                  <div key={v.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-700 dark:text-zinc-300">{v.label}</span>
                      <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {v.count} ({v.pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-zinc-100 dark:bg-white/[0.06] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${v.barClass}`}
                        style={{ width: `${Math.max(v.count > 0 ? 4 : 0, v.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="pt-2 border-t border-zinc-100 dark:border-white/[0.06] flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                <span>Device+Server Open: {stats.bothReachable}</span>
                <span>Public Open / Device Blocked: {stats.serverOnlyDeviceBlocked}</span>
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Top Lightspeed Categories & Avg Speed
              </h2>
              <div className="space-y-2.5">
                {stats.categories.map((cat) => (
                  <div key={cat.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-700 dark:text-zinc-300 truncate pr-2">
                        {cat.name}
                      </span>
                      <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                        {cat.count} ({cat.pct}%) · {cat.avgMs} ms
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-zinc-100 dark:bg-white/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-500"
                        style={{ width: `${Math.max(4, cat.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Security Adoption, CDN Distribution & TLD Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Security & Transport Adoption
              </h2>
              <div className="space-y-2 text-xs">
                {[
                  ['HTTPS / TLS', stats.httpsPct],
                  ['HSTS Enforced', stats.hstsPct],
                  ['CSP Header', stats.cspPct],
                  ['X-Content-Type-Options', stats.xctoPct],
                  ['Redirected URLs', stats.redirectPct],
                  ['Dynamic / Free Hosts', stats.dynamicPct],
                  ['Server Cache Hits', stats.cachePct],
                ].map(([label, pct]) => (
                  <div key={String(label)} className="flex items-center justify-between gap-2">
                    <span className="text-zinc-600 dark:text-zinc-400">{String(label)}</span>
                    <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                      {String(pct)}%
                    </span>
                  </div>
                ))}
                <div className="pt-1 border-t border-zinc-100 dark:border-white/[0.05] flex justify-between text-zinc-500">
                  <span>Avg Redirect Hops</span>
                  <span className="font-mono tabular-nums">{stats.avgRedirectHops}</span>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                CDN & Hosting Providers
              </h2>
              <div className="space-y-2 text-xs">
                {stats.cdns.map((c) => (
                  <div key={c.name} className="flex items-center justify-between gap-2">
                    <span className="text-zinc-700 dark:text-zinc-300 truncate">{c.name}</span>
                    <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                      {c.count} ({c.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Top-Level Domains (TLDs)
              </h2>
              <div className="space-y-2 text-xs">
                {stats.tlds.map((t) => (
                  <div key={t.name} className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                      {t.name}
                    </span>
                    <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                      {t.count} ({t.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Leaderboards: Fastest, Slowest, Top Redirected & Device Bottlenecks */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Fastest Responding Sites
              </h2>
              <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                {stats.fastest.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onInspectReport(item)}
                    className="w-full py-2 flex items-center justify-between gap-2 text-xs hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {item.hostname}
                      </span>
                      <span className={`text-[11px] ${getVerdictTextClass(item.verdict)}`}>
                        {getVerdictShortLabel(item.verdict)}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                      {item.server.latencyMs} ms
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Slowest Responding Sites
              </h2>
              <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                {stats.slowest.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onInspectReport(item)}
                    className="w-full py-2 flex items-center justify-between gap-2 text-xs hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {item.hostname}
                      </span>
                      <span className={`text-[11px] ${getVerdictTextClass(item.verdict)}`}>
                        {getVerdictShortLabel(item.verdict)}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400 shrink-0">
                      {item.server.latencyMs} ms
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {stats.topRedirected.length > 0 && (
              <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Top Redirected Domains
                </h2>
                <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                  {stats.topRedirected.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onInspectReport(item)}
                      className="w-full py-2 flex items-center justify-between gap-2 text-xs hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                    >
                      <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {item.hostname}
                      </span>
                      <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                        {item.server.redirectCount} hop{item.server.redirectCount === 1 ? '' : 's'}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {stats.deviceBottlenecks.length > 0 && (
              <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Device-Stalled / Filter Bottlenecks
                </h2>
                <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                  {stats.deviceBottlenecks.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onInspectReport(item)}
                      className="w-full py-2 flex items-center justify-between gap-2 text-xs hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                    >
                      <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {item.hostname}
                      </span>
                      <span className="font-mono tabular-nums text-rose-600 dark:text-rose-400 shrink-0">
                        {item.clientProbe.status === 'reachable'
                          ? `${item.clientProbe.latencyMs}ms device`
                          : 'Device Blocked'}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
