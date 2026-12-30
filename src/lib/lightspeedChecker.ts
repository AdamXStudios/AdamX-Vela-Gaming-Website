import { matchesDomainRulePattern } from './lightspeedFeatures';

export type LightspeedCategoryRisk =
  | 'blocked'
  | 'usually_blocked'
  | 'district_dependent'
  | 'usually_allowed'
  | 'uncategorized';

export type LightspeedPolicyProfile = 'strict' | 'standard' | 'relaxed';

export interface RedirectHop {
  url: string;
  status: number;
}

export interface AlternativeSuggestion {
  domain: string;
  label: string;
  note: string;
}

export interface SecurityHeadersSummary {
  hsts: boolean;
  xContentTypeOptions: boolean;
  referrerPolicy: string | null;
  cspPresent: boolean;
}

export interface LightspeedServerResult {
  ok: boolean;
  input: string;
  normalizedUrl: string;
  hostname: string;
  dnsOk: boolean;
  dnsRecordCount?: number;
  ipFamilies?: string[];
  httpOk: boolean;
  statusCode: number | null;
  latencyMs: number;
  finalUrl: string;
  redirected: boolean;
  redirectCount: number;
  redirectChain?: RedirectHop[];
  tlsValid: boolean;
  serverProvider?: string;
  contentType?: string;
  framePolicy?: string;
  securityHeaders?: SecurityHeadersSummary;
  pageTitle: string;
  pageDescription: string;
  lightspeedCategory: string;
  categoryRisk: LightspeedCategoryRisk;
  lightspeedPolicyNote: string;
  blockPageDetected: boolean;
  blockPageReason: string | null;
  iframeBlocked: boolean;
  dynamicHostFlag: boolean;
  proxyRecommended: boolean;
  suggestedAlternatives?: AlternativeSuggestion[];
  cached: boolean;
  checkedAt: number;
  reasons: string[];
  error?: string;
}

export type ClientProbeStatus =
  | 'reachable'
  | 'blocked_or_unreachable'
  | 'timeout'
  | 'skipped';

export interface ClientProbeResult {
  status: ClientProbeStatus;
  latencyMs: number;
  detail: string;
}

export type LightspeedVerdict =
  | 'blocked_by_lightspeed'
  | 'likely_blocked'
  | 'district_dependent'
  | 'likely_allowed'
  | 'site_offline';

export interface CombinedLightspeedReport {
  id: string;
  input: string;
  normalizedUrl: string;
  hostname: string;
  verdict: LightspeedVerdict;
  verdictLabel: string;
  verdictSummary: string;
  server: LightspeedServerResult;
  clientProbe: ClientProbeResult;
  reasons: string[];
  checkedAt: number;
}

export type WatchlistGroup = 'General' | 'School' | 'Games' | 'Research' | 'Mirrors';

export interface WatchlistEntry {
  domain: string;
  addedAt: number;
  group?: WatchlistGroup;
  scanCount?: number;
  allowedCount?: number;
  lastVerdict?: LightspeedVerdict;
  previousVerdict?: LightspeedVerdict;
  lastCheckedAt?: number;
  lastReport?: CombinedLightspeedReport;
}

export interface WatchlistChangeEvent {
  id: string;
  domain: string;
  fromVerdict: LightspeedVerdict;
  toVerdict: LightspeedVerdict;
  detectedAt: number;
}

export interface NetworkCanaryItem {
  domain: string;
  categoryLabel: string;
  report: CombinedLightspeedReport;
}

export interface NetworkEnvironmentResult {
  mode: 'quick' | 'extended' | 'full16';
  status: 'filtered_school' | 'partially_filtered' | 'unfiltered' | 'inconclusive';
  headline: string;
  summary: string;
  checkedAt: number;
  canaries: NetworkCanaryItem[];
}

export interface DohTestResult {
  checkedAt: number;
  cloudflareReachable: boolean;
  cloudflareLatencyMs: number;
  googleReachable: boolean;
  googleLatencyMs: number;
}

export interface CustomDomainOverride {
  domain: string;
  rule: 'allow' | 'block';
  note: string;
  addedAt: number;
}

export interface SubdomainScanResult {
  baseDomain: string;
  mode: 'standard' | 'extended';
  scannedCount: number;
  foundCount: number;
  reports: CombinedLightspeedReport[];
}

export interface ServerCheckerStats {
  cacheEntries: number;
  maxCacheEntries: number;
  cacheTtlSec: number;
  maxBatchUrls: number;
}

export interface DeepDomainAuditResult {
  ok: true;
  hostname: string;
  baseDomain: string;
  auditedAt: number;
  totalLatencyMs: number;
  dns: {
    latencyMs: number;
    ipv4: string[];
    ipv6: string[];
    mx: string[];
    ns: string[];
    cname: string[];
    caa: string[];
    txtCount: number;
    hasSpf: boolean;
    spfSummary: string | null;
    hasDmarc: boolean;
    dmarcSummary: string | null;
    ipv6Ready: boolean;
  };
  tls: {
    available: boolean;
    authorized: boolean;
    protocol: string | null;
    cipher: string | null;
    subjectCn: string | null;
    issuerOrg: string | null;
    issuerCn: string | null;
    validFrom: string | null;
    validTo: string | null;
    daysRemaining: number | null;
    expired: boolean;
    expiringSoon: boolean;
    selfSigned: boolean;
    sanCount: number;
    keyBits: number | null;
    fingerprint256: string | null;
    error?: string;
  };
  headers: {
    statusCode: number | null;
    securityScore: number;
    securityGrade: string;
    hsts: string | null;
    cspPresent: boolean;
    xFrameOptions: string | null;
    xContentTypeOptions: string | null;
    referrerPolicy: string | null;
    permissionsPolicy: boolean;
    coop: string | null;
    coep: string | null;
    corp: string | null;
    cors: string | null;
    cacheControl: string | null;
    contentEncoding: string | null;
    server: string | null;
    poweredBy: string | null;
    etagPresent: boolean;
    supportsHttp3: boolean;
    upgradesHttpToHttps: boolean;
    cookieSummary: {
      count: number;
      secure: boolean;
      httpOnly: boolean;
      sameSite: boolean;
    };
  };
  techStack: {
    cdnProvider: string;
    frameworks: string[];
    trackers: string[];
    scriptCount: number;
    iframeCount: number;
    stylesheetCount: number;
    hasOpenGraph: boolean;
    hasTwitterCard: boolean;
    hasViewportMeta: boolean;
    hasCanonical: boolean;
    hasServiceWorker: boolean;
    hasWebSocketHint: boolean;
    hasWebRtcHint: boolean;
    htmlLang: string | null;
  };
  discovery: {
    robotsTxt: {
      present: boolean;
      disallowCount: number;
      sitemapCount: number;
    };
    sitemapXml: boolean;
    securityTxt: boolean;
    adsTxt: boolean;
    manifestJson: boolean;
  };
  lightspeedReadiness: {
    category: string;
    risk: LightspeedCategoryRisk;
    gradeSuitability: string;
    dynamicHostFlag: boolean;
    smartPlayEligible: boolean;
    cipaSensitive: boolean;
    realtimeSignals: string[];
  };
}

