import type { LightspeedCategoryRisk, LightspeedPolicyProfile } from './lightspeedChecker';

export type LightspeedWorkspaceTab =
  | 'scanner'
  | 'audit'
  | 'network'
  | 'watchlist'
  | 'compare'
  | 'tools'
  | 'analytics';

export type FeatureGroupName =
  | 'Scanning'
  | 'Deep Audit'
  | 'DNS & TLS'
  | 'Network'
  | 'Watchlist'
  | 'Compare'
  | 'Rules & Policy'
  | 'URL & Text'
  | 'Export & Share'
  | 'Analytics'
  | 'Productivity';

export interface CheckerFeatureItem {
  number: number;
  title: string;
  description: string;
  group: FeatureGroupName;
  targetTab: LightspeedWorkspaceTab;
}

export interface LightspeedCategoryDirectoryItem {
  id: string;
  name: string;
  defaultRisk: LightspeedCategoryRisk;
  k12Behavior: string;
  examples: string[];
}

export interface DistrictPresetProfile {
  id: string;
  name: string;
  policy: LightspeedPolicyProfile;
  description: string;
  blocksUncategorized: boolean;
  blocksAi: boolean;
  gradeBand: string;
}

export interface SchoolFilterVendorInfo {
  id: string;
  name: string;
  blockHosts: string[];
  typicalBehavior: string;
  howToIdentify: string;
}

export type UnblockTemplateId =
  | 'teacher'
  | 'it_helpdesk'
  | 'short_ticket'
  | 'librarian'
  | 'club_advisor'
  | 'parent';

export interface UnblockEmailTemplate {
  id: UnblockTemplateId;
  label: string;
  recipient: string;
}

export const UNBLOCK_EMAIL_TEMPLATES: UnblockEmailTemplate[] = [
  { id: 'teacher', label: 'Classroom Teacher', recipient: 'Teacher' },
  { id: 'it_helpdesk', label: 'District IT Helpdesk', recipient: 'District IT Support' },
  { id: 'short_ticket', label: 'Short Helpdesk Ticket', recipient: 'IT Ticket Queue' },
  { id: 'librarian', label: 'Media Specialist / Librarian', recipient: 'School Librarian' },
  { id: 'club_advisor', label: 'Club / Robotics Advisor', recipient: 'Club Advisor' },
  { id: 'parent', label: 'Parent / Guardian Request', recipient: 'School Technology Team' },
];

export const SCHOOL_FILTER_VENDORS: SchoolFilterVendorInfo[] = [
  {
    id: 'lightspeed',
    name: 'Lightspeed Filter (Relay)',
    blockHosts: ['lsfilter.com', 'relay.school', 'lightspeedsystems.com'],
    typicalBehavior: 'Chrome extension + DNS agent with SmartPlay video filtering and schedule-based rules.',
    howToIdentify: 'Block page URL contains lsfilter.com or relay.school with category and lock icon.',
  },
  {
    id: 'goguardian',
    name: 'GoGuardian',
    blockHosts: ['goguardian.com', 'blocked.goguardian.com'],
    typicalBehavior: 'Chromebook extension with teacher classroom scenes and live tab restrictions.',
    howToIdentify: 'Restricted page shows "Restricted" shield with GoGuardian footer.',
  },
  {
    id: 'securly',
    name: 'Securly',
    blockHosts: ['securly.com', 'crextn.securly.com'],
    typicalBehavior: 'Cloud DNS and Chrome extension filter with student wellness auditing.',
    howToIdentify: 'Block notice displays Securly logo and "Blocked by your school administrator".',
  },
  {
    id: 'contentkeeper',
    name: 'ContentKeeper',
    blockHosts: ['contentkeeper.net', 'ck-auth'],
    typicalBehavior: 'Inline network gateway proxy inspecting HTTPS SNI and URL categories.',
    howToIdentify: 'Gateway intercept page shows ContentKeeper policy group and category code.',
  },
  {
    id: 'umbrella',
    name: 'Cisco Umbrella (OpenDNS)',
    blockHosts: ['opendns.com', 'umbrella.com'],
    typicalBehavior: 'DNS-level resolver that blocks domains before HTTP connections open.',
    howToIdentify: 'Instant DNS failure or OpenDNS block page without extension involvement.',
  },
  {
    id: 'bark',
    name: 'Bark / Linewize (Qustodio)',
    blockHosts: ['linewize.net', 'familyzone.com', 'bark.us'],
    typicalBehavior: 'School gateway and classroom manager with per-period class rules.',
    howToIdentify: 'Displays Linewize or Family Zone block banner with class override option.',
  },
];

function makeFeatureList(
  entries: Array<[string, string, FeatureGroupName, LightspeedWorkspaceTab]>,
): CheckerFeatureItem[] {
  return entries.map(([title, description, group, targetTab], idx) => ({
    number: idx + 1,
    title,
    description,
    group,
    targetTab,
  }));
}

/* ============================================================================
 * 130 MAIN FEATURES (30 Original + 100 New Deep Diagnostic & Power Features)
 * ========================================================================== */
