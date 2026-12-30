import { useEffect, useState } from 'react';
import {
  Activity,
  CalendarClock,
  Check,
  Compass,
  Copy,
  FileCode2,
  FolderSearch,
  Globe,
  Loader2,
  Lock,
  Network,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  formatDeepAuditText,
  isSafeHttpUrl,
  runDeepDomainAudit,
  runLatencySeriesTest,
  runPathProbe,
  runRdapLookup,
  type DeepDomainAuditResult,
  type LatencySeriesResult,
  type PathProbeItem,
  type RdapLookupResult,
} from '../../lib/lightspeedChecker';

interface LightspeedDeepAuditPanelProps {
  initialDomain?: string;
  onRunBlockCheck: (domain: string) => void;
  onOpenInBrowser: (url: string, title?: string) => void;
}

const AUDIT_PRESETS = ['wikipedia.org', 'khanacademy.org', 'github.com', 'poki.com'];

const PATH_PRESETS: Array<{ label: string; paths: string }> = [
  { label: 'Web Core', paths: '/, /about, /login, /docs, /blog, /help, /search' },
  { label: 'School / Portal', paths: '/, /student, /portal, /classroom, /login, /help, /resources' },
  { label: 'App & Games', paths: '/, /play, /games, /app, /api, /status, /embed' },
];