export interface PathProbeItem {
  path: string;
  url: string;
  ok: boolean;
  status: number | null;
  finalUrl: string;
  redirected: boolean;
  latencyMs: number;
}

export interface RdapLookupResult {
  ok: true;
  baseDomain: string;
  registrar: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  updatedAt: string | null;
  ageDays: number | null;
  newlyRegisteredRisk: boolean;
  dnssecSigned: boolean;
  statuses: string[];
}

export interface LatencySeriesResult {
  ok: true;
  hostname: string;
  sampleCount: number;
  minMs: number;
  avgMs: number;
  maxMs: number;
  jitterMs: number;
  successRatePct: number;
  samples: Array<{ index: number; ok: boolean; status: number | null; latencyMs: number }>;
}

export interface BellScheduleConfig {
  start: string;
  end: string;
}

export interface WorkspaceProfileSnapshot {
  id: string;
  name: string;
  policyProfile: LightspeedPolicyProfile;
  districtPresetId: string;
  overrides: CustomDomainOverride[];
  watchlist: WatchlistEntry[];
  quickPresets: string[];
  savedAt: number;
}

export type HistorySortKey = 'newest' | 'fastest' | 'slowest' | 'risk' | 'domain';

export const DEFAULT_QUICK_PRESETS = [
  'poki.com',
  'youtube.com',
  'discord.com',
  'crazygames.com',
  'roblox.com',
  'now.gg',
  'khanacademy.org',
  'wikipedia.org',
];

const HISTORY_STORAGE_KEY = 'adamx_lightspeed_history_v1';
const WATCHLIST_STORAGE_KEY = 'adamx_lightspeed_watchlist_v1';
const WATCHLIST_CHANGELOG_KEY = 'adamx_lightspeed_watchlist_log_v1';
const POLICY_STORAGE_KEY = 'adamx_lightspeed_policy_v1';
const DENSITY_STORAGE_KEY = 'adamx_lightspeed_density_v1';
const OVERRIDES_STORAGE_KEY = 'adamx_lightspeed_overrides_v1';
const NOTES_STORAGE_KEY = 'adamx_lightspeed_notes_v1';
const TAGS_STORAGE_KEY = 'adamx_lightspeed_tags_v1';
const STARRED_STORAGE_KEY = 'adamx_lightspeed_starred_v1';
const PRESETS_STORAGE_KEY = 'adamx_lightspeed_presets_v1';
const DISTRICT_PRESET_KEY = 'adamx_lightspeed_district_v1';
const BELL_SCHEDULE_KEY = 'adamx_lightspeed_bell_v1';
const WORKSPACE_PROFILES_KEY = 'adamx_lightspeed_profiles_v1';

const MAX_HISTORY_ITEMS = 250;
const MAX_WATCHLIST_ITEMS = 50;
const CLIENT_PROBE_TIMEOUT_MS = 4_000;

export function cleanPastedUrl(rawInput: string): string {
  let text = rawInput
    .trim()
    .replace(/^view-source:/i, '')
    .replace(/^["'`(<[]+/, '')
    .replace(/["'`>)\],.;!?]+$/, '')
    .trim();

  if (!text) return '';

  if (/\s/.test(text)) {
    const match = text.match(/https?:\/\/[^\s"'<>]+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s"'<>]*)?/i);
    if (match) {
      text = match[0].replace(/[),.;!?]+$/, '');
    }
  }

  try {
    const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(text) ? text : `https://${text}`;
    const parsed = new URL(withProto);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const toDelete: string[] = [];
      parsed.searchParams.forEach((_v, k) => {
        if (/^(utm_|fbclid|gclid|si|ref_src)/i.test(k)) {
          toDelete.push(k);
        }
      });
      toDelete.forEach((k) => parsed.searchParams.delete(k));
      parsed.hash = '';
      if (
        !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(text) &&
        parsed.pathname === '/' &&
        !parsed.search
      ) {
        return parsed.hostname.toLowerCase();
      }
      return parsed.toString();
    }
  } catch {
    // Fallback to raw trimmed string for server validation message
  }

  return text;
}

export function parseBatchDomainsFromText(rawText: string, maxItems = 20): string[] {
  const tokens = rawText
    .split(/[\n,;\t]+/)
    .map((part) => cleanPastedUrl(part))
    .filter((item) => item.length > 0 && item.includes('.'));

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of tokens) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item);
      if (unique.length >= maxItems) break;
    }
  }
  return unique;
}