export const LIGHTSPEED_MAIN_FEATURES: CheckerFeatureItem[] = makeFeatureList([
  // 1–30: Core Diagnostic & Workspace Engines
  ['Dual-Layer Live Block Detection', 'Fuses a direct browser probe from your device with a public server check in parallel.', 'Scanning', 'scanner'],
  ['Lightspeed Category & Policy Engine', 'Classifies 180+ domains, school TLDs, and live page titles into K-12 Lightspeed categories.', 'Scanning', 'scanner'],
  ['Parallel Batch Scanner (Up to 50 Sites)', 'Scans up to 50 websites concurrently with deduplication and instant result inspection.', 'Scanning', 'scanner'],
  ['Unblocked Alternative Finder', 'Suggests school-friendly alternatives for blocked sites with one-click live testing.', 'Scanning', 'scanner'],
  ['Deep Trace & Redirect Hop Inspector', 'Traces every HTTP redirect hop, public DNS records, CDN edge, and response headers.', 'Scanning', 'scanner'],
  ['Live Network Filter Test (4-Category)', 'Probes Education, Video, Games, and Proxy directly to detect active school filtering.', 'Network', 'network'],
  ['Extended 8-Category Network Audit', 'Maps your exact Wi-Fi filter across 8 Lightspeed categories including AI, Social, and News.', 'Network', 'network'],
  ['Pinned Watchlist & Change-Diff Monitor', 'Pin up to 50 websites, re-scan them together, and catch Allowed-to-Blocked changes.', 'Watchlist', 'watchlist'],
  ['Watchlist Auto-Refresh Timer', 'Automatically re-scans your pinned watchlist on a 30s, 1m, 5m, or 15m live countdown.', 'Watchlist', 'watchlist'],
  ['Side-by-Side Domain Comparison', 'Compares two websites head-to-head across verdict, latency, HTTPS, and framing.', 'Compare', 'compare'],
  ['Mirror Speed Racer (Up to 12 URLs)', 'Races up to 12 website mirrors simultaneously and crowns the fastest unblocked winner.', 'Compare', 'compare'],
  ['Subdomain Scanner (6-Host Quick)', 'Probes www, m, app, play, docs, and beta subdomains to locate working entry points.', 'Scanning', 'scanner'],
  ['School Policy Strictness Simulator', 'Instantly switches verdicts between Strict K-12, Standard School, and After-School modes.', 'Rules & Policy', 'scanner'],
  ['District Preset Profiles (10 Presets)', 'Apply Elementary, Middle, High School, AP/STEM, Library, Staff, Guest, or Open presets.', 'Rules & Policy', 'tools'],
  ['Custom School Override Rules', 'Save domains your specific school allows or blocks so checks reflect your exact district.', 'Rules & Policy', 'tools'],
  ['Bulk Text & Chat URL Extractor', 'Paste any messy text, Markdown, HTML, JSON, or chat log to pull links straight into Batch mode.', 'URL & Text', 'tools'],
  ['Lightspeed Category Directory Explorer', 'Search 25 standard Lightspeed Filter categories, default K-12 policies, and example sites.', 'Rules & Policy', 'tools'],
  ['Multi-Template IT Unblock Generator', 'Generates polite unblock requests across 6 templates (Teacher, IT, Ticket, Librarian, Club, Parent).', 'URL & Text', 'tools'],
  ['Block-Rate & Category Analytics', 'Visual breakdown of your checked sites by verdict, Lightspeed category, and filter risk.', 'Analytics', 'analytics'],
  ['Latency Leaderboard & Speed Insights', 'Ranks your fastest and slowest checked sites and compares device vs. server response times.', 'Analytics', 'analytics'],
  ['TLS & Security Header Auditor', 'Inspects HTTPS, HSTS, CSP, X-Content-Type-Options, and Referrer-Policy response headers.', 'DNS & TLS', 'audit'],
  ['Dynamic & Free-Host Risk Detector', 'Flags free app hosts (.vercel.app, .github.io, .pages.dev) often blocked as Uncategorized.', 'Scanning', 'scanner'],
  ['Lightspeed Block-Page Signature Scanner', 'Detects lsfilter.com, relay.school, and Lightspeed Filter block page redirects in HTML.', 'Scanning', 'scanner'],
  ['Smart Frame & Proxy Compatibility Engine', 'Reads X-Frame-Options and CSP frame-ancestors to recommend adamx Browser proxy routing.', 'Scanning', 'scanner'],
  ['Evidence & Signal Breakdown', 'Lists every factual DNS, HTTP, redirect, override, and category signal behind each verdict.', 'Scanning', 'scanner'],
  ['In-Flight Coalescing & 1000-Entry LRU Cache', 'Deduplicates simultaneous server requests and caches repeat lookups for sub-5ms responses.', 'Productivity', 'tools'],
  ['Server Cache & Throughput Inspector', 'Views live server cache utilization, hit rate across your history, and batch capacity.', 'Productivity', 'tools'],
  ['School-Hours Schedule Detector', 'Detects whether your local time is inside K-12 school hours or after-school hours.', 'Network', 'network'],
  ['Abortable Zero-Stall Check Engine', 'Stop any slow single or batch scan immediately with Esc or the Stop Check button.', 'Scanning', 'scanner'],
  ['Workspace Backup & Restore Snapshot', 'Export and restore your Watchlist, Custom District Rules, Notes, Groups, and Presets as JSON.', 'Export & Share', 'tools'],

  // 31–60: Deep Audit Lab, DNS Suite & TLS Certificate Inspector
  ['Full Deep Domain Audit Engine', 'Runs a unified 16-probe parallel audit covering DNS, TLS, headers, tech stack, and discovery files.', 'Deep Audit', 'audit'],
  ['Security Grade & 0–100 Score Engine', 'Computes a real A+ through F security score from TLS validity and 9 HTTP defense headers.', 'Deep Audit', 'audit'],
  ['Live TLS Certificate Inspector', 'Connects directly to port 443 over SNI to inspect certificate issuer, subject CN, and trust status.', 'DNS & TLS', 'audit'],
  ['TLS Protocol & Cipher Suite Analyzer', 'Reports negotiated TLS version (TLSv1.3 / TLSv1.2), active cipher suite, and key bit length.', 'DNS & TLS', 'audit'],
  ['SSL Certificate Expiry Countdown', 'Calculates exact days remaining until certificate expiration and flags expired or <30d certs.', 'DNS & TLS', 'audit'],
  ['Self-Signed & Untrusted Cert Detector', 'Flags self-signed or mismatched certificates that school SSL-inspection filters often block.', 'DNS & TLS', 'audit'],
  ['Certificate SAN & SHA-256 Fingerprint Viewer', 'Shows Subject Alternative Name coverage count and SHA-256 certificate fingerprint prefix.', 'DNS & TLS', 'audit'],
  ['IPv4 (A) Record Resolver', 'Queries public DNS A records and displays resolved IPv4 addresses for any public domain.', 'DNS & TLS', 'audit'],
  ['IPv6 (AAAA) Readiness Checker', 'Checks IPv6 AAAA deployment to detect dual-stack school network compatibility.', 'DNS & TLS', 'audit'],
  ['Mail Exchange (MX) Record Inspector', 'Lists priority-sorted MX mail servers configured on the target domain.', 'DNS & TLS', 'audit'],
  ['Authoritative Nameserver (NS) Explorer', 'Reveals authoritative DNS providers (Cloudflare, Route 53, Google Cloud DNS, etc.).', 'DNS & TLS', 'audit'],
  ['CNAME Alias Chain Detector', 'Identifies canonical CNAME aliases used by CDNs and SaaS platforms.', 'DNS & TLS', 'audit'],
  ['CAA Certificate Authority Policy Viewer', 'Reads DNS CAA records controlling which certificate authorities may issue certs.', 'DNS & TLS', 'audit'],
  ['SPF Email Authentication Auditor', 'Parses TXT records to verify presence and policy summary of SPF sender protection.', 'DNS & TLS', 'audit'],
  ['DMARC Domain Protection Checker', 'Queries _dmarc.<domain> TXT records to confirm anti-spoofing email authentication.', 'DNS & TLS', 'audit'],
  ['HTTP-to-HTTPS Automatic Upgrade Verifier', 'Tests port 80 http:// requests to confirm whether the site forces an encrypted HTTPS redirect.', 'DNS & TLS', 'audit'],
  ['HTTP/3 (QUIC Alt-Svc) Protocol Detector', 'Inspects Alt-Svc headers to detect modern HTTP/3 QUIC edge transport support.', 'Deep Audit', 'audit'],
  ['Permissions-Policy Header Inspector', 'Checks whether camera, microphone, and geolocation browser permissions are restricted.', 'Deep Audit', 'audit'],
  ['Cross-Origin Isolation Auditor (COOP/COEP/CORP)', 'Audits Cross-Origin-Opener, Embedder, and Resource policies for browser sandboxing.', 'Deep Audit', 'audit'],
  ['CORS Access-Control Header Inspector', 'Reports Access-Control-Allow-Origin headers affecting cross-origin browser loading.', 'Deep Audit', 'audit'],
  ['Response Compression Detector (Brotli/Gzip)', 'Detects Content-Encoding compression (br, gzip, zstd) used for faster page loads.', 'Deep Audit', 'audit'],
  ['Cache-Control & ETag Validator', 'Inspects server caching directives and ETag revalidation support.', 'Deep Audit', 'audit'],
  ['Cookie Security Flags Auditor', 'Counts Set-Cookie entries and verifies Secure, HttpOnly, and SameSite flags without storing values.', 'Deep Audit', 'audit'],
  ['Web Framework & CMS Fingerprinter', 'Identifies Next.js, React, WordPress, Shopify, Nuxt, Astro, Svelte, Wix, Webflow, and Angular.', 'Deep Audit', 'audit'],
  ['Analytics & Ad-Tracker Detector', 'Detects Google Analytics/GTM, Meta Pixel, DoubleClick, Hotjar, PostHog, and Clarity scripts.', 'Deep Audit', 'audit'],
  ['DOM Resource Counter (Scripts/Iframes/CSS)', 'Counts embedded <script>, <iframe>, and stylesheet tags on the live homepage.', 'Deep Audit', 'audit'],
  ['SEO & Social Metadata Verifier', 'Checks OpenGraph, Twitter Card, Canonical link, HTML lang, and mobile viewport tags.', 'Deep Audit', 'audit'],
  ['Real-Time Protocol Signal Detector', 'Detects WebSocket, WebRTC, and Service Worker usage that school proxies may throttle.', 'Deep Audit', 'audit'],
  ['robots.txt Crawler Rule Analyzer', 'Fetches /robots.txt to verify availability and count Disallow rules and Sitemap directives.', 'Deep Audit', 'audit'],
  ['Well-Known File Discovery Suite', 'Probes /sitemap.xml, /.well-known/security.txt, /ads.txt, and /manifest.json in parallel.', 'Deep Audit', 'audit'],

  // 61–85: RDAP Domain Age, Path Prober, Jitter Lab & Extended Subdomains
  ['RDAP Domain Registration & Age Lookup', 'Queries public RDAP registries for registration date, expiry, registrar, and exact age in days.', 'Deep Audit', 'audit'],
  ['Newly-Registered Domain (<90d) Risk Flag', 'Warns when a domain is under 90 days old — a top trigger for Lightspeed Newly Seen blocks.', 'Deep Audit', 'audit'],
  ['DNSSEC Delegation Verifier', 'Reads RDAP secureDNS delegation data to confirm whether DNSSEC signing is enabled.', 'DNS & TLS', 'audit'],
  ['Domain Registrar & Lock Status Viewer', 'Displays the domain registrar name and ICANN registry status codes.', 'Deep Audit', 'audit'],
  ['Subpage Path Prober (Up to 10 Paths)', 'Probes /, /about, /login, /docs, /blog, /help, /play, /search or custom paths in parallel.', 'Deep Audit', 'audit'],
  ['Custom Path Availability Tester', 'Enter any custom subpaths (e.g. /games, /math, /portal) to see which sections load vs redirect.', 'Deep Audit', 'audit'],
  ['Multi-Sample Latency & Jitter Benchmarker', 'Runs 2–5 sequential live probes to compute Min, Avg, Max latency and network jitter.', 'Deep Audit', 'audit'],
  ['Connection Reliability & Packet Success Meter', 'Calculates probe success percentage across repeated live requests to spot flaky routes.', 'Deep Audit', 'audit'],
  ['Grade-Level Suitability Classifier', 'Estimates whether a site fits K–12 Elementary, Middle/High School, or Staff-only policies.', 'Deep Audit', 'audit'],
  ['CIPA Compliance Sensitivity Detector', 'Flags categories commonly mandated for strict federal CIPA blocking in K-12 schools.', 'Deep Audit', 'audit'],
  ['SmartPlay Video Filtering Detector', 'Highlights domains subject to Lightspeed SmartPlay per-video classroom filtering.', 'Deep Audit', 'audit'],
  ['Extended 16-Subdomain Deep Scanner', 'Scans 16 common subdomains (www, m, app, play, docs, beta, api, cdn, blog, help, support, portal, login, student, classroom, mail).', 'Scanning', 'scanner'],
  ['Full 16-Category School Network Matrix', 'Probes 16 distinct Lightspeed categories directly from your browser to build a full Wi-Fi map.', 'Network', 'network'],
  ['School Filter Vendor Reference & Identifier', 'Helps distinguish Lightspeed Filter, GoGuardian, Securly, ContentKeeper, Umbrella, and Linewize.', 'Network', 'network'],
  ['Custom School Bell Schedule Simulator', 'Configure your exact school start and dismissal times to test daytime vs after-school rules.', 'Network', 'network'],
  ['Browser Online & Connection Diagnostics', 'Reads browser network connection type, estimated downlink speed, RTT, and online status.', 'Network', 'network'],
  ['DNS-over-HTTPS (DoH) Reachability Probe', 'Tests whether public DoH endpoints (Cloudflare / Google) are reachable or blocked on your Wi-Fi.', 'Network', 'network'],
  ['Browser Latency Stability Sampler', 'Measures direct device-to-canary response consistency during network environment audits.', 'Network', 'network'],
  ['Network Audit JSON/Text Report Export', 'Download or copy your complete 4-, 8-, or 16-category network audit findings.', 'Network', 'network'],
  ['Watchlist Folder & Group Organizer', 'Group pinned sites into School, Games, Research, Mirrors, or Custom collections.', 'Watchlist', 'watchlist'],
  ['Watchlist Change-Event Activity Log', 'Records timestamped history whenever any watched website flips between Allowed and Blocked.', 'Watchlist', 'watchlist'],
  ['Watchlist Uptime & Pass-Rate Tracker', 'Tracks cumulative scan counts and allowed-rate percentages for each pinned domain.', 'Watchlist', 'watchlist'],
  ['Watchlist Verdict-Flip Alert Sound', 'Optional subtle Web Audio chime when an auto-scan detects a domain changed block status.', 'Watchlist', 'watchlist'],
  ['Watchlist Status & Group Filter Bar', 'Filter pinned sites by group folder or by Changed, Blocked, and Allowed status.', 'Watchlist', 'watchlist'],
  ['Watchlist Bulk Add & Export', 'Add multiple domains at once or export your entire Watchlist to CSV/Text.', 'Watchlist', 'watchlist'],

  // 86–110: Advanced Compare, Wildcard Rules & Domain Tools
  ['3-Way Domain Comparison Matrix', 'Compare up to three websites side-by-side across verdict, speed, headers, and proxy need.', 'Compare', 'compare'],
  ['Security Header Battle Comparator', 'Directly compares HSTS, CSP, X-Content-Type-Options, and TLS across competing sites.', 'Compare', 'compare'],
  ['Category-Safe Mirror Suggestion Builder', 'Generates alternate subdomain and educational mirror ideas to race immediately.', 'Compare', 'compare'],
  ['Mirror Race Winner Auto-Launcher', 'Automatically highlights the fastest unblocked mirror with one-click adamx Browser launch.', 'Compare', 'compare'],
  ['Wildcard & Glob Override Rule Engine', 'Supports wildcard patterns like *.games.* or *.vercel.app in your Custom School Overrides.', 'Rules & Policy', 'tools'],
  ['Regex Pattern Override Matcher', 'Supports safe re: patterns (e.g. re:^play\\.) for power-user district rule simulation.', 'Rules & Policy', 'tools'],
  ['Live Rule & Policy Match Tester', 'Test any sample domain against your active District Preset and Custom Override rules instantly.', 'Rules & Policy', 'tools'],
  ['URL Structure & Query Parameter Inspector', 'Breaks any URL into protocol, host, port, pathname, hash, and individual query key/value pairs.', 'URL & Text', 'tools'],
  ['Tracking Parameter (UTM/fbclid) Stripper', 'Strips utm_*, fbclid, gclid, and referral noise from links with one-click copy.', 'URL & Text', 'tools'],
  ['URL Percent Encoder & Decoder', 'Safely encode or decode complex URLs and query strings locally in your browser.', 'URL & Text', 'tools'],
  ['IDN / Punycode Homograph Detector', 'Flags xn-- Punycode or non-ASCII characters that school filters often block as spoofing risks.', 'URL & Text', 'tools'],
  ['Domain Mirror & TLD Permutator', 'Generates .com, .org, .net, .io, .gg, .edu, www, m, and app permutations ready for Batch scan.', 'URL & Text', 'tools'],
  ['HTML / Markdown / JSON Link Parser', 'Extracts domains cleanly from raw HTML anchors, Markdown links, CSVs, and JSON blobs.', 'URL & Text', 'tools'],
  ['Multi-Profile Workspace Switcher', 'Switch between saved named profiles (e.g. School Chromebook, Home Wi-Fi, Library) with separate rules.', 'Rules & Policy', 'tools'],
  ['Quick-Preset Domain Pack Loader', 'Load curated preset packs (School Core, Games Test, AI Tools, Dev & Code) in one click.', 'Rules & Policy', 'tools'],
  ['Saved Check Collections & Favorites', 'Star important websites across your history to keep a quick-access favorites list.', 'Scanning', 'scanner'],
  ['Per-Domain Custom Tagging System', 'Add searchable tags like #math, #mirror, or #class to organize checked domains.', 'Scanning', 'scanner'],
  ['Batch Scan Live Progress & Summary Bar', 'Displays real-time breakdown of Allowed, Blocked, Flagged, and Offline counts after each batch.', 'Scanning', 'scanner'],
  ['Batch Export & Bulk-Pin Actions', 'Pin all working sites or all sites from a batch run directly into your Watchlist.', 'Scanning', 'scanner'],
  ['History Deduplication & Latest-Merge Engine', 'Smartly updates existing domains on re-check while preserving up to 250 history records.', 'Scanning', 'scanner'],
  ['Multi-Format Report Generator (7 Formats)', 'Export results as CSV, JSON, Markdown, Markdown Table, Plain Text, TSV, or cURL snippet.', 'Export & Share', 'scanner'],
  ['Browser Bookmark HTML Exporter', 'Export your Allowed or Watchlist sites as a standard Netscape bookmarks.html file.', 'Export & Share', 'tools'],
  ['Shareable Diagnostic Summary Builder', 'Generates a clean copy-pasteable report card for teachers, classmates, or IT tickets.', 'Export & Share', 'scanner'],
  ['Client-Side Search Indexing Across Notes & Tags', 'Instant sub-millisecond filtering across domain, title, category, verdict, notes, and tags.', 'Scanning', 'scanner'],
  ['Zero-Telemetry Offline-First Local Engine', 'All history, notes, overrides, and profiles stay private in your browser with instant startup.', 'Productivity', 'tools'],

  // 111–130: Deep Analytics & Telemetry Dashboards
  ['P50 / P90 / P99 Latency Percentile Calculator', 'Computes median (P50), 90th (P90), and 99th (P99) percentile server response times.', 'Analytics', 'analytics'],
  ['Security Header Adoption Analytics', 'Measures % of checked sites supporting HTTPS, HSTS, CSP, and X-Content-Type-Options.', 'Analytics', 'analytics'],
  ['CDN & Hosting Provider Distribution Chart', 'Visualizes how many checked sites run on Cloudflare, Fastly, CloudFront, Vercel, or Google.', 'Analytics', 'analytics'],
  ['Top-Level Domain (TLD) Breakdown Chart', 'Groups your checked history by .com, .org, .edu, .io, .gg, .net, and custom TLDs.', 'Analytics', 'analytics'],
  ['Redirect Overhead & Chain Analytics', 'Tracks redirect frequency, average hop count, and sites with multi-hop redirect chains.', 'Analytics', 'analytics'],
  ['Frame-Blocking & Proxy Need Rate Chart', 'Calculates the exact share of checked websites requiring adamx Browser proxy routing.', 'Analytics', 'analytics'],
  ['Device vs. Server Reachability Matrix', 'Cross-tabulates sites reachable on public internet vs blocked locally on your device.', 'Analytics', 'analytics'],
  ['Category Risk Distribution Histogram', 'Breaks down your dataset across Blocked, Usually Blocked, District Dependent, Allowed, and Uncategorized.', 'Analytics', 'analytics'],
  ['Cache Hit Efficiency Tracker', 'Tracks server cache hits vs live origin lookups across your session history.', 'Analytics', 'analytics'],
  ['Dynamic Hosting Exposure Meter', 'Shows what percentage of checked sites sit on free/dynamic hosts like .vercel.app or .github.io.', 'Analytics', 'analytics'],
  ['Average Speed by Category Comparison', 'Compares average server response latency across your most-checked Lightspeed categories.', 'Analytics', 'analytics'],
  ['Device vs. Server Latency Delta Analyzer', 'Measures extra millisecond overhead added by your school network or filter proxy.', 'Analytics', 'analytics'],
  ['Hourly Activity Distribution Chart', 'Visualizes when your checks were run across the day to spot school-hours patterns.', 'Analytics', 'analytics'],
  ['Top Redirected Domains List', 'Highlights websites with the longest redirect chains or cross-domain hops.', 'Analytics', 'analytics'],
  ['Slowest Device-Probe Bottleneck List', 'Surfaces sites that respond fast publicly but stall or time out on your device.', 'Analytics', 'analytics'],
  ['Printable / Copyable Analytics Executive Brief', 'Generates a clean text summary of all KPIs, block rates, and percentiles for sharing.', 'Analytics', 'analytics'],
  ['Analytics Scope Filter (All vs Watchlist vs Starred)', 'Switch analytics charts dynamically between All History, Starred Favorites, or Pinned Watchlist.', 'Analytics', 'analytics'],
  ['Interactive Drill-Down Inspection', 'Click any site in latency leaderboards or analytics lists to jump straight to its full report.', 'Analytics', 'analytics'],
  ['Searchable 260-Feature Command Directory', 'Filter all 130 Main + 130 Normal features by keyword or category and jump straight to any tool.', 'Productivity', 'scanner'],
  ['Unified Keyboard-First Workspace Navigation', 'Navigate all 7 tabs, focus search, toggle batch mode, and abort checks without leaving the keyboard.', 'Productivity', 'scanner'],
]);