export function LightspeedDeepAuditPanel({
  initialDomain,
  onRunBlockCheck,
  onOpenInBrowser,
}: LightspeedDeepAuditPanelProps) {
  const [target, setTarget] = useState(initialDomain || 'wikipedia.org');
  const [auditing, setAuditing] = useState(false);
  const [audit, setAudit] = useState<DeepDomainAuditResult | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [copiedMode, setCopiedMode] = useState<'text' | 'json' | 'dns' | null>(null);

  // RDAP Domain Age Lookup
  const [rdapLoading, setRdapLoading] = useState(false);
  const [rdapResult, setRdapResult] = useState<RdapLookupResult | null>(null);
  const [rdapError, setRdapError] = useState<string | null>(null);

  // Subpage Path Prober
  const [pathsInput, setPathsInput] = useState(PATH_PRESETS[0].paths);
  const [pathLoading, setPathLoading] = useState(false);
  const [pathResults, setPathResults] = useState<PathProbeItem[]>([]);
  const [pathHost, setPathHost] = useState('');
  const [pathError, setPathError] = useState<string | null>(null);

  // Latency & Jitter Series
  const [sampleCount, setSampleCount] = useState<number>(4);
  const [pingLoading, setPingLoading] = useState(false);
  const [pingResult, setPingResult] = useState<LatencySeriesResult | null>(null);
  const [pingError, setPingError] = useState<string | null>(null);

  useEffect(() => {
    if (initialDomain && initialDomain !== target) {
      setTarget(initialDomain);
    }
  }, [initialDomain]);

  const handleRunAudit = async (overrideDomain?: string) => {
    const domain = (overrideDomain ?? target).trim();
    if (!domain) return;
    if (overrideDomain) setTarget(overrideDomain);
    setAuditing(true);
    setAuditError(null);
    const res = await runDeepDomainAudit(domain);
    setAuditing(false);
    if (!res.ok) {
      setAuditError(res.error);
      return;
    }
    setAudit(res.data);
  };

  const handleRunRdap = async () => {
    const domain = target.trim();
    if (!domain) return;
    setRdapLoading(true);
    setRdapError(null);
    const res = await runRdapLookup(domain);
    setRdapLoading(false);
    if (!res.ok) {
      setRdapError(res.error);
      setRdapResult(null);
      return;
    }
    setRdapResult(res.data);
  };

  const handleRunPathProbe = async () => {
    const domain = target.trim();
    if (!domain) return;
    const paths = pathsInput
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    setPathLoading(true);
    setPathError(null);
    const res = await runPathProbe(domain, paths);
    setPathLoading(false);
    if (!res.ok) {
      setPathError(res.error);
      return;
    }
    setPathHost(res.hostname);
    setPathResults(res.results);
  };

  const handleRunPingSeries = async () => {
    const domain = target.trim();
    if (!domain) return;
    setPingLoading(true);
    setPingError(null);
    const res = await runLatencySeriesTest(domain, sampleCount);
    setPingLoading(false);
    if (!res.ok) {
      setPingError(res.error);
      return;
    }
    setPingResult(res.data);
  };

  const copyText = async (content: string, mode: 'text' | 'json' | 'dns') => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const gradeColor = (grade: string) => {
    if (grade === 'A+' || grade === 'A') return 'text-emerald-600 dark:text-emerald-400';
    if (grade === 'B') return 'text-sky-600 dark:text-sky-400';
    if (grade === 'C') return 'text-amber-600 dark:text-amber-400';
    return 'text-rose-600 dark:text-rose-400';
  };

  return (
    <div className="space-y-5">
      {/* Top Deep Audit Input */}
      <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <div>
            <h2 className="text-base font-bold text-zinc-950 dark:text-white">
              Deep Domain Audit Lab (DNS, TLS, Headers, Tech Stack & Well-Known)
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Runs 16 parallel server checks to inspect DNS records, live SSL certificates, HTTP security grade, frameworks, trackers, and school-filter readiness.
            </p>
          </div>
          {audit && (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void copyText(formatDeepAuditText(audit), 'text')}
                className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedMode === 'text' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                <span>Copy Summary</span>
              </button>
              <button
                type="button"
                onClick={() => void copyText(JSON.stringify(audit, null, 2), 'json')}
                className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedMode === 'json' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <FileCode2 className="h-3.5 w-3.5" />}
                <span>Copy JSON</span>
              </button>
              <button
                type="button"
                onClick={() => onRunBlockCheck(audit.hostname)}
                className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-blue-600 dark:text-blue-400 hover:border-blue-500/50 inline-flex items-center gap-1 cursor-pointer"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>Block Check</span>
              </button>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRunAudit();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="Enter domain to deep-audit (e.g. wikipedia.org, github.com)"
              spellCheck={false}
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-sm font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={auditing || !target.trim()}
            className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {auditing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span>Running 16 Probes…</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Run Deep Audit</span>
              </>
            )}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-zinc-500 dark:text-zinc-400">Quick audit:</span>
          {AUDIT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={auditing}
              onClick={() => void handleRunAudit(preset)}
              className="px-2.5 py-1 rounded-md border border-zinc-200/80 dark:border-white/[0.08] font-mono text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
            >
              {preset}
            </button>
          ))}
        </div>

        {auditError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/[0.07] px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {auditError}
          </div>
        )}
      </section>

      {/* Deep Audit Results */}
      {audit && (
        <div className="space-y-5">
          {/* 4 KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-4">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Security Grade</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className={`text-2xl font-bold font-mono ${gradeColor(audit.headers.securityGrade)}`}>
                  {audit.headers.securityGrade}
                </span>
                <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {audit.headers.securityScore}/100
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-4">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">TLS Certificate</div>
              <div className="mt-1 text-sm font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                {audit.tls.available
                  ? audit.tls.expired
                    ? 'Expired'
                    : `${audit.tls.daysRemaining ?? '—'}d left`
                  : 'No HTTPS'}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {audit.tls.protocol || 'No TLS'} · {audit.tls.issuerOrg || audit.tls.issuerCn || 'Unknown CA'}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-4">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">DNS & Transport</div>
              <div className="mt-1 text-sm font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                {audit.dns.latencyMs} ms · {audit.dns.ipv6Ready ? 'IPv4+IPv6' : 'IPv4'}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {audit.headers.supportsHttp3 ? 'HTTP/3 QUIC' : 'HTTP/1.1–2'} · {audit.headers.upgradesHttpToHttps ? 'Auto-HTTPS' : 'No HTTP upgrade'}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-4">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">School Readiness</div>
              <div className="mt-1 text-sm font-bold text-zinc-950 dark:text-white truncate">
                {audit.lightspeedReadiness.category}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {audit.lightspeedReadiness.gradeSuitability}
              </div>
            </div>
          </div>

          {/* TLS Inspector + DNS Suite */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
              <div className="flex items-center gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
                <Lock className="h-4 w-4 text-emerald-500 shrink-0" />
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                  TLS Certificate & Cipher Inspector
                </h3>
              </div>

              {audit.tls.available ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">Trust Status</dt>
                    <dd className={`font-semibold ${audit.tls.authorized && !audit.tls.expired ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {audit.tls.expired
                        ? 'Expired Certificate'
                        : audit.tls.selfSigned
                          ? 'Self-Signed (Untrusted)'
                          : audit.tls.authorized
                            ? 'Trusted CA Chain'
                            : 'Unverified Chain'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">Protocol & Bits</dt>
                    <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                      {audit.tls.protocol || '—'} · {audit.tls.keyBits ? `${audit.tls.keyBits}-bit` : 'ECDSA/RSA'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">Subject CN</dt>
                    <dd className="font-mono text-zinc-900 dark:text-zinc-100 truncate">
                      {audit.tls.subjectCn || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">Issuer</dt>
                    <dd className="text-zinc-900 dark:text-zinc-100 truncate">
                      {audit.tls.issuerOrg || audit.tls.issuerCn || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">Cipher Suite</dt>
                    <dd className="font-mono text-zinc-800 dark:text-zinc-200 truncate">
                      {audit.tls.cipher || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">SAN Entries</dt>
                    <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                      {audit.tls.sanCount} host{audit.tls.sanCount === 1 ? '' : 's'}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-zinc-500 dark:text-zinc-400">Validity Window</dt>
                    <dd className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                      {audit.tls.validFrom || '—'} → {audit.tls.validTo || '—'}
                      {audit.tls.expiringSoon && (
                        <span className="ml-2 text-amber-600 dark:text-amber-400 font-sans font-semibold">
                          Expiring within 30 days
                        </span>
                      )}
                    </dd>
                  </div>
                  {audit.tls.fingerprint256 && (
                    <div className="col-span-2">
                      <dt className="text-zinc-500 dark:text-zinc-400">SHA-256 Fingerprint</dt>
                      <dd className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 truncate">
                        {audit.tls.fingerprint256}…
                      </dd>
                    </div>
                  )}
                </dl>
              ) : (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {audit.tls.error || 'No TLS certificate was available on port 443.'}
                </p>
              )}
            </section>

            {/* Full DNS Suite */}
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
                <div className="flex items-center gap-2">
                  <Network className="h-4 w-4 text-blue-500 shrink-0" />
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Public DNS Record Suite ({audit.baseDomain})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      [
                        `A: ${audit.dns.ipv4.join(', ') || 'none'}`,
                        `AAAA: ${audit.dns.ipv6.join(', ') || 'none'}`,
                        `NS: ${audit.dns.ns.join(', ') || 'none'}`,
                        `MX: ${audit.dns.mx.join(', ') || 'none'}`,
                        `SPF: ${audit.dns.spfSummary || 'none'}`,
                        `DMARC: ${audit.dns.dmarcSummary || 'none'}`,
                      ].join('\n'),
                      'dns',
                    )
                  }
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedMode === 'dns' ? 'Copied DNS' : 'Copy DNS'}
                </button>
              </div>

              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400 shrink-0">IPv4 (A)</dt>
                  <dd className="font-mono text-right text-zinc-900 dark:text-zinc-100 truncate">
                    {audit.dns.ipv4.join(', ') || 'None'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400 shrink-0">IPv6 (AAAA)</dt>
                  <dd className="font-mono text-right text-zinc-900 dark:text-zinc-100 truncate">
                    {audit.dns.ipv6.length > 0 ? audit.dns.ipv6.slice(0, 2).join(', ') : 'None'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400 shrink-0">Nameservers (NS)</dt>
                  <dd className="font-mono text-right text-zinc-800 dark:text-zinc-200 truncate">
                    {audit.dns.ns.slice(0, 3).join(', ') || 'None'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400 shrink-0">Mail (MX)</dt>
                  <dd className="font-mono text-right text-zinc-800 dark:text-zinc-200 truncate">
                    {audit.dns.mx.slice(0, 2).join(', ') || 'None'}
                  </dd>
                </div>
                {audit.dns.cname.length > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-zinc-500 dark:text-zinc-400 shrink-0">CNAME Alias</dt>
                    <dd className="font-mono text-right text-zinc-800 dark:text-zinc-200 truncate">
                      {audit.dns.cname.join(', ')}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400 shrink-0">Email Auth (SPF / DMARC)</dt>
                  <dd className="font-mono text-right text-zinc-900 dark:text-zinc-100">
                    SPF {audit.dns.hasSpf ? 'Present' : 'Missing'} · DMARC {audit.dns.hasDmarc ? 'Present' : 'Missing'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400 shrink-0">CAA / TXT Records</dt>
                  <dd className="font-mono tabular-nums text-right text-zinc-800 dark:text-zinc-200">
                    {audit.dns.caa.length} CAA · {audit.dns.txtCount} TXT
                  </dd>
                </div>
              </dl>
            </section>
          </div>

          {/* Full Security Headers Matrix + Tech Stack & Discovery */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
              <div className="flex items-center gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
                <ShieldCheck className="h-4 w-4 text-sky-500 shrink-0" />
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                  HTTP Security Headers & Cookie Matrix
                </h3>
              </div>

              <div className="divide-y divide-zinc-100 dark:divide-white/[0.05] text-xs">
                {[
                  ['HSTS', audit.headers.hsts ? 'Enabled' : 'Missing', Boolean(audit.headers.hsts)],
                  ['Content-Security-Policy', audit.headers.cspPresent ? 'Present' : 'Missing', audit.headers.cspPresent],
                  ['X-Frame-Options', audit.headers.xFrameOptions || 'Not set', Boolean(audit.headers.xFrameOptions)],
                  ['X-Content-Type-Options', audit.headers.xContentTypeOptions || 'Missing', Boolean(audit.headers.xContentTypeOptions)],
                  ['Referrer-Policy', audit.headers.referrerPolicy || 'Not set', Boolean(audit.headers.referrerPolicy)],
                  ['Permissions-Policy', audit.headers.permissionsPolicy ? 'Present' : 'Missing', audit.headers.permissionsPolicy],
                  ['Cross-Origin (COOP/COEP/CORP)', [audit.headers.coop, audit.headers.coep, audit.headers.corp].filter(Boolean).join(' / ') || 'None', Boolean(audit.headers.coop || audit.headers.corp)],
                  ['CORS / Compression / ETag', `${audit.headers.cors || 'Restricted'} · ${audit.headers.contentEncoding || 'plain'} · ETag ${audit.headers.etagPresent ? 'Yes' : 'No'}`, true],
                  [
                    'Cookies Flags',
                    audit.headers.cookieSummary.count === 0
                      ? 'No Set-Cookie headers'
                      : `${audit.headers.cookieSummary.count} cookie(s) · Secure:${audit.headers.cookieSummary.secure ? 'Y' : 'N'} · HttpOnly:${audit.headers.cookieSummary.httpOnly ? 'Y' : 'N'} · SameSite:${audit.headers.cookieSummary.sameSite ? 'Y' : 'N'}`,
                    audit.headers.cookieSummary.secure && audit.headers.cookieSummary.httpOnly,
                  ],
                ].map(([label, val, good]) => (
                  <div key={String(label)} className="py-1.5 flex items-center justify-between gap-3">
                    <span className="text-zinc-500 dark:text-zinc-400">{String(label)}</span>
                    <span className={`font-mono text-right truncate max-w-[60%] ${good ? 'text-zinc-900 dark:text-zinc-100' : 'text-amber-600 dark:text-amber-400'}`}>
                      {String(val)}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Tech Stack, Trackers & Well-Known Discovery */}
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
              <div className="flex items-center gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
                <Globe className="h-4 w-4 text-blue-500 shrink-0" />
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Tech Stack, Trackers & Well-Known Files
                </h3>
              </div>

              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400">CDN / Edge Server</dt>
                  <dd className="font-semibold text-zinc-900 dark:text-zinc-100 text-right">
                    {audit.techStack.cdnProvider}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400">Frameworks / CMS</dt>
                  <dd className="text-zinc-900 dark:text-zinc-100 text-right">
                    {audit.techStack.frameworks.join(', ') || 'Standard HTML / Custom'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400">Analytics & Trackers</dt>
                  <dd className="text-zinc-800 dark:text-zinc-200 text-right">
                    {audit.techStack.trackers.join(', ') || 'None detected'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400">DOM Complexity</dt>
                  <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100 text-right">
                    {audit.techStack.scriptCount} scripts · {audit.techStack.iframeCount} iframes · {audit.techStack.stylesheetCount} CSS
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400">SEO & Meta</dt>
                  <dd className="font-mono text-zinc-800 dark:text-zinc-200 text-right">
                    OG:{audit.techStack.hasOpenGraph ? 'Y' : 'N'} · Twitter:{audit.techStack.hasTwitterCard ? 'Y' : 'N'} · Viewport:{audit.techStack.hasViewportMeta ? 'Y' : 'N'} · Lang:{audit.techStack.htmlLang || '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400">Real-Time Signals</dt>
                  <dd className="text-zinc-800 dark:text-zinc-200 text-right">
                    {audit.lightspeedReadiness.realtimeSignals.join(', ') || 'Standard HTTP'}
                  </dd>
                </div>
                <div className="pt-2 border-t border-zinc-100 dark:border-white/[0.05] grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div className={audit.discovery.robotsTxt.present ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400'}>
                    robots.txt: {audit.discovery.robotsTxt.present ? `Yes (${audit.discovery.robotsTxt.disallowCount} disallow)` : 'No'}
                  </div>
                  <div className={audit.discovery.sitemapXml ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400'}>
                    sitemap.xml: {audit.discovery.sitemapXml ? 'Found' : 'Not found'}
                  </div>
                  <div className={audit.discovery.securityTxt ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400'}>
                    security.txt: {audit.discovery.securityTxt ? 'Found' : 'Not found'}
                  </div>
                  <div className={audit.discovery.manifestJson ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400'}>
                    manifest.json (PWA): {audit.discovery.manifestJson ? 'Found' : 'Not found'}
                  </div>
                </div>
              </dl>
            </section>
          </div>
        </div>
      )}

      {/* 3 Dedicated Deep Lab Utilities: RDAP Domain Age, Subpage Path Prober, Latency Jitter Series */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* RDAP Domain Age & Registration Lookup */}
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-amber-500 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                  RDAP Domain Age & Newly-Seen Risk
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Domains under 90 days old are commonly auto-blocked by Lightspeed.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={rdapLoading || !target.trim()}
              onClick={() => void handleRunRdap()}
              className="h-8 px-3 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {rdapLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span>Lookup RDAP</span>
            </button>
          </div>

          {rdapError && (
            <div className="text-xs text-rose-600 dark:text-rose-400">{rdapError}</div>
          )}

          {rdapResult ? (
            <div className="space-y-2.5 text-xs">
              {rdapResult.newlyRegisteredRisk && (
                <div className="rounded-lg border border-amber-500/35 bg-amber-500/[0.08] px-3 py-2 text-amber-800 dark:text-amber-300 font-medium">
                  Newly Registered Risk: Domain is under 90 days old ({rdapResult.ageDays}d) — Lightspeed often auto-blocks newly seen domains.
                </div>
              )}
              <dl className="grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">Base Domain</dt>
                  <dd className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{rdapResult.baseDomain}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">Domain Age</dt>
                  <dd className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                    {rdapResult.ageDays !== null
                      ? `${rdapResult.ageDays.toLocaleString()} days (${(rdapResult.ageDays / 365.25).toFixed(1)} yrs)`
                      : 'Unavailable'}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">Registrar</dt>
                  <dd className="text-zinc-800 dark:text-zinc-200 truncate">{rdapResult.registrar || 'Not disclosed'}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">DNSSEC</dt>
                  <dd className="font-mono text-zinc-800 dark:text-zinc-200">
                    {rdapResult.dnssecSigned ? 'Signed' : 'Unsigned'}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">Registered</dt>
                  <dd className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                    {rdapResult.createdAt ? rdapResult.createdAt.slice(0, 10) : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">Expires</dt>
                  <dd className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                    {rdapResult.expiresAt ? rdapResult.expiresAt.slice(0, 10) : '—'}
                  </dd>
                </div>
              </dl>
            </div>
          ) : (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Click <span className="font-semibold text-zinc-800 dark:text-zinc-200">Lookup RDAP</span> to query public registration age, registrar, and DNSSEC status for <span className="font-mono">{target || 'your domain'}</span>.
            </p>
          )}
        </section>

        {/* Multi-Sample Latency & Jitter Benchmarker */}
        <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-500 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Live Latency & Jitter Benchmarker
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Runs sequential live probes to measure Min, Avg, Max, and Jitter.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Ping sample count"
                value={sampleCount}
                onChange={(e) => setSampleCount(Number(e.target.value))}
                className="h-8 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#080A0F] text-xs font-mono text-zinc-800 dark:text-zinc-200"
              >
                <option value={2}>2 runs</option>
                <option value={3}>3 runs</option>
                <option value={4}>4 runs</option>
                <option value={5}>5 runs</option>
              </select>
              <button
                type="button"
                disabled={pingLoading || !target.trim()}
                onClick={() => void handleRunPingSeries()}
                className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {pingLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
                <span>Benchmark</span>
              </button>
            </div>
          </div>

          {pingError && <div className="text-xs text-rose-600 dark:text-rose-400">{pingError}</div>}

          {pingResult ? (
            <div className="space-y-3">
              <div className="grid grid-cols-5 gap-2 text-center text-xs font-mono tabular-nums">
                <div className="rounded-md border border-zinc-200/80 dark:border-white/[0.07] py-1.5">
                  <div className="text-[11px] font-sans text-zinc-500">Min</div>
                  <div className="font-bold text-emerald-600 dark:text-emerald-400">{pingResult.minMs}ms</div>
                </div>
                <div className="rounded-md border border-zinc-200/80 dark:border-white/[0.07] py-1.5">
                  <div className="text-[11px] font-sans text-zinc-500">Avg</div>
                  <div className="font-bold text-zinc-900 dark:text-zinc-100">{pingResult.avgMs}ms</div>
                </div>
                <div className="rounded-md border border-zinc-200/80 dark:border-white/[0.07] py-1.5">
                  <div className="text-[11px] font-sans text-zinc-500">Max</div>
                  <div className="font-bold text-amber-600 dark:text-amber-400">{pingResult.maxMs}ms</div>
                </div>
                <div className="rounded-md border border-zinc-200/80 dark:border-white/[0.07] py-1.5">
                  <div className="text-[11px] font-sans text-zinc-500">Jitter</div>
                  <div className="font-bold text-sky-600 dark:text-sky-400">±{pingResult.jitterMs}ms</div>
                </div>
                <div className="rounded-md border border-zinc-200/80 dark:border-white/[0.07] py-1.5">
                  <div className="text-[11px] font-sans text-zinc-500">Pass</div>
                  <div className="font-bold text-zinc-900 dark:text-zinc-100">{pingResult.successRatePct}%</div>
                </div>
              </div>

              <div className="space-y-1.5">
                {pingResult.samples.map((s) => {
                  const pct = pingResult.maxMs > 0 ? Math.max(10, Math.round((s.latencyMs / pingResult.maxMs) * 100)) : 10;
                  return (
                    <div key={s.index} className="flex items-center gap-2 text-xs font-mono tabular-nums">
                      <span className="text-zinc-400 w-7">#{s.index}</span>
                      <div className="flex-1 h-2 rounded-full bg-zinc-100 dark:bg-white/[0.06] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${s.ok ? 'bg-blue-500' : 'bg-rose-500'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-14 text-right text-zinc-700 dark:text-zinc-300">{s.latencyMs}ms</span>
                      <span className="w-10 text-right text-zinc-500">{s.status ?? 'ERR'}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Run a multi-sample live ping series to verify whether response latency on <span className="font-mono">{target || 'your domain'}</span> is stable or spiking.
            </p>
          )}
        </section>
      </div>

      {/* Subpage Path Prober */}
      <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <div className="flex items-center gap-2">
            <FolderSearch className="h-4 w-4 text-blue-500 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                Subpage Path Prober (Up to 10 Paths)
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Check which subpaths on a domain return 200 OK vs redirect or 404 — helpful when specific sections are filtered.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={pathLoading || !target.trim()}
            onClick={() => void handleRunPathProbe()}
            className="h-8 px-3.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {pathLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderSearch className="h-3.5 w-3.5" />}
            <span>Probe Paths</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-zinc-500 dark:text-zinc-400">Path sets:</span>
          {PATH_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setPathsInput(p.paths)}
              className="px-2 py-0.5 rounded border border-zinc-200/80 dark:border-white/[0.08] text-zinc-700 dark:text-zinc-300 hover:border-blue-500/50 cursor-pointer"
            >
              {p.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={pathsInput}
          onChange={(e) => setPathsInput(e.target.value)}
          placeholder="/, /about, /login, /docs, /blog, /help, /play"
          spellCheck={false}
          className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50/70 dark:bg-[#080A0F] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
        />

        {pathError && <div className="text-xs text-rose-600 dark:text-rose-400">{pathError}</div>}

        {pathResults.length > 0 && (
          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] border border-zinc-200/80 dark:border-white/[0.07] rounded-lg overflow-hidden text-xs">
            {pathResults.map((row) => (
              <div key={row.path} className="flex items-center justify-between gap-3 px-3.5 py-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {pathHost}
                    {row.path}
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      row.ok
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {row.status ? `HTTP ${row.status}` : 'Unreachable'}
                  </span>
                  {row.redirected && (
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate hidden sm:inline">
                      → {row.finalUrl}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  <span>{row.latencyMs}ms</span>
                  {row.ok && isSafeHttpUrl(row.finalUrl) && (
                    <button
                      type="button"
                      onClick={() => onOpenInBrowser(row.finalUrl, `${pathHost}${row.path}`)}
                      className="font-sans text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Compass className="h-3 w-3" />
                      <span>Open</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