export function normalizeClientInputUrl(rawInput: string): string | null {
  const cleaned = cleanPastedUrl(rawInput);
  if (!cleaned || cleaned.length > 512) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(cleaned)
    ? cleaned
    : `https://${cleaned}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname.includes('.')) return null;
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function runClientBrowserProbe(
  rawUrl: string,
  externalSignal?: AbortSignal,
): Promise<ClientProbeResult> {
  const normalized = normalizeClientInputUrl(rawUrl);
  if (!normalized) {
    return {
      status: 'skipped',
      latencyMs: 0,
      detail: 'Skipped local browser check (invalid URL).',
    };
  }

  let probeOrigin: string;
  try {
    const parsed = new URL(normalized);
    probeOrigin = parsed.origin;
  } catch {
    return {
      status: 'skipped',
      latencyMs: 0,
      detail: 'Skipped local browser check.',
    };
  }

  const startedAt = performance.now();
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      return { status: 'skipped', latencyMs: 0, detail: 'Check canceled.' };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId = window.setTimeout(() => controller.abort(), CLIENT_PROBE_TIMEOUT_MS);

  try {
    await fetch(`${probeOrigin}/?_lschk=${Date.now()}`, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });

    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    return {
      status: 'reachable',
      latencyMs,
      detail: `Your browser reached ${new URL(probeOrigin).hostname} directly in ${latencyMs} ms.`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    if (externalSignal?.aborted) {
      return { status: 'skipped', latencyMs, detail: 'Check canceled.' };
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        status: 'timeout',
        latencyMs,
        detail: `Connection timed out from your device after ${(CLIENT_PROBE_TIMEOUT_MS / 1000).toFixed(0)}s (often caused by a silent firewall or Lightspeed DNS drop).`,
      };
    }

    return {
      status: 'blocked_or_unreachable',
      latencyMs,
      detail:
        'Your browser could not connect directly (blocked by Lightspeed Filter, extension, or network DNS).',
    };
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export function applyPolicyAndOverridesToReport(
  report: CombinedLightspeedReport,
  profile: LightspeedPolicyProfile,
  overrides: CustomDomainOverride[] = [],
): CombinedLightspeedReport {
  // 1. Check Custom School Overrides first (exact, parent, wildcard *.games.*, or re: pattern)
  const matchedOverride = overrides.find((o) =>
    matchesDomainRulePattern(report.hostname, o.domain),
  );

  if (matchedOverride) {
    if (matchedOverride.rule === 'block') {
      return {
        ...report,
        verdict: 'blocked_by_lightspeed',
        verdictLabel: 'Blocked (Custom School Rule)',
        verdictSummary: matchedOverride.note
          ? `Marked blocked by your custom district rule: ${matchedOverride.note}`
          : 'Marked blocked by your saved Custom School Override list.',
        reasons: [
          `Matched Custom School Override (Block): ${matchedOverride.domain}`,
          ...report.reasons,
        ],
      };
    }
    return {
      ...report,
      verdict: 'likely_allowed',
      verdictLabel: 'Allowed (Custom School Rule)',
      verdictSummary: matchedOverride.note
        ? `Marked allowed by your custom district rule: ${matchedOverride.note}`
        : 'Marked allowed by your saved Custom School Override list.',
      reasons: [
        `Matched Custom School Override (Allow): ${matchedOverride.domain}`,
        ...report.reasons,
      ],
    };
  }

  // 2. Apply Policy Strictness Simulator
  if (
    profile === 'standard' ||
    report.verdict === 'blocked_by_lightspeed' ||
    report.verdict === 'site_offline'
  ) {
    return report;
  }

  const risk = report.server.categoryRisk;

  if (profile === 'strict') {
    if (risk === 'uncategorized' || risk === 'district_dependent') {
      return {
        ...report,
        verdict: 'likely_blocked',
        verdictLabel: 'Likely Blocked (Strict K-12)',
        verdictSummary: `Under Strict K-12 policy, "${report.server.lightspeedCategory}" sites are normally blocked unless explicitly whitelisted by IT.`,
      };
    }
    return report;
  }

  if (profile === 'relaxed') {
    if (
      risk === 'usually_blocked' ||
      risk === 'district_dependent' ||
      risk === 'uncategorized'
    ) {
      return {
        ...report,
        verdict: 'district_dependent',
        verdictLabel: 'Often Allowed (After-School)',
        verdictSummary: `Under After-School / Relaxed Lightspeed rules, "${report.server.lightspeedCategory}" sites are often permitted outside class hours.`,
      };
    }
  }

  return report;
}

export function combineServerAndClientCheck(
  server: LightspeedServerResult,
  clientProbe: ClientProbeResult,
): CombinedLightspeedReport {
  const reasons = [...server.reasons];
  const deviceBlocked =
    clientProbe.status === 'blocked_or_unreachable' || clientProbe.status === 'timeout';
  const deviceReachable = clientProbe.status === 'reachable';

  let verdict: LightspeedVerdict;
  let verdictLabel: string;
  let verdictSummary: string;

  if (server.blockPageDetected) {
    verdict = 'blocked_by_lightspeed';
    verdictLabel = 'Blocked by Lightspeed';
    verdictSummary =
      'A Lightspeed Filter block page or redirect was detected for this website.';
  } else if (!server.dnsOk || (!server.httpOk && !deviceReachable)) {
    verdict = 'site_offline';
    verdictLabel = 'Site Offline / Unreachable';
    verdictSummary =
      'The website itself did not respond on the public internet, so it appears down or mistyped rather than Lightspeed-blocked.';
    reasons.push(clientProbe.detail);
  } else if (server.httpOk && deviceBlocked) {
    verdict = 'blocked_by_lightspeed';
    verdictLabel = 'Blocked on Your Network';
    verdictSummary =
      'This website is online publicly, but your current device/network could not reach it directly — a strong live indicator of a Lightspeed Filter or school DNS block.';
    reasons.unshift(
      `Live mismatch: public server returned HTTP ${server.statusCode}, while your browser failed to connect (${clientProbe.latencyMs} ms).`,
    );
  } else if (
    server.categoryRisk === 'blocked' ||
    server.categoryRisk === 'usually_blocked'
  ) {
    verdict = 'likely_blocked';
    verdictLabel = 'Likely Blocked by Lightspeed';
    verdictSummary = deviceReachable
      ? `Reachable on your current connection, but categorized under "${server.lightspeedCategory}" — typically blocked on school Lightspeed Filter profiles.`
      : `Categorized under "${server.lightspeedCategory}" — normally blocked on school Lightspeed Filter profiles.`;
    if (deviceReachable) {
      reasons.push(
        `${clientProbe.detail} (You may be on home Wi-Fi or an unfiltered network.)`,
      );
    }
  } else if (
    server.categoryRisk === 'district_dependent' ||
    server.categoryRisk === 'uncategorized'
  ) {
    verdict = 'district_dependent';
    verdictLabel =
      server.categoryRisk === 'uncategorized'
        ? 'Uncategorized (May Be Blocked)'
        : 'Depends on School Policy';
    verdictSummary =
      server.categoryRisk === 'uncategorized'
        ? 'Site is online, but Lightspeed often blocks uncategorized or newly created domains unless whitelisted by IT.'
        : `Site is online and categorized as "${server.lightspeedCategory}" — access depends on your school district's Lightspeed rules.`;
    if (deviceReachable) {
      reasons.push(clientProbe.detail);
    }
  } else {
    verdict = 'likely_allowed';
    verdictLabel = 'Allowed / Safe Category';
    verdictSummary = deviceReachable
      ? `Both your browser and the public internet reached this site cleanly under "${server.lightspeedCategory}".`
      : `Publicly reachable under "${server.lightspeedCategory}", which is usually allowed by Lightspeed Filter.`;
    if (deviceReachable) {
      reasons.push(clientProbe.detail);
    }
  }

  return {
    id: `${server.hostname || server.input}-${server.checkedAt}-${Math.random().toString(36).slice(2, 7)}`,
    input: server.input,
    normalizedUrl: server.normalizedUrl,
    hostname: server.hostname,
    verdict,
    verdictLabel,
    verdictSummary,
    server,
    clientProbe,
    reasons: Array.from(new Set(reasons)),
    checkedAt: server.checkedAt || Date.now(),
  };
}