/* ============================================================================
 * 130 NORMAL FEATURES (30 Original + 100 New Everyday Quality-of-Life Features)
 * ========================================================================== */
export const LIGHTSPEED_NORMAL_FEATURES: CheckerFeatureItem[] = makeFeatureList([
  // 1–30: Original Everyday Utilities
  ['Quick-Test Domain Presets', 'One-click buttons for common school test websites right under the URL bar.', 'Productivity', 'scanner'],
  ['Custom Quick-Preset Manager', 'Add or remove your own favorite one-click test domains in the quick-check bar.', 'Productivity', 'tools'],
  ['Smart URL Auto-Clean on Paste', 'Strips quotes, spaces, view-source prefixes, and utm tracking parameters automatically.', 'URL & Text', 'scanner'],
  ['Domain Typo Auto-Fix Helper', 'Spots typos like .con, .ogr, or htpps:// and offers an instant one-click correction.', 'URL & Text', 'scanner'],
  ['One-Click adamx Browser Launch', 'Opens any checked http/https website straight inside the proxied adamx Browser.', 'Scanning', 'scanner'],
  ['Copy Plain-Text Report', 'Copies a clean text summary of any website check to your clipboard.', 'Export & Share', 'scanner'],
  ['Copy Markdown Report', 'Copies a formatted Markdown breakdown ready for Discord, Docs, or notes.', 'Export & Share', 'scanner'],
  ['Copy Raw JSON Record', 'Copies the full structured diagnostic JSON for any checked website.', 'Export & Share', 'scanner'],
  ['Copy Final Normalized URL', 'One-click copy of the clean final destination URL after redirects.', 'Export & Share', 'scanner'],
  ['Export History to Spreadsheet-Safe CSV', 'Downloads checked sites as a formula-safe .csv file.', 'Export & Share', 'scanner'],
  ['Export History to JSON', 'Downloads checked sites as formatted .json data.', 'Export & Share', 'scanner'],
  ['Filtered-View Aware Export', 'CSV and JSON exports automatically match your active search and filter view.', 'Export & Share', 'scanner'],
  ['Import Domain Lists (.txt / .csv)', 'Upload a local text or CSV file of domains directly into Batch mode.', 'URL & Text', 'scanner'],
  ['Deduplicate & Clean Batch List', 'One-click button cleans messy pasted lines and removes duplicate URLs in Batch mode.', 'URL & Text', 'scanner'],
  ['Send Batch Results to Watchlist', 'Pin all domains from your latest batch run into your Watchlist in one click.', 'Watchlist', 'scanner'],
  ['Searchable Check History', 'Instant keyword search across domains, page titles, categories, tags, and notes.', 'Scanning', 'scanner'],
  ['Status Filter Tabs', 'Filter check history by All, Blocked, Flagged, Allowed, Offline, or Starred.', 'Scanning', 'scanner'],
  ['Category Filter Dropdown', 'Filter check history down to any specific Lightspeed category.', 'Scanning', 'scanner'],
  ['Multi-Column History Sorting', 'Sort by Newest, Fastest, Slowest, Highest Risk, or Domain A–Z.', 'Scanning', 'scanner'],
  ['Compact vs. Comfortable Row Density', 'Toggle dense or comfortable history rows with persistent preference saving.', 'Productivity', 'scanner'],
  ['Per-Domain Personal Notes', 'Attach custom notes like "Works on library Wi-Fi" to any checked website.', 'Productivity', 'scanner'],
  ['Force Fresh Re-Check', 'Bypass the 30-second cache on any result or history row for a brand-new live check.', 'Scanning', 'scanner'],
  ['Delete Individual History Rows', 'Remove any single check entry without wiping the rest of your history.', 'Scanning', 'scanner'],
  ['Two-Click Safe Clear History', 'Requires a quick confirmation click before clearing all saved check history.', 'Scanning', 'scanner'],
  ['Quick Compare From Any Result', 'Send any active check directly into the Side-by-Side Compare tab.', 'Compare', 'compare'],
  ['Quick Subdomain Scan Button', 'Run a 6-host or 16-host subdomain scan straight from any active diagnostic card.', 'Scanning', 'scanner'],
  ['Keyboard Shortcuts (/ Esc 1–7)', 'Press / to search, Esc to stop or close panels, and 1–7 to jump between all 7 tabs.', 'Productivity', 'scanner'],
  ['Quick Unblock Email Shortcut', 'Jump from any blocked result straight to a pre-filled IT unblock email draft.', 'URL & Text', 'tools'],
  ['Searchable 260-Feature Directory', 'Search and browse all 130 Main + 130 Normal features and jump straight to any tool.', 'Productivity', 'scanner'],
  ['Automatic Local Preference Sync', 'Remembers your policy mode, watchlist, custom overrides, notes, presets, and history.', 'Productivity', 'tools'],

  // 31–65: Scanner, History & Result Card Ergonomics
  ['One-Click Send to Deep Audit', 'Launch a full DNS/TLS/Header Deep Audit straight from any checked result card.', 'Deep Audit', 'scanner'],
  ['Star / Favorite Any Domain', 'Toggle a star on any check result or history row to mark important school sites.', 'Productivity', 'scanner'],
  ['Starred-Only History Filter', 'Filter your history table down to only your starred favorite domains.', 'Scanning', 'scanner'],
  ['Inline Domain Tag Editor', 'Add or edit short tags (e.g. math, games, mirror) right on the active result card.', 'Productivity', 'scanner'],
  ['Quick Custom Allow Override Button', 'Mark the currently checked site as Force Allow in your school rules with one click.', 'Rules & Policy', 'scanner'],
  ['Quick Custom Block Override Button', 'Mark the currently checked site as Force Block in your school rules with one click.', 'Rules & Policy', 'scanner'],
  ['Copy cURL Diagnostic Command', 'Copies a ready-to-run terminal curl -I command for testing the active URL.', 'Export & Share', 'scanner'],
  ['Copy Markdown Table of History', 'Copies your filtered history view as a clean GitHub/Discord Markdown table.', 'Export & Share', 'scanner'],
  ['Export History to TSV (Excel Paste)', 'Downloads tab-separated values ideal for direct pasting into Google Sheets or Excel.', 'Export & Share', 'scanner'],
  ['Export Allowed-Only Domains (.txt)', 'Downloads a clean plain-text list of only Allowed domains from your current view.', 'Export & Share', 'scanner'],
  ['Export Blocked-Only Domains (.txt)', 'Downloads a clean plain-text list of only Blocked domains from your current view.', 'Export & Share', 'scanner'],
  ['Batch Sample Pack Selector', 'Load preset batch lists (School Mix, Game Portals, AI Tools, Dev Sites) with one click.', 'Scanning', 'scanner'],
  ['Batch Line Counter (Out of 50)', 'Live counter shows exact number of parsed valid domains before running a batch scan.', 'Scanning', 'scanner'],
  ['Sort Batch Input A–Z', 'Alphabetically sort pasted domains in the Batch textarea before checking.', 'URL & Text', 'scanner'],
  ['Clear Batch Textarea Button', 'Instantly reset the Batch textarea and clear previous batch error banners.', 'Scanning', 'scanner'],
  ['Pin Working-Only Batch Results', 'Pin only the Allowed/reachable sites from your latest batch run to Watchlist.', 'Watchlist', 'scanner'],
  ['Expand/Collapse All Deep Trace Toggle', 'Remember or quickly open the Deep Trace & Security Headers drawer on any result.', 'Scanning', 'scanner'],
  ['Relative Human Timestamps', 'Displays friendly timestamps ("just now", "4m ago") alongside tabular latency metrics.', 'Scanning', 'scanner'],
  ['Cached vs. Live Lookup Indicator', 'Clearly shows whether a result came from the 30s fast cache or a fresh origin probe.', 'Scanning', 'scanner'],
  ['Shift+B Instant Batch Mode Toggle', 'Keyboard shortcut switches between Single URL and Batch scanning modes.', 'Productivity', 'scanner'],
  ['Clear Single URL Button (X)', 'One-click clear button inside the URL input that automatically re-focuses typing.', 'Productivity', 'scanner'],
  ['Live Typo Detection for .nte / .eud / http;//', 'Catches extended common URL typos beyond .con and fixes them in one click.', 'URL & Text', 'scanner'],
  ['Paste Auto-Trim & Protocol Fix', 'Automatically removes surrounding quotes, brackets, and whitespace on paste.', 'URL & Text', 'scanner'],
  ['Alternative Domain Direct Check', 'Click any suggested unblocked alternative to run a live check on it immediately.', 'Scanning', 'scanner'],
  ['History Row Quick Re-Check Icon', 'Re-scan any row in the history table without retyping the domain.', 'Scanning', 'scanner'],
  ['History Row Quick Pin Toggle', 'Pin or unpin any domain directly from the check history table.', 'Watchlist', 'scanner'],
  ['History Row Quick Open in Browser', 'Launch any history domain in adamx Browser directly from its table row.', 'Scanning', 'scanner'],
  ['History Row Click-to-Inspect', 'Click any history row to load its full diagnostic card back into the spotlight.', 'Scanning', 'scanner'],
  ['History Search Clear Button', 'Instantly reset the history search filter with a single click.', 'Scanning', 'scanner'],
  ['Reset All History Filters Button', 'Restore All status, All categories, and empty search query in one click.', 'Scanning', 'scanner'],
  ['Auto-Scroll to Active Result', 'Smoothly brings newly inspected sites into focus when jumping from sub-tabs.', 'Productivity', 'scanner'],
  ['Up to 250 Saved History Records', 'Expanded local history capacity stores your last 250 unique website checks.', 'Productivity', 'scanner'],
  ['Subdomain Click-to-Inspect', 'Click any discovered subdomain (e.g. m.example.com) to inspect its full check card.', 'Scanning', 'scanner'],
  ['Subdomain 6 vs. 16 Mode Toggle', 'Choose fast 6-subdomain scan or comprehensive 16-subdomain deep scan inline.', 'Scanning', 'scanner'],
  ['Inline Security Header Pass/Fail Summary', 'Displays HSTS, CSP, nosniff, and Referrer-Policy status cleanly without clutter.', 'DNS & TLS', 'scanner'],

  // 66–95: Deep Audit, Network & Watchlist Ergonomics
  ['Deep Audit Quick-Test Presets', 'One-click example domains (wikipedia.org, khanacademy.org, github.com, poki.com) in Deep Audit.', 'Deep Audit', 'audit'],
  ['Copy Full Deep Audit JSON', 'Copy the complete DNS, TLS, header, and tech-stack audit JSON to clipboard.', 'Export & Share', 'audit'],
  ['Copy Deep Audit Summary Text', 'Copy a human-readable summary of Security Grade, TLS expiry, DNS, and CDN.', 'Export & Share', 'audit'],
  ['Jump from Deep Audit to Scanner', 'Run a live dual-layer Lightspeed block check on the audited domain in one click.', 'Deep Audit', 'audit'],
  ['Custom Path Preset Chips', 'Quickly load Web Core, School Portal, or App Endpoints into the Subpage Path Prober.', 'Deep Audit', 'audit'],
  ['One-Click Open Probed Path', 'Launch any working 200 OK subpage from Path Prober straight in adamx Browser.', 'Deep Audit', 'audit'],
  ['RDAP Quick Refresh Button', 'Re-run domain age and registration lookup on demand for any hostname.', 'Deep Audit', 'audit'],
  ['Latency Series Sample Count Picker (2–5)', 'Pick how many live ping samples (2, 3, 4, or 5) to run in the Jitter Benchmarker.', 'Deep Audit', 'audit'],
  ['TLS Expiry Warning Highlight', 'Clearly flags certificates expiring within 30 days or already expired.', 'DNS & TLS', 'audit'],
  ['DNS Record One-Click Copy', 'Copy resolved IPv4, IPv6, MX, or NS records straight to your clipboard.', 'DNS & TLS', 'audit'],
  ['Network Test Mode Switcher (4 / 8 / 16)', 'Run Quick 4-Site, Deep 8-Category, or Full 16-Category school filter scans.', 'Network', 'network'],
  ['Copy Network Audit Report', 'Copy your current Wi-Fi filter audit verdict and category results to clipboard.', 'Export & Share', 'network'],
  ['Custom Bell Schedule Start/End Inputs', 'Set your exact school start and end times (e.g. 08:00 to 15:15) with local save.', 'Network', 'network'],
  ['Reset Bell Schedule to Default', 'Restore standard 7:30 AM – 3:30 PM K-12 hours in one click.', 'Network', 'network'],
  ['Filter Vendor Quick Comparison Table', 'Scan side-by-side clues for identifying Lightspeed vs GoGuardian vs Securly.', 'Network', 'network'],
  ['Canary Card Click-to-Inspect', 'Click any category result in Network Test to view its complete server/browser report.', 'Network', 'network'],
  ['Browser DoH Test Button', 'One-click check to see if Cloudflare (1.1.1.1) and Google (dns.google) DoH work.', 'Network', 'network'],
  ['Watchlist 30s / 1m / 5m / 15m Timer', 'Flexible auto-scan intervals with live second-by-second countdown.', 'Watchlist', 'watchlist'],
  ['Watchlist Folder Dropdown per Site', 'Assign any pinned website to General, School, Games, Research, or Mirrors.', 'Watchlist', 'watchlist'],
  ['Watchlist Filter by Group', 'View all pinned sites or narrow down to a single Watchlist folder.', 'Watchlist', 'watchlist'],
  ['Watchlist Changed-Only Filter', 'Instantly isolate websites whose Lightspeed status changed since the previous scan.', 'Watchlist', 'watchlist'],
  ['Watchlist Alert Chime Toggle', 'Enable or mute the subtle alert chime when a site flips status during auto-refresh.', 'Watchlist', 'watchlist'],
  ['Watchlist Clear Change Log Button', 'Clear past status-flip activity entries in one click.', 'Watchlist', 'watchlist'],
  ['Watchlist Copy All Domains', 'Copy all pinned Watchlist domains as a newline-separated list.', 'Export & Share', 'watchlist'],
  ['Watchlist Bulk Paste Import', 'Paste multiple domains into Watchlist at once to pin them together.', 'Watchlist', 'watchlist'],
  ['Watchlist Uptime Badge Calculation', 'Displays real allowed-scan percentage and total scan count per watched domain.', 'Watchlist', 'watchlist'],
  ['Compare Swap Left/Right Button', 'Instantly swap the two domains in Side-by-Side Compare.', 'Compare', 'compare'],
  ['Compare Optional 3rd Domain Slot', 'Add a third website column anytime for a full 3-way comparison matrix.', 'Compare', 'compare'],
  ['Compare Quick Preset Pair Buttons', 'One-click matchups (Poki vs Coolmath, ChatGPT vs Gemini, YouTube vs Khan, GitHub vs Replit).', 'Compare', 'compare'],
  ['Mirror Race Preset Loader', 'Load curated mirror test lists (Math Games, AI Tools, Reference Sites) into Speed Racer.', 'Compare', 'compare'],

  // 96–130: Compare, Tools, Rules, Analytics & Directory Ergonomics
  ['Mirror Race Copy Winner URL', 'Copy the fastest winning mirror URL directly from the race banner.', 'Compare', 'compare'],
  ['Mirror Race Send All to Watchlist', 'Pin all raced mirror links into your Watchlist for ongoing monitoring.', 'Compare', 'compare'],
  ['District Preset Grade-Band Labels', 'Clearly displays Elementary, Middle, High School, or Staff grade targets per preset.', 'Rules & Policy', 'tools'],
  ['Custom Override Wildcard Hint Guide', 'Inline examples showing exact, wildcard (*.games.*), and regex (re:^play\\.) syntax.', 'Rules & Policy', 'tools'],
  ['Custom Override Search Filter', 'Quickly search your saved school override rules when your list grows large.', 'Rules & Policy', 'tools'],
  ['Clear All Custom Overrides Button', 'Safely remove all custom school rules with a confirmation step.', 'Rules & Policy', 'tools'],
  ['Rule Tester Instant Match Result', 'Type any URL to verify which District Preset or Custom Override rule matches it.', 'Rules & Policy', 'tools'],
  ['Extractor Clear & Paste Sample Buttons', 'Test the Bulk URL Extractor or reset messy input text in one click.', 'URL & Text', 'tools'],
  ['Extractor Copy Clean List Button', 'Copy extracted unique domains directly to clipboard without leaving Tools.', 'Export & Share', 'tools'],
  ['URL Inspector One-Click Clean & Copy', 'Remove tracking query parameters and copy the spotless URL instantly.', 'URL & Text', 'tools'],
  ['URL Encode / Decode Quick Switch', 'Encode or decode any pasted text/URL fragment locally with copy button.', 'URL & Text', 'tools'],
  ['Permutator Select TLDs & Subdomains', 'Generate domain variations and push them straight to Batch Scanner in one click.', 'URL & Text', 'tools'],
  ['Unblock Email 6-Template Switcher', 'Switch tone instantly between Teacher, IT Helpdesk, Short Ticket, Librarian, Club, and Parent.', 'URL & Text', 'tools'],
  ['Unblock Email mailto: Quick Draft', 'Open your drafted unblock request directly in your default email app if desired.', 'URL & Text', 'tools'],
  ['Quick-Preset Curated Packs', 'Load School Core, Games Check, AI Tools, or Coding Sites preset bars with one click.', 'Productivity', 'tools'],
  ['Workspace Profile Creator & Switcher', 'Save and switch between multiple named rule/watchlist configurations.', 'Productivity', 'tools'],
  ['Export Allowed Sites as bookmarks.html', 'Generate an importable Chrome/Edge/Firefox bookmarks file from your working sites.', 'Export & Share', 'tools'],
  ['Server Stats Live Refresh Button', 'Query live server cache count, TTL, and 50-URL batch capacity on demand.', 'Productivity', 'tools'],
  ['Category Directory Risk Filter', 'Filter the 25 Lightspeed categories by Blocked, Usually Blocked, District, or Allowed.', 'Rules & Policy', 'tools'],
  ['Category Directory Click-to-Test Examples', 'Click any example website in the 25-category table to run a live check right away.', 'Rules & Policy', 'tools'],
  ['Analytics Scope Switcher', 'Toggle Analytics between All Checked Sites, Watchlist Sites, and Starred Sites.', 'Analytics', 'analytics'],
  ['Copy Analytics Executive Summary', 'Copy all KPI numbers, verdict rates, and latency percentiles as clean plain text.', 'Export & Share', 'analytics'],
  ['Analytics Print Summary View', 'Trigger a clean browser print/PDF export of your Lightspeed analytics summary.', 'Export & Share', 'analytics'],
  ['Analytics Clickable Leaderboard Rows', 'Click any site in Fastest, Slowest, or Top Redirected lists to inspect its report.', 'Analytics', 'analytics'],
  ['Analytics Empty-State Guided CTA', 'Offers a direct one-click jump to Scanner when no analytics history exists yet.', 'Analytics', 'analytics'],
  ['260-Feature Directory Group Filter', 'Filter the 260-feature directory by group (Scanning, Deep Audit, DNS & TLS, Network, etc.).', 'Productivity', 'scanner'],
  ['260-Feature Directory Type Filter', 'Switch between All 260, 130 Main Features, or 130 Normal Features.', 'Productivity', 'scanner'],
  ['260-Feature Directory Instant Jump', 'Click any feature in the directory to close the drawer and open its exact tab.', 'Productivity', 'scanner'],
  ['260-Feature Live Match Counter', 'Shows exact matching count out of 130 Main and 130 Normal features as you search.', 'Productivity', 'scanner'],
  ['Dark & Light Theme Contrast Parity', 'Every tab, table, badge-free label, and input adapts cleanly to light and dark mode.', 'Productivity', 'scanner'],
  ['Tabular Numeral Metric Alignment', 'All latencies, scores, percentages, and counts use tabular-nums for jitter-free reading.', 'Productivity', 'scanner'],
  ['Single-Line Non-Wrapping Controls', 'Tabs, policy toggles, and action buttons stay crisp on a single line across viewports.', 'Productivity', 'scanner'],
  ['Graceful Network Error Banners', 'Clear, plain-language guidance whenever a domain fails DNS, times out, or is private.', 'Productivity', 'scanner'],
  ['Automatic Input Validation Guard', 'Prevents accidental empty submissions, malformed URLs, or oversized file uploads.', 'Productivity', 'scanner'],
  ['Instant Esc Close & Stop Handling', 'Pressing Esc reliably cancels active checks, closes the feature directory, or cancels clears.', 'Productivity', 'scanner'],
]);

export const LIGHTSPEED_CATEGORY_DIRECTORY: LightspeedCategoryDirectoryItem[] = [
  {
    id: 'proxy',
    name: 'Proxy & Anonymizers',
    defaultRisk: 'blocked',
    k12Behavior: 'Strictly blocked on virtually all school Lightspeed profiles.',
    examples: ['now.gg', 'croxyproxy.com', 'hide.me', 'proxyium.com'],
  },
  {
    id: 'games',
    name: 'Games',
    defaultRisk: 'blocked',
    k12Behavior: 'Blocked during school hours; a few math-tagged sites may be exempted.',
    examples: ['poki.com', 'crazygames.com', 'roblox.com', 'coolmathgames.com'],
  },
  {
    id: 'social',
    name: 'Social Networking',
    defaultRisk: 'blocked',
    k12Behavior: 'Blocked across student policies to limit distractions and protect privacy.',
    examples: ['tiktok.com', 'instagram.com', 'snapchat.com', 'x.com'],
  },
  {
    id: 'chat',
    name: 'Forums & Chat',
    defaultRisk: 'blocked',
    k12Behavior: 'Typically blocked under K-12 CIPA and student safety rules.',
    examples: ['discord.com', 'reddit.com', 'character.ai', 'web.telegram.org'],
  },
  {
    id: 'mature',
    name: 'Mature / Restricted',
    defaultRisk: 'blocked',
    k12Behavior: 'Permanently blocked under federal CIPA compliance.',
    examples: ['Gambling, adult, and unsafe domains'],
  },
  {
    id: 'vpn',
    name: 'VPN & Tunneling',
    defaultRisk: 'blocked',
    k12Behavior: 'Blocked on school networks to preserve filtering compliance.',
    examples: ['nordvpn.com', 'protonvpn.com', 'windscribe.com', 'torproject.org'],
  },
  {
    id: 'cloud_gaming',
    name: 'Cloud Gaming Platforms',
    defaultRisk: 'blocked',
    k12Behavior: 'Blocked due to high bandwidth usage and remote-browser game streaming.',
    examples: ['now.gg', 'xbox.com', 'geforcenow.com', 'boosteroid.com'],
  },
  {
    id: 'p2p',
    name: 'File Sharing & P2P',
    defaultRisk: 'blocked',
    k12Behavior: 'Blocked to prevent unauthorized file downloads and malware.',
    examples: ['mega.nz', 'mediafire.com', 'wetransfer.com'],
  },
  {
    id: 'streaming',
    name: 'Streaming & Entertainment',
    defaultRisk: 'usually_blocked',
    k12Behavior: 'Usually blocked to conserve school bandwidth.',
    examples: ['netflix.com', 'twitch.tv', 'spotify.com', 'crunchyroll.com'],
  },
  {
    id: 'music',
    name: 'Music & Audio Streaming',
    defaultRisk: 'usually_blocked',
    k12Behavior: 'Often blocked during class hours, sometimes allowed during study hall.',
    examples: ['spotify.com', 'soundcloud.com', 'pandora.com', 'music.apple.com'],
  },
  {
    id: 'shopping',
    name: 'Shopping & E-Commerce',
    defaultRisk: 'usually_blocked',
    k12Behavior: 'Often blocked for students and allowed for staff accounts.',
    examples: ['amazon.com', 'ebay.com', 'temu.com', 'nike.com'],
  },
  {
    id: 'url_shorteners',
    name: 'URL Shorteners & Redirectors',
    defaultRisk: 'usually_blocked',
    k12Behavior: 'Frequently blocked or inspected because short links can hide blocked destinations.',
    examples: ['bit.ly', 'tinyurl.com', 't.co', 'rb.gy'],
  },
  {
    id: 'uncategorized',
    name: 'Uncategorized / Newly Seen',
    defaultRisk: 'uncategorized',
    k12Behavior: 'Many strict K-12 Lightspeed profiles auto-block newly registered or unrated sites.',
    examples: ['Brand-new domains < 90 days old'],
  },
  {
    id: 'youtube',
    name: 'Video & SmartPlay (YouTube)',
    defaultRisk: 'district_dependent',
    k12Behavior: 'Filtered per-video using Lightspeed SmartPlay & Restricted Mode.',
    examples: ['youtube.com', 'youtu.be', 'vimeo.com'],
  },
  {
    id: 'ai',
    name: 'Generative AI',
    defaultRisk: 'district_dependent',
    k12Behavior: 'Varies widely: some districts block ChatGPT while permitting Gemini or MagicSchool.',
    examples: ['chatgpt.com', 'claude.ai', 'gemini.google.com', 'perplexity.ai'],
  },
  {
    id: 'dynamic_host',
    name: 'Free & Dynamic Hosting',
    defaultRisk: 'district_dependent',
    k12Behavior: 'Subdomains on free app hosts are frequently auto-flagged as Uncategorized.',
    examples: ['*.vercel.app', '*.github.io', '*.pages.dev', '*.netlify.app'],
  },
  {
    id: 'developer',
    name: 'Developer & Code Hosting',
    defaultRisk: 'district_dependent',
    k12Behavior: 'Commonly allowed for CS students, though user-hosted pages may be restricted.',
    examples: ['github.com', 'stackoverflow.com', 'codepen.io', 'replit.com'],
  },
  {
    id: 'sports',
    name: 'Sports & Recreation',
    defaultRisk: 'district_dependent',
    k12Behavior: 'Allowed in many high schools, sometimes restricted during testing periods.',
    examples: ['espn.com', 'nba.com', 'nfl.com', 'chess.com'],
  },
  {
    id: 'general',
    name: 'General / District Policy',
    defaultRisk: 'district_dependent',
    k12Behavior: 'Depends on grade level and local IT allowlists.',
    examples: ['quora.com', 'brainly.com', 'goodreads.com', 'imdb.com'],
  },
  {
    id: 'search',
    name: 'Search Engines (SafeSearch Enforced)',
    defaultRisk: 'usually_allowed',
    k12Behavior: 'Allowed with forced SafeSearch enforcement via DNS/header injection.',
    examples: ['google.com', 'bing.com', 'duckduckgo.com'],
  },
  {
    id: 'news',
    name: 'News & Media',
    defaultRisk: 'usually_allowed',
    k12Behavior: 'Generally permitted for research and classroom current events.',
    examples: ['nytimes.com', 'bbc.com', 'npr.org', 'reuters.com'],
  },
  {
    id: 'productivity',
    name: 'Productivity & Cloud',
    defaultRisk: 'usually_allowed',
    k12Behavior: 'Core classroom tools are allowed by default.',
    examples: ['docs.google.com', 'classroom.google.com', 'canva.com', 'office.com'],
  },
  {
    id: 'stem',
    name: 'Math, Science & STEM Labs',
    defaultRisk: 'usually_allowed',
    k12Behavior: 'Whitelisted for coursework, graphing, simulations, and labs.',
    examples: ['desmos.com', 'wolframalpha.com', 'phet.colorado.edu', 'ptable.com'],
  },
  {
    id: 'government',
    name: 'Government & Civic Research',
    defaultRisk: 'usually_allowed',
    k12Behavior: 'Allowed across K-12 networks (.gov, .mil, state portals).',
    examples: ['nasa.gov', 'loc.gov', 'noaa.gov', 'census.gov'],
  },
  {
    id: 'education',
    name: 'Education & Reference',
    defaultRisk: 'usually_allowed',
    k12Behavior: 'Whitelisted across K-12 Lightspeed policies (.edu, .gov, .k12).',
    examples: ['khanacademy.org', 'wikipedia.org', 'quizlet.com', 'scratch.mit.edu'],
  },
];