export async function checkWebsiteLightspeed(
  rawInput: string,
  options?: { bypassCache?: boolean; signal?: AbortSignal },
): Promise<
  | { ok: true; report: CombinedLightspeedReport }
  | { ok: false; error: string; aborted?: boolean }
> {
  const cleaned = cleanPastedUrl(rawInput);
  if (!cleaned) {
    return { ok: false, error: 'Enter a website URL or domain to check.' };
  }

  const [serverResp, clientProbe] = await Promise.all([
    fetch('/api/lightspeed-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: options?.signal,
      body: JSON.stringify({
        url: cleaned,
        bypassCache: options?.bypassCache === true,
      }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          result?: LightspeedServerResult;
        };
        return { status: res.status, data, aborted: false };
      })
      .catch((err) => ({
        status: 0,
        aborted: err instanceof DOMException && err.name === 'AbortError',
        data: { ok: false, error: 'Could not reach the Lightspeed checker service.' } as {
          ok?: boolean;
          error?: string;
          result?: LightspeedServerResult;
        },
      })),
    runClientBrowserProbe(cleaned, options?.signal),
  ]);

  if (serverResp.aborted || options?.signal?.aborted) {
    return { ok: false, error: 'Check stopped.', aborted: true };
  }

  if (!serverResp.data.ok || !serverResp.data.result) {
    return {
      ok: false,
      error: serverResp.data.error || 'Could not check that website address.',
    };
  }

  return {
    ok: true,
    report: combineServerAndClientCheck(serverResp.data.result, clientProbe),
  };
}

export async function checkBatchLightspeed(
  rawInputs: string[],
  options?: { bypassCache?: boolean; signal?: AbortSignal },
): Promise<
  | {
      ok: true;
      reports: CombinedLightspeedReport[];
      errors: Array<{ input: string; error: string }>;
    }
  | { ok: false; error: string; aborted?: boolean }
> {
  const cleaned = rawInputs
    .map((s) => cleanPastedUrl(s))
    .filter(Boolean)
    .slice(0, 50);

  if (cleaned.length === 0) {
    return { ok: false, error: 'Enter at least one website URL (one per line).' };
  }

  const [serverResp, clientProbes] = await Promise.all([
    fetch('/api/lightspeed-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: options?.signal,
      body: JSON.stringify({
        urls: cleaned,
        bypassCache: options?.bypassCache === true,
      }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          results?: LightspeedServerResult[];
        };
        return { status: res.status, data, aborted: false };
      })
      .catch((err) => ({
        status: 0,
        aborted: err instanceof DOMException && err.name === 'AbortError',
        data: { ok: false, error: 'Could not reach the Lightspeed checker service.' } as {
          ok?: boolean;
          error?: string;
          results?: LightspeedServerResult[];
        },
      })),
    Promise.all(cleaned.map((item) => runClientBrowserProbe(item, options?.signal))),
  ]);

  if (serverResp.aborted || options?.signal?.aborted) {
    return { ok: false, error: 'Batch check stopped.', aborted: true };
  }

  if (!serverResp.data.ok || !Array.isArray(serverResp.data.results)) {
    return {
      ok: false,
      error: serverResp.data.error || 'Batch check failed.',
    };
  }

  const reports: CombinedLightspeedReport[] = [];
  const errors: Array<{ input: string; error: string }> = [];

  serverResp.data.results.forEach((srv, idx) => {
    if (!srv.ok) {
      errors.push({
        input: srv.input || cleaned[idx] || '',
        error: srv.error || 'Invalid or restricted URL.',
      });
      return;
    }
    const probe = clientProbes[idx] ?? {
      status: 'skipped' as const,
      latencyMs: 0,
      detail: 'Browser probe skipped.',
    };
    reports.push(combineServerAndClientCheck(srv, probe));
  });

  return { ok: true, reports, errors };
}

export async function scanDomainSubdomains(
  domain: string,
  mode: 'standard' | 'extended' = 'standard',
  signal?: AbortSignal,
): Promise<{ ok: true; data: SubdomainScanResult } | { ok: false; error: string }> {
  const cleaned = cleanPastedUrl(domain);
  if (!cleaned) return { ok: false, error: 'Provide a domain to scan.' };

  try {
    const res = await fetch('/api/lightspeed-subdomains', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ domain: cleaned, mode }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      baseDomain?: string;
      mode?: 'standard' | 'extended';
      scannedCount?: number;
      foundCount?: number;
      results?: LightspeedServerResult[];
    };

    if (!data.ok || !Array.isArray(data.results)) {
      return { ok: false, error: data.error || 'Subdomain scan failed.' };
    }

    const clientProbes = await Promise.all(
      data.results.map((r) => runClientBrowserProbe(r.normalizedUrl, signal)),
    );

    const reports = data.results.map((srv, idx) =>
      combineServerAndClientCheck(srv, clientProbes[idx]),
    );

    return {
      ok: true,
      data: {
        baseDomain: data.baseDomain || cleaned,
        mode: data.mode || mode,
        scannedCount: data.scannedCount ?? (mode === 'extended' ? 16 : 6),
        foundCount: reports.length,
        reports,
      },
    };
  } catch {
    return { ok: false, error: 'Subdomain scanner could not complete.' };
  }
}