export const DISTRICT_PRESET_PROFILES: DistrictPresetProfile[] = [
  {
    id: 'elementary',
    name: 'Elementary Strict (K–5)',
    policy: 'strict',
    description: 'Blocks uncategorized domains, AI tools, social media, games, and dynamic hosts.',
    blocksUncategorized: true,
    blocksAi: true,
    gradeBand: 'Grades K–5',
  },
  {
    id: 'testing_lockdown',
    name: 'State Testing / Exam Lockdown',
    policy: 'strict',
    description: 'Ultra-strict mode allowing only whitelisted education & reference domains.',
    blocksUncategorized: true,
    blocksAi: true,
    gradeBand: 'Testing Mode',
  },
  {
    id: 'middle',
    name: 'Middle School Standard (6–8)',
    policy: 'standard',
    description: 'Standard K-12 Lightspeed defaults: blocks Games, Proxy, Social, and Chat.',
    blocksUncategorized: true,
    blocksAi: false,
    gradeBand: 'Grades 6–8',
  },
  {
    id: 'highschool',
    name: 'High School Balanced (9–12)',
    policy: 'standard',
    description: 'Allows developer docs, research, and SmartPlay video while blocking games/proxies.',
    blocksUncategorized: false,
    blocksAi: false,
    gradeBand: 'Grades 9–12',
  },
  {
    id: 'stem_cs',
    name: 'AP Computer Science / STEM Lab',
    policy: 'standard',
    description: 'Permits code hosting, cloud docs, and math tools while keeping CIPA blocks active.',
    blocksUncategorized: false,
    blocksAi: false,
    gradeBand: 'STEM / CS',
  },
  {
    id: 'library_research',
    name: 'Library & Research Media Center',
    policy: 'standard',
    description: 'Optimized for news archives, reference encyclopedias, and academic journals.',
    blocksUncategorized: false,
    blocksAi: false,
    gradeBand: 'Media Center',
  },
  {
    id: 'afterschool',
    name: 'After-School / Extended Hours',
    policy: 'relaxed',
    description: 'Simulates relaxed Lightspeed after-hours filtering rules once bell schedule ends.',
    blocksUncategorized: false,
    blocksAi: false,
    gradeBand: 'After-Hours',
  },
  {
    id: 'staff_faculty',
    name: 'Teacher & Staff Policy',
    policy: 'relaxed',
    description: 'Simulates faculty network rules where shopping, AI, and general web are usually open.',
    blocksUncategorized: false,
    blocksAi: false,
    gradeBand: 'Staff',
  },
  {
    id: 'guest_wifi',
    name: 'School Guest Wi-Fi',
    policy: 'standard',
    description: 'CIPA-compliant visitor network that allows news/streaming but blocks proxies and mature sites.',
    blocksUncategorized: false,
    blocksAi: false,
    gradeBand: 'Visitor',
  },
  {
    id: 'home_open',
    name: 'Home / Unfiltered Baseline',
    policy: 'relaxed',
    description: 'Baseline home Wi-Fi comparison with minimal filtering restrictions.',
    blocksUncategorized: false,
    blocksAi: false,
    gradeBand: 'Home Wi-Fi',
  },
];