export async function runDeepDomainAudit(
  rawUrl: string,
  signal?: AbortSignal,
): Promise<{ ok: true; data: DeepDomainAuditResult } | { ok: false; error: string }> {
  const cleaned = cleanPastedUrl(rawUrl);
  if (!cleaned) return { ok: false, error: 'Enter a website URL or domain to audit.' };

  try {
    const res = await fetch('/api/lightspeed-deep-audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ url: cleaned }),
    });
    const data = (await res.json().catch(() => ({}))) as
      | DeepDomainAuditResult
      | { ok: false; error?: string };

    if (!data.ok) {
      return { ok: false, error: data.error || 'Deep audit could not complete.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'Could not reach the Deep Audit service.' };
  }
}

export async function runPathProbe(
  domain: string,
  paths?: string[],
  signal?: AbortSignal,
): Promise<
  { ok: true; hostname: string; results: PathProbeItem[] } | { ok: false; error: string }
> {
  const cleaned = cleanPastedUrl(domain);
  if (!cleaned) return { ok: false, error: 'Enter a website domain to probe paths.' };

  try {
    const res = await fetch('/api/lightspeed-probe-paths', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ domain: cleaned, paths }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      hostname?: string;
      results?: PathProbeItem[];
    };

    if (!data.ok || !Array.isArray(data.results)) {
      return { ok: false, error: data.error || 'Path probe failed.' };
    }
    return { ok: true, hostname: data.hostname || cleaned, results: data.results };
  } catch {
    return { ok: false, error: 'Could not reach the Path Prober service.' };
  }
}

export async function runRdapLookup(
  domain: string,
  signal?: AbortSignal,
): Promise<{ ok: true; data: RdapLookupResult } | { ok: false; error: string }> {
  const cleaned = cleanPastedUrl(domain);
  if (!cleaned) return { ok: false, error: 'Enter a website domain for RDAP lookup.' };

  try {
    const res = await fetch('/api/lightspeed-rdap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ domain: cleaned }),
    });
    const data = (await res.json().catch(() => ({}))) as
      | RdapLookupResult
      | { ok: false; error?: string };

    if (!data.ok) {
      return { ok: false, error: data.error || 'RDAP lookup unavailable for this domain.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'Could not reach the RDAP lookup service.' };
  }
}

export async function runLatencySeriesTest(
  url: string,
  samples = 4,
  signal?: AbortSignal,
): Promise<{ ok: true; data: LatencySeriesResult } | { ok: false; error: string }> {
  const cleaned = cleanPastedUrl(url);
  if (!cleaned) return { ok: false, error: 'Enter a website URL to benchmark.' };

  try {
    const res = await fetch('/api/lightspeed-ping-series', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ url: cleaned, samples }),
    });
    const data = (await res.json().catch(() => ({}))) as
      | LatencySeriesResult
      | { ok: false; error?: string };

    if (!data.ok) {
      return { ok: false, error: data.error || 'Latency series test failed.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'Could not run latency jitter benchmark.' };
  }
}

export async function runDohReachabilityTest(): Promise<DohTestResult> {
  const [cf, gg] = await Promise.all([
    runClientBrowserProbe('https://cloudflare-dns.com'),
    runClientBrowserProbe('https://dns.google'),
  ]);
  return {
    checkedAt: Date.now(),
    cloudflareReachable: cf.status === 'reachable',
    cloudflareLatencyMs: cf.latencyMs,
    googleReachable: gg.status === 'reachable',
    googleLatencyMs: gg.latencyMs,
  };
}

export async function fetchServerCheckerStats(): Promise<ServerCheckerStats | null> {
  try {
    const res = await fetch('/api/lightspeed-stats', { cache: 'no-store' });
    const data = (await res.json()) as { ok?: boolean } & Partial<ServerCheckerStats>;
    if (!data.ok) return null;
    return {
      cacheEntries: data.cacheEntries ?? 0,
      maxCacheEntries: data.maxCacheEntries ?? 1000,
      cacheTtlSec: data.cacheTtlSec ?? 30,
      maxBatchUrls: data.maxBatchUrls ?? 50,
    };
  } catch {
    return null;
  }
}

const QUICK_CANARY_TARGETS: Array<{ domain: string; categoryLabel: string }> = [
  { domain: 'wikipedia.org', categoryLabel: 'Education Baseline' },
  { domain: 'youtube.com', categoryLabel: 'Video & SmartPlay' },
  { domain: 'poki.com', categoryLabel: 'Games Category' },
  { domain: 'croxyproxy.com', categoryLabel: 'Proxy & Bypass' },
];

const EXTENDED_CANARY_TARGETS: Array<{ domain: string; categoryLabel: string }> = [
  { domain: 'wikipedia.org', categoryLabel: 'Education' },
  { domain: 'docs.google.com', categoryLabel: 'Productivity' },
  { domain: 'npr.org', categoryLabel: 'News & Media' },
  { domain: 'chatgpt.com', categoryLabel: 'Generative AI' },
  { domain: 'youtube.com', categoryLabel: 'Video & SmartPlay' },
  { domain: 'discord.com', categoryLabel: 'Forums & Chat' },
  { domain: 'poki.com', categoryLabel: 'Games' },
  { domain: 'croxyproxy.com', categoryLabel: 'Proxy & Bypass' },
];

const FULL16_CANARY_TARGETS: Array<{ domain: string; categoryLabel: string }> = [
  { domain: 'wikipedia.org', categoryLabel: 'Education' },
  { domain: 'khanacademy.org', categoryLabel: 'STEM Learning' },
  { domain: 'docs.google.com', categoryLabel: 'Productivity' },
  { domain: 'npr.org', categoryLabel: 'News & Media' },
  { domain: 'github.com', categoryLabel: 'Developer & Code' },
  { domain: 'chatgpt.com', categoryLabel: 'Generative AI' },
  { domain: 'youtube.com', categoryLabel: 'Video & SmartPlay' },
  { domain: 'chess.com', categoryLabel: 'Board / District' },
  { domain: 'amazon.com', categoryLabel: 'Shopping' },
  { domain: 'spotify.com', categoryLabel: 'Music Streaming' },
  { domain: 'twitch.tv', categoryLabel: 'Live Streaming' },
  { domain: 'reddit.com', categoryLabel: 'Forums' },
  { domain: 'discord.com', categoryLabel: 'Chat' },
  { domain: 'tiktok.com', categoryLabel: 'Social Media' },
  { domain: 'poki.com', categoryLabel: 'Games' },
  { domain: 'croxyproxy.com', categoryLabel: 'Proxy & Bypass' },
];

export async function runNetworkEnvironmentTest(
  mode: 'quick' | 'extended' | 'full16' = 'quick',
  signal?: AbortSignal,
): Promise<{ ok: true; result: NetworkEnvironmentResult } | { ok: false; error: string }> {
  const targets =
    mode === 'full16'
      ? FULL16_CANARY_TARGETS
      : mode === 'extended'
        ? EXTENDED_CANARY_TARGETS
        : QUICK_CANARY_TARGETS;
  const res = await checkBatchLightspeed(
    targets.map((t) => t.domain),
    { signal },
  );
  if (!res.ok) {
    return { ok: false, error: res.error };
  }

  const canaries: NetworkCanaryItem[] = res.reports.map((report, i) => ({
    domain: targets[i]?.domain || report.hostname,
    categoryLabel: targets[i]?.categoryLabel || report.server.lightspeedCategory,
    report,
  }));

  const edu = canaries.find((c) => c.domain === 'wikipedia.org')?.report;
  const blockedCount = canaries.filter(
    (c) => c.report.verdict === 'blocked_by_lightspeed',
  ).length;
  const restrictedBlocked = canaries.filter(
    (c) =>
      (c.domain === 'poki.com' ||
        c.domain === 'croxyproxy.com' ||
        c.domain === 'discord.com' ||
        c.domain === 'tiktok.com') &&
      c.report.verdict === 'blocked_by_lightspeed',
  ).length;

  let status: NetworkEnvironmentResult['status'] = 'inconclusive';
  let headline = 'Network Test Inconclusive';
  let summary = 'Some baseline probes could not complete. Try running the test again.';

  if (edu && edu.clientProbe.status === 'reachable' && restrictedBlocked >= 2) {
    status = 'filtered_school';
    headline = 'Active School / Lightspeed Filtering Detected';
    summary = `Education sites loaded directly from your browser while ${blockedCount} of ${canaries.length} categories were blocked on your device — matching an active Lightspeed Filter school network.`;
  } else if (edu && edu.clientProbe.status === 'reachable' && blockedCount >= 1) {
    status = 'partially_filtered';
    headline = 'Partial Network Filtering Detected';
    summary = `Your network allowed the educational baseline while blocking ${blockedCount} of ${canaries.length} tested categories.`;
  } else if (
    blockedCount === 0 &&
    canaries.some((c) => c.report.clientProbe.status === 'reachable')
  ) {
    status = 'unfiltered';
    headline = 'Unfiltered / Open Connection Detected';
    summary = `Your device reached all ${canaries.length} test categories directly. Category results still predict what Lightspeed Filter blocks on school Wi-Fi.`;
  }

  return {
    ok: true,
    result: {
      mode,
      status,
      headline,
      summary,
      checkedAt: Date.now(),
      canaries,
    },
  };
}

export async function runMirrorSpeedRace(
  urls: string[],
  signal?: AbortSignal,
): Promise<
  | { ok: true; ranked: CombinedLightspeedReport[]; winner: CombinedLightspeedReport | null }
  | { ok: false; error: string }
> {
  const cleaned = parseBatchDomainsFromText(urls.join('\n'), 12);
  if (cleaned.length < 2) {
    return { ok: false, error: 'Enter at least 2 websites or mirrors to race (up to 12).' };
  }

  const res = await checkBatchLightspeed(cleaned, { bypassCache: true, signal });
  if (!res.ok) return { ok: false, error: res.error };

  const rankScore = (r: CombinedLightspeedReport): number => {
    const deviceOk = r.clientProbe.status === 'reachable' ? 0 : 100_000;
    const serverOk = r.server.httpOk ? 0 : 50_000;
    const notBlocked = r.verdict === 'blocked_by_lightspeed' ? 200_000 : 0;
    const totalLatency = (r.clientProbe.latencyMs || 500) + r.server.latencyMs;
    return notBlocked + deviceOk + serverOk + totalLatency;
  };

  const ranked = [...res.reports].sort((a, b) => rankScore(a) - rankScore(b));
  const winner =
    ranked.find(
      (r) => r.server.httpOk && r.verdict !== 'blocked_by_lightspeed',
    ) ?? null;

  return { ok: true, ranked, winner };
}

// Local Storage Persistence
export function loadLightspeedHistory(): CombinedLightspeedReport[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_HISTORY_ITEMS) as CombinedLightspeedReport[];
  } catch {
    return [];
  }
}

export function saveLightspeedHistory(items: CombinedLightspeedReport[]): void {
  try {
    window.localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeReportsIntoHistory(
  existing: CombinedLightspeedReport[],
  incoming: CombinedLightspeedReport[],
): CombinedLightspeedReport[] {
  const byHost = new Map<string, CombinedLightspeedReport>();
  for (const item of incoming) {
    const key = (item.hostname || item.normalizedUrl || item.input).toLowerCase();
    byHost.set(key, item);
  }
  for (const item of existing) {
    const key = (item.hostname || item.normalizedUrl || item.input).toLowerCase();
    if (!byHost.has(key)) {
      byHost.set(key, item);
    }
  }
  const merged = Array.from(byHost.values())
    .sort((a, b) => b.checkedAt - a.checkedAt)
    .slice(0, MAX_HISTORY_ITEMS);
  saveLightspeedHistory(merged);
  return merged;
}

export function removeHistoryEntry(
  existing: CombinedLightspeedReport[],
  id: string,
): CombinedLightspeedReport[] {
  const next = existing.filter((item) => item.id !== id);
  saveLightspeedHistory(next);
  return next;
}

export function clearLightspeedHistory(): void {
  try {
    window.localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function loadWatchlist(): WatchlistEntry[] {
  try {
    const raw = window.localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_WATCHLIST_ITEMS) as WatchlistEntry[];
  } catch {
    return [];
  }
}

export function saveWatchlist(items: WatchlistEntry[]): void {
  try {
    window.localStorage.setItem(
      WATCHLIST_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_WATCHLIST_ITEMS)),
    );
  } catch {
    // Ignore
  }
}

export function loadCustomOverrides(): CustomDomainOverride[] {
  try {
    const raw = window.localStorage.getItem(OVERRIDES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 100) as CustomDomainOverride[];
  } catch {
    return [];
  }
}

export function saveCustomOverrides(items: CustomDomainOverride[]): void {
  try {
    window.localStorage.setItem(
      OVERRIDES_STORAGE_KEY,
      JSON.stringify(items.slice(0, 100)),
    );
  } catch {
    // Ignore
  }
}

export function loadDomainNotes(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(NOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // Ignore
  }
  return {};
}

export function saveDomainNotes(notes: Record<string, string>): void {
  try {
    window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
  } catch {
    // Ignore
  }
}

export function loadQuickPresets(): string[] {
  try {
    const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return DEFAULT_QUICK_PRESETS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((x): x is string => typeof x === 'string').slice(0, 16);
    }
  } catch {
    // Ignore
  }
  return DEFAULT_QUICK_PRESETS;
}