export const QUICK_PRESET_PACKS: Array<{ id: string; label: string; domains: string[] }> = [
  {
    id: 'core',
    label: 'School Mix',
    domains: ['poki.com', 'coolmathgames.com', 'youtube.com', 'chatgpt.com', 'now.gg', 'khanacademy.org', 'wikipedia.org', 'discord.com'],
  },
  {
    id: 'games',
    label: 'Game Portals',
    domains: ['poki.com', 'crazygames.com', 'coolmathgames.com', 'hoodamath.com', 'scratch.mit.edu', 'roblox.com', 'itch.io', 'chess.com'],
  },
  {
    id: 'ai',
    label: 'AI & Study',
    domains: ['chatgpt.com', 'gemini.google.com', 'claude.ai', 'perplexity.ai', 'wolframalpha.com', 'desmos.com', 'quizlet.com', 'khanacademy.org'],
  },
  {
    id: 'dev',
    label: 'Dev & Cloud',
    domains: ['github.com', 'stackoverflow.com', 'codepen.io', 'replit.com', 'vercel.com', 'netlify.com', 'docs.google.com', 'canva.com'],
  },
];

export function detectDomainTypo(rawInput: string): {
  suggestion: string;
  reason: string;
} | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (/^htpps?:\/\//i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/^htpps?:\/\//i, 'https://'),
      reason: 'Fixed "htpps://" typo to "https://"',
    };
  }
  if (/^https?;\/\//i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/^https?;\/\//i, 'https://'),
      reason: 'Fixed semicolon in protocol to "https://"',
    };
  }
  if (/^https:\/[^/]/i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/^https:\//i, 'https://'),
      reason: 'Fixed missing slash in "https://"',
    };
  }
  if (/^www,/i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/^www,/i, 'www.'),
      reason: 'Replaced comma with dot after "www"',
    };
  }
  if (/\.con(\/|$)/i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/\.con(\/|$)/i, '.com$1'),
      reason: 'Did you mean ".com" instead of ".con"?',
    };
  }
  if (/\.cmo(\/|$)/i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/\.cmo(\/|$)/i, '.com$1'),
      reason: 'Did you mean ".com" instead of ".cmo"?',
    };
  }
  if (/\.ogr(\/|$)/i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/\.ogr(\/|$)/i, '.org$1'),
      reason: 'Did you mean ".org" instead of ".ogr"?',
    };
  }
  if (/\.nte(\/|$)/i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/\.nte(\/|$)/i, '.net$1'),
      reason: 'Did you mean ".net" instead of ".nte"?',
    };
  }
  if (/\.eud(\/|$)/i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/\.eud(\/|$)/i, '.edu$1'),
      reason: 'Did you mean ".edu" instead of ".eud"?',
    };
  }
  if (/,com(\/|$)/i.test(trimmed)) {
    return {
      suggestion: trimmed.replace(/,com(\/|$)/i, '.com$1'),
      reason: 'Replaced comma with dot in ".com"',
    };
  }
  return null;
}

export function extractDomainsFromMessyText(text: string, maxItems = 50): string[] {
  const matches =
    text.match(
      /https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s"'<>)\],}]*)?|(?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|io|gg|app|dev|ai|tv|me|co|us|uk|ca|games|xyz|site|club|lol|info|biz|tech|school)(?:\/[^\s"'<>)\],}]*)?/gi,
    ) || [];

  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const cleaned = m.replace(/[),.;!?'"}\]]+$/, '').trim();
    const key = cleaned.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

export function getSchoolHoursStatus(
  now = new Date(),
  customStart = '07:30',
  customEnd = '15:30',
): {
  isSchoolHours: boolean;
  label: string;
  detail: string;
} {
  const parseHHMM = (val: string, fallback: number): number => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(val.trim());
    if (!m) return fallback;
    const h = Math.min(23, Math.max(0, Number(m[1])));
    const min = Math.min(59, Math.max(0, Number(m[2])));
    return h * 60 + min;
  };
  const startMins = parseHHMM(customStart, 7 * 60 + 30);
  const endMins = parseHHMM(customEnd, 15 * 60 + 30);
  const day = now.getDay();
  const mins = now.getHours() * 60 + now.getMinutes();
  const isWeekday = day >= 1 && day <= 5;
  const inWindow = isWeekday && mins >= startMins && mins <= endMins;

  if (inWindow) {
    return {
      isSchoolHours: true,
      label: 'School Hours Active',
      detail: `Mon–Fri ${customStart}–${customEnd} local time — Lightspeed strict daytime schedules are usually active.`,
    };
  }
  return {
    isSchoolHours: false,
    label: 'After-School / Weekend Hours',
    detail: `Outside your ${customStart}–${customEnd} weekday bell schedule — some districts relax Games or Streaming rules during after-hours.`,
  };
}

export function generateItUnblockEmail(params: {
  domain: string;
  category: string;
  className: string;
  purpose: string;
  studentName: string;
  templateId?: UnblockTemplateId;
}): { subject: string; body: string } {
  const cleanDomain = params.domain.trim() || 'example.org';
  const cleanUrl = `https://${cleanDomain.replace(/^https?:\/\//i, '')}`;
  const cls = params.className.trim() || 'my class';
  const purpose =
    params.purpose.trim() || 'completing research and coursework assignments';
  const sender = params.studentName.trim() || 'Student';
  const cat = params.category || 'Uncategorized';
  const tpl = params.templateId || 'teacher';

  if (tpl === 'short_ticket') {
    return {
      subject: `Lightspeed Review Ticket: ${cleanDomain}`,
      body: [
        `URL: ${cleanUrl}`,
        `Detected Category: ${cat}`,
        `Class / Department: ${cls}`,
        `Educational Use: ${purpose}`,
        `Requested By: ${sender}`,
        '',
        'Requesting review/allowlisting in Lightspeed Filter for classroom use.',
      ].join('\n'),
    };
  }

  if (tpl === 'it_helpdesk') {
    return {
      subject: `Lightspeed Filter Recategorization / Allowlist Request: ${cleanDomain}`,
      body: [
        'Hello District IT Helpdesk,',
        '',
        `I am writing to request a Lightspeed Filter review for ${cleanDomain}, which is currently flagged under "${cat}".`,
        '',
        `Website URL: ${cleanUrl}`,
        `Class / Course: ${cls}`,
        `Instructional Purpose: ${purpose}`,
        '',
        'If this site meets district safety guidelines, could it please be added to the student allowlist or recategorized?',
        '',
        'Thank you for your help,',
        sender,
      ].join('\n'),
    };
  }

  if (tpl === 'librarian') {
    return {
      subject: `Research Website Review Request: ${cleanDomain}`,
      body: [
        'Hello School Media Specialist / Librarian,',
        '',
        `I am working on a research assignment for ${cls} and ran into a Lightspeed Filter block on ${cleanDomain}.`,
        '',
        `Resource Link: ${cleanUrl}`,
        `Current Filter Category: ${cat}`,
        `How It Helps: ${purpose}`,
        '',
        'Could you recommend whether this resource can be reviewed for student access or suggest an approved database alternative?',
        '',
        'Thank you,',
        sender,
      ].join('\n'),
    };
  }

  if (tpl === 'club_advisor') {
    return {
      subject: `Club / Activity Website Allowlist Request: ${cleanDomain}`,
      body: [
        'Hello Club Advisor,',
        '',
        `For our ${cls} meetings/projects, we need access to ${cleanDomain}, which appears to be blocked on school Chromebooks (${cat}).`,
        '',
        `Website: ${cleanUrl}`,
        `Project Need: ${purpose}`,
        '',
        'Would you be able to submit an IT allowlist request so members can use this tool during club hours?',
        '',
        'Thanks so much,',
        sender,
      ].join('\n'),
    };
  }

  if (tpl === 'parent') {
    return {
      subject: `Parent Inquiry: Educational Website Access (${cleanDomain})`,
      body: [
        'Hello School Technology Team,',
        '',
        `My student is using ${cleanDomain} for ${cls} (${purpose}), and it appears to be blocked by Lightspeed Filter under "${cat}".`,
        '',
        `Website: ${cleanUrl}`,
        '',
        'Could your team please review whether this educational resource can be approved for student devices?',
        '',
        'Sincerely,',
        sender,
      ].join('\n'),
    };
  }

  return {
    subject: `Website Review / Unblock Request: ${cleanDomain}`,
    body: [
      'Hello Teacher / IT Support,',
      '',
      `Could you please review ${cleanDomain} in Lightspeed Filter for ${cls}?`,
      '',
      `Website: ${cleanUrl}`,
      `Current Detected Category: ${cat}`,
      `Educational Purpose: ${purpose}`,
      '',
      'Thank you for taking a look and helping with our coursework!',
      '',
      'Best regards,',
      sender,
    ].join('\n'),
  };
}

export function matchesDomainRulePattern(hostname: string, pattern: string): boolean {
  const cleanHost = hostname.toLowerCase().replace(/^www\./, '');
  const raw = pattern.trim().toLowerCase();
  if (!raw) return false;

  if (raw.startsWith('re:')) {
    const expr = raw.slice(3).trim();
    if (!expr || expr.length > 80) return false;
    try {
      const re = new RegExp(expr, 'i');
      return re.test(cleanHost);
    } catch {
      return false;
    }
  }

  if (raw.includes('*')) {
    const escaped = raw
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*');
    try {
      const re = new RegExp(`^${escaped}$`, 'i');
      return re.test(cleanHost);
    } catch {
      return false;
    }
  }

  const target = raw.replace(/^www\./, '');
  return cleanHost === target || cleanHost.endsWith(`.${target}`);
}

export interface UrlStructureAnalysis {
  valid: boolean;
  original: string;
  protocol: string;
  hostname: string;
  port: string;
  pathname: string;
  hash: string;
  params: Array<{ key: string; value: string; isTracker: boolean }>;
  cleanedUrl: string;
  removedTrackerCount: number;
  isPunycode: boolean;
  hasNonAscii: boolean;
  tld: string;
  subdomainDepth: number;
}

const TRACKING_PARAM_RE =
  /^(utm_[a-z0-9_]+|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|igshid|si|spm|yclid|_hsenc|_hsmi)$/i;

export function analyzeUrlStructure(input: string): UrlStructureAnalysis | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    const params: Array<{ key: string; value: string; isTracker: boolean }> = [];
    const cleanUrlObj = new URL(parsed.toString());
    let removedTrackerCount = 0;

    parsed.searchParams.forEach((value, key) => {
      const isTracker = TRACKING_PARAM_RE.test(key);
      params.push({ key, value, isTracker });
      if (isTracker) {
        cleanUrlObj.searchParams.delete(key);
        removedTrackerCount += 1;
      }
    });

    const parts = parsed.hostname.split('.').filter(Boolean);
    const tld = parts.length >= 2 ? `.${parts[parts.length - 1]}` : '';
    const subdomainDepth = Math.max(0, parts.length - 2);
    const isPunycode = parsed.hostname.includes('xn--');
    const hasNonAscii = /[^\x20-\x7E]/.test(trimmed);

    return {
      valid: true,
      original: trimmed,
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? '443' : '80'),
      pathname: parsed.pathname,
      hash: parsed.hash,
      params,
      cleanedUrl: cleanUrlObj.toString(),
      removedTrackerCount,
      isPunycode,
      hasNonAscii,
      tld,
      subdomainDepth,
    };
  } catch {
    return null;
  }
}

export function generateDomainPermutations(rawDomain: string): string[] {
  const clean = rawDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0];
  if (!clean || !clean.includes('.')) return [];

  const parts = clean.split('.');
  const stem = parts[0];
  if (!stem) return [];

  const tlds = ['com', 'org', 'net', 'io', 'gg', 'edu', 'app', 'dev'];
  const subs = ['www', 'm', 'app', 'play', 'docs', 'beta', 'portal'];

  const set = new Set<string>();
  for (const tld of tlds) {
    set.add(`${stem}.${tld}`);
  }
  for (const sub of subs) {
    set.add(`${sub}.${clean}`);
  }
  return Array.from(set).slice(0, 20);
}