export function saveQuickPresets(presets: string[]): void {
  try {
    window.localStorage.setItem(
      PRESETS_STORAGE_KEY,
      JSON.stringify(presets.slice(0, 16)),
    );
  } catch {
    // Ignore
  }
}

export function loadDistrictPresetId(): string {
  try {
    return window.localStorage.getItem(DISTRICT_PRESET_KEY) || 'middle';
  } catch {
    return 'middle';
  }
}

export function saveDistrictPresetId(id: string): void {
  try {
    window.localStorage.setItem(DISTRICT_PRESET_KEY, id);
  } catch {
    // Ignore
  }
}

export function loadSavedPolicyProfile(): LightspeedPolicyProfile {
  try {
    const val = window.localStorage.getItem(POLICY_STORAGE_KEY);
    if (val === 'strict' || val === 'standard' || val === 'relaxed') return val;
  } catch {
    // Ignore
  }
  return 'standard';
}

export function savePolicyProfile(profile: LightspeedPolicyProfile): void {
  try {
    window.localStorage.setItem(POLICY_STORAGE_KEY, profile);
  } catch {
    // Ignore
  }
}

export function loadCompactDensity(): boolean {
  try {
    return window.localStorage.getItem(DENSITY_STORAGE_KEY) === 'compact';
  } catch {
    return false;
  }
}

export function saveCompactDensity(compact: boolean): void {
  try {
    window.localStorage.setItem(DENSITY_STORAGE_KEY, compact ? 'compact' : 'comfortable');
  } catch {
    // Ignore
  }
}

const VERDICT_RISK_RANK: Record<LightspeedVerdict, number> = {
  blocked_by_lightspeed: 4,
  likely_blocked: 3,
  district_dependent: 2,
  site_offline: 1,
  likely_allowed: 0,
};

export function sortLightspeedReports(
  items: CombinedLightspeedReport[],
  sortBy: HistorySortKey,
): CombinedLightspeedReport[] {
  const copy = [...items];
  switch (sortBy) {
    case 'fastest':
      return copy.sort((a, b) => a.server.latencyMs - b.server.latencyMs);
    case 'slowest':
      return copy.sort((a, b) => b.server.latencyMs - a.server.latencyMs);
    case 'risk':
      return copy.sort(
        (a, b) =>
          VERDICT_RISK_RANK[b.verdict] - VERDICT_RISK_RANK[a.verdict] ||
          b.checkedAt - a.checkedAt,
      );
    case 'domain':
      return copy.sort((a, b) => a.hostname.localeCompare(b.hostname));
    case 'newest':
    default:
      return copy.sort((a, b) => b.checkedAt - a.checkedAt);
  }
}

export function formatLightspeedReportText(report: CombinedLightspeedReport): string {
  return [
    `Lightspeed Block Check — ${report.hostname || report.normalizedUrl}`,
    `Verdict: ${report.verdictLabel}`,
    `Summary: ${report.verdictSummary}`,
    `Lightspeed Category: ${report.server.lightspeedCategory}`,
    `Device Probe: ${report.clientProbe.status === 'reachable' ? `Reachable (${report.clientProbe.latencyMs} ms)` : report.clientProbe.status === 'timeout' ? `Timed out (${report.clientProbe.latencyMs} ms)` : 'Blocked / Unreachable'}`,
    `Public Server: ${report.server.httpOk ? `HTTP ${report.server.statusCode} (${report.server.latencyMs} ms)` : report.server.dnsOk ? 'No HTTP response' : 'DNS failed'}`,
    `URL: ${report.normalizedUrl}`,
  ].join('\n');
}

export function formatLightspeedReportMarkdown(report: CombinedLightspeedReport): string {
  return [
    `### Lightspeed Block Check: \`${report.hostname}\``,
    `- **Verdict:** ${report.verdictLabel}`,
    `- **Category:** ${report.server.lightspeedCategory}`,
    `- **Device Probe:** ${report.clientProbe.status === 'reachable' ? `Reachable (${report.clientProbe.latencyMs} ms)` : 'Blocked / Unreachable'}`,
    `- **Public Server:** ${report.server.httpOk ? `HTTP ${report.server.statusCode} (${report.server.latencyMs} ms)` : 'Offline'}`,
    `- **Frame Policy:** ${report.server.framePolicy || 'Unknown'}`,
    `- **Summary:** ${report.verdictSummary}`,
  ].join('\n');
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSafeCsvExport(
  items: CombinedLightspeedReport[],
  notesMap: Record<string, string> = {},
): string {
  const headers = [
    'Hostname',
    'URL',
    'Verdict',
    'Lightspeed Category',
    'Device Probe',
    'Device Latency (ms)',
    'HTTP Status',
    'Server Latency (ms)',
    'TLS',
    'Frame Policy',
    'Personal Note',
    'Checked At',
  ];
  const rows = items.map((item) => [
    item.hostname,
    item.normalizedUrl,
    item.verdictLabel,
    item.server.lightspeedCategory,
    item.clientProbe.status,
    item.clientProbe.latencyMs,
    item.server.statusCode ?? '',
    item.server.latencyMs,
    item.server.tlsValid ? 'HTTPS' : 'HTTP',
    item.server.framePolicy || '',
    notesMap[item.hostname.toLowerCase()] || '',
    new Date(item.checkedAt).toISOString(),
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function loadWatchlistChangeLog(): WatchlistChangeEvent[] {
  try {
    const raw = window.localStorage.getItem(WATCHLIST_CHANGELOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed.slice(0, 60) as WatchlistChangeEvent[]) : [];
  } catch {
    return [];
  }
}

export function saveWatchlistChangeLog(events: WatchlistChangeEvent[]): void {
  try {
    window.localStorage.setItem(WATCHLIST_CHANGELOG_KEY, JSON.stringify(events.slice(0, 60)));
  } catch {
    // Ignore
  }
}

export function loadDomainTags(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(TAGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // Ignore
  }
  return {};
}

export function saveDomainTags(tags: Record<string, string>): void {
  try {
    window.localStorage.setItem(TAGS_STORAGE_KEY, JSON.stringify(tags));
  } catch {
    // Ignore
  }
}

export function loadStarredDomains(): string[] {
  try {
    const raw = window.localStorage.getItem(STARRED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 150)
      : [];
  } catch {
    return [];
  }
}

export function saveStarredDomains(domains: string[]): void {
  try {
    window.localStorage.setItem(STARRED_STORAGE_KEY, JSON.stringify(domains.slice(0, 150)));
  } catch {
    // Ignore
  }
}

export function loadBellSchedule(): BellScheduleConfig {
  try {
    const raw = window.localStorage.getItem(BELL_SCHEDULE_KEY);
    if (!raw) return { start: '07:30', end: '15:30' };
    const parsed = JSON.parse(raw) as Partial<BellScheduleConfig>;
    return {
      start: typeof parsed.start === 'string' ? parsed.start : '07:30',
      end: typeof parsed.end === 'string' ? parsed.end : '15:30',
    };
  } catch {
    return { start: '07:30', end: '15:30' };
  }
}

export function saveBellSchedule(config: BellScheduleConfig): void {
  try {
    window.localStorage.setItem(BELL_SCHEDULE_KEY, JSON.stringify(config));
  } catch {
    // Ignore
  }
}

export function loadWorkspaceProfiles(): WorkspaceProfileSnapshot[] {
  try {
    const raw = window.localStorage.getItem(WORKSPACE_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed.slice(0, 12) as WorkspaceProfileSnapshot[]) : [];
  } catch {
    return [];
  }
}

export function saveWorkspaceProfiles(profiles: WorkspaceProfileSnapshot[]): void {
  try {
    window.localStorage.setItem(WORKSPACE_PROFILES_KEY, JSON.stringify(profiles.slice(0, 12)));
  } catch {
    // Ignore
  }
}

export function buildSafeTsvExport(
  items: CombinedLightspeedReport[],
  notesMap: Record<string, string> = {},
  tagsMap: Record<string, string> = {},
): string {
  const cleanCell = (v: string | number | boolean | null | undefined): string => {
    let s = String(v ?? '').replace(/[\t\r\n]+/g, ' ');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return s;
  };
  const headers = [
    'Hostname',
    'Verdict',
    'Category',
    'Device Probe',
    'Server ms',
    'HTTPS',
    'Note',
    'Tags',
  ];
  const rows = items.map((item) => [
    item.hostname,
    item.verdictLabel,
    item.server.lightspeedCategory,
    item.clientProbe.status,
    item.server.latencyMs,
    item.server.tlsValid ? 'HTTPS' : 'HTTP',
    notesMap[item.hostname.toLowerCase()] || '',
    tagsMap[item.hostname.toLowerCase()] || '',
  ]);
  return [headers, ...rows].map((row) => row.map(cleanCell).join('\t')).join('\n');
}

export function buildMarkdownTableExport(items: CombinedLightspeedReport[]): string {
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const header = '| Domain | Verdict | Category | Device | Server |';
  const sep = '| --- | --- | --- | --- | ---: |';
  const rows = items.map(
    (r) =>
      `| \`${esc(r.hostname)}\` | ${esc(r.verdictLabel)} | ${esc(r.server.lightspeedCategory)} | ${r.clientProbe.status === 'reachable' ? `${r.clientProbe.latencyMs} ms` : 'Blocked'} | ${r.server.latencyMs} ms |`,
  );
  return [header, sep, ...rows].join('\n');
}

export function buildCurlCommand(url: string): string {
  const safe = url.replace(/['"`$\\]/g, '');
  return `curl -I -L --max-time 8 '${safe}'`;
}

export function buildNetscapeBookmarksHtml(
  items: Array<{ title: string; url: string }>,
  folderName = 'adamx Lightspeed Working Sites',
): string {
  const escHtml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const safeItems = items.filter((i) => isSafeHttpUrl(i.url));
  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
    `  <DT><H3>${escHtml(folderName)}</H3>`,
    '  <DL><p>',
    ...safeItems.map(
      (item) => `    <DT><A HREF="${escHtml(item.url)}">${escHtml(item.title)}</A>`,
    ),
    '  </DL><p>',
    '</DL><p>',
  ];
  return lines.join('\n');
}

export function formatDeepAuditText(audit: DeepDomainAuditResult): string {
  return [
    `Deep Audit — ${audit.hostname}`,
    `Security Grade: ${audit.headers.securityGrade} (${audit.headers.securityScore}/100)`,
    `Lightspeed Category: ${audit.lightspeedReadiness.category} (${audit.lightspeedReadiness.gradeSuitability})`,
    `TLS: ${audit.tls.available ? `${audit.tls.protocol || 'TLS'} · ${audit.tls.issuerOrg || audit.tls.issuerCn || 'CA'} · ${audit.tls.daysRemaining ?? '?'}d remaining` : 'Unavailable'}`,
    `DNS: IPv4=${audit.dns.ipv4.length}, IPv6=${audit.dns.ipv6.length}, MX=${audit.dns.mx.length}, SPF=${audit.dns.hasSpf ? 'Yes' : 'No'}, DMARC=${audit.dns.hasDmarc ? 'Yes' : 'No'}`,
    `CDN / Edge: ${audit.techStack.cdnProvider} · HTTP/3=${audit.headers.supportsHttp3 ? 'Yes' : 'No'} · HTTP->HTTPS=${audit.headers.upgradesHttpToHttps ? 'Yes' : 'No'}`,
    `Frameworks: ${audit.techStack.frameworks.join(', ') || 'None detected'}`,
  ].join('\n');
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
