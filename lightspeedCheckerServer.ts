import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import type { Express, Request, Response } from 'express';

export type LightspeedCategoryRisk =
  | 'blocked'
  | 'usually_blocked'
  | 'district_dependent'
  | 'usually_allowed'
  | 'uncategorized';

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

export interface LightspeedServerCheckResult {
  ok: boolean;
  input: string;
  normalizedUrl: string;
  hostname: string;
  dnsOk: boolean;
  dnsRecordCount: number;
  ipFamilies: string[];
  httpOk: boolean;
  statusCode: number | null;
  latencyMs: number;
  finalUrl: string;
  redirected: boolean;
  redirectCount: number;
  redirectChain: RedirectHop[];
  tlsValid: boolean;
  serverProvider: string;
  contentType: string;
  framePolicy: string;
  securityHeaders: SecurityHeadersSummary;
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
  suggestedAlternatives: AlternativeSuggestion[];
  cached: boolean;
  checkedAt: number;
  reasons: string[];
  error?: string;
}

interface CacheEntry {
  result: LightspeedServerCheckResult;
  expiresAt: number;
}

interface RateBucket {
  timestamps: number[];
}

const CACHE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 1000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 180;
const MAX_BATCH_URLS = 50;
const BATCH_CONCURRENCY = 8;
const MAX_REDIRECT_HOPS = 3;
const FETCH_TIMEOUT_MS = 5_000;
const DNS_TIMEOUT_MS = 3_000;
const MAX_BODY_BYTES = 32 * 1024;
const MAX_INPUT_LENGTH = 512;

const resultCache = new Map<string, CacheEntry>();
const inFlightChecks = new Map<string, Promise<LightspeedServerCheckResult>>();
const rateLimitMap = new Map<string, RateBucket>();

interface CategoryDefinition {
  category: string;
  risk: LightspeedCategoryRisk;
  policyNote: string;
}

const CATEGORY_CATALOG: Record<string, CategoryDefinition> = {
  proxy: {
    category: 'Proxy & Anonymizers',
    risk: 'blocked',
    policyNote:
      'Blocked by default in virtually all Lightspeed Filter K-12 policies to prevent filter bypass.',
  },
  games: {
    category: 'Games',
    risk: 'blocked',
    policyNote:
      'Blocked by default during school hours on most Lightspeed Filter district profiles.',
  },
  social: {
    category: 'Social Networking',
    risk: 'blocked',
    policyNote:
      'Blocked across most K-12 Lightspeed Filter policies for student accounts.',
  },
  chat: {
    category: 'Forums & Chat',
    risk: 'blocked',
    policyNote:
      'Typically blocked by Lightspeed Filter due to unmoderated messaging and CIPA rules.',
  },
  mature: {
    category: 'Mature / Restricted',
    risk: 'blocked',
    policyNote:
      'Strictly blocked under CIPA-compliant Lightspeed Filter rules.',
  },
  streaming: {
    category: 'Streaming & Entertainment',
    risk: 'usually_blocked',
    policyNote:
      'Usually blocked or bandwidth-restricted on school Lightspeed profiles.',
  },
  shopping: {
    category: 'Shopping',
    risk: 'usually_blocked',
    policyNote:
      'Often restricted on student Lightspeed policies, though allowed on some staff profiles.',
  },
  youtube: {
    category: 'Video & SmartPlay (YouTube)',
    risk: 'district_dependent',
    policyNote:
      'Managed by Lightspeed SmartPlay — districts often allow educational videos while blocking entertainment channels or comments.',
  },
  ai: {
    category: 'Generative AI',
    risk: 'district_dependent',
    policyNote:
      'District-dependent — many schools block student AI chatbots while others permit approved tools.',
  },
  dynamic_host: {
    category: 'Free & Dynamic Hosting',
    risk: 'district_dependent',
    policyNote:
      'Subdomains on free app hosts are frequently flagged or blocked by Lightspeed as Uncategorized or Proxy Risk.',
  },
  developer: {
    category: 'Developer & Code Hosting',
    risk: 'district_dependent',
    policyNote:
      'Often allowed for computer science classes, though some districts restrict user-hosted pages.',
  },
  district_dependent: {
    category: 'General / District Policy',
    risk: 'district_dependent',
    policyNote:
      'Access varies by school district — allowed in some Lightspeed profiles and restricted in others.',
  },
  news: {
    category: 'News & Media',
    risk: 'usually_allowed',
    policyNote:
      'Generally allowed by Lightspeed Filter for research and current events.',
  },
  productivity: {
    category: 'Productivity & Cloud',
    risk: 'usually_allowed',
    policyNote:
      'Core classroom and productivity services are normally allowed on Lightspeed Filter.',
  },
  education: {
    category: 'Education & Reference',
    risk: 'usually_allowed',
    policyNote:
      'Whitelisted or allowed by default in K-12 Lightspeed Filter policies.',
  },
  uncategorized: {
    category: 'Uncategorized / Newly Seen',
    risk: 'uncategorized',
    policyNote:
      'Not matched to a standard category. Many Lightspeed districts automatically block Uncategorized websites.',
  },
};

const EXACT_DOMAIN_CATEGORIES: Record<string, keyof typeof CATEGORY_CATALOG> = {
  // Proxies & Cloud Bypass
  'now.gg': 'proxy',
  'croxyproxy.com': 'proxy',
  'croxyproxy.rocks': 'proxy',
  'hide.me': 'proxy',
  'proxysite.com': 'proxy',
  'proxyium.com': 'proxy',
  'blockaway.net': 'proxy',
  'plainproxies.com': 'proxy',
  'rammerhead.org': 'proxy',
  'holyubofficial.net': 'proxy',
  'interstellar.network': 'proxy',
  'shuttleproxy.com': 'proxy',
  'titaniumnetwork.org': 'proxy',
  'kproxy.com': 'proxy',
  'whoer.net': 'proxy',
  'nordvpn.com': 'proxy',
  'expressvpn.com': 'proxy',
  'protonvpn.com': 'proxy',
  'surfshark.com': 'proxy',
  'windscribe.com': 'proxy',
  'tunnelbear.com': 'proxy',
  'torproject.org': 'proxy',
  '12ft.io': 'proxy',
  'archive.ph': 'proxy',
  'archive.today': 'proxy',

  // Games
  'poki.com': 'games',
  'poki.org': 'games',
  'crazygames.com': 'games',
  'coolmathgames.com': 'games',
  'roblox.com': 'games',
  'minecraft.net': 'games',
  'fortnite.com': 'games',
  'epicgames.com': 'games',
  'steampowered.com': 'games',
  'store.steampowered.com': 'games',
  'steamcommunity.com': 'games',
  'itch.io': 'games',
  'newgrounds.com': 'games',
  'armorgames.com': 'games',
  'kongregate.com': 'games',
  'miniclip.com': 'games',
  'y8.com': 'games',
  'friv.com': 'games',
  'slither.io': 'games',
  'agar.io': 'games',
  'krunker.io': 'games',
  'shellshock.io': 'games',
  '1v1.lol': 'games',
  'diep.io': 'games',
  'moomoo.io': 'games',
  'zombsroyale.io': 'games',
  'skribbl.io': 'games',
  'garticphone.com': 'games',
  'geoguessr.com': 'games',
  'hoodamath.com': 'games',
  'mathplayground.com': 'games',
  'playhop.com': 'games',
  'lagged.com': 'games',
  'silvergames.com': 'games',
  'kizi.com': 'games',
  'addictinggames.com': 'games',
  'snokido.com': 'games',
  'twoplayergames.org': 'games',
  'geometrydash.io': 'games',
  'subway-surfers.org': 'games',
  'retrobowl.me': 'games',
  'fnf.run3.io': 'games',
  'xbox.com': 'games',
  'playstation.com': 'games',
  'nintendo.com': 'games',
  'ea.com': 'games',
  'riotgames.com': 'games',
  'valorant.com': 'games',
  'blizzard.com': 'games',
  'geforcenow.com': 'games',
  'play.geforcenow.com': 'games',
  'boosteroid.com': 'games',
  'chess.com': 'district_dependent',
  'lichess.org': 'district_dependent',
  'scratch.mit.edu': 'education',

  // Social Networking
  'tiktok.com': 'social',
  'instagram.com': 'social',
  'snapchat.com': 'social',
  'facebook.com': 'social',
  'fb.com': 'social',
  'x.com': 'social',
  'twitter.com': 'social',
  'threads.net': 'social',
  'pinterest.com': 'social',
  'tumblr.com': 'social',
  'bsky.app': 'social',
  'bereal.com': 'social',
  'linkedin.com': 'district_dependent',

  // Forums & Chat
  'discord.com': 'chat',
  'discordapp.com': 'chat',
  'discord.gg': 'chat',
  'reddit.com': 'chat',
  'old.reddit.com': 'chat',
  'guilded.gg': 'chat',
  'telegram.org': 'chat',
  'web.telegram.org': 'chat',
  'whatsapp.com': 'chat',
  'web.whatsapp.com': 'chat',
  'messenger.com': 'chat',
  'character.ai': 'chat',
  'janitorai.com': 'chat',
  'ome.tv': 'chat',
  '4chan.org': 'chat',
  'quora.com': 'district_dependent',

  // Streaming & Video
  'youtube.com': 'youtube',
  'youtu.be': 'youtube',
  'm.youtube.com': 'youtube',
  'music.youtube.com': 'streaming',
  'twitch.tv': 'streaming',
  'kick.com': 'streaming',
  'netflix.com': 'streaming',
  'hulu.com': 'streaming',
  'disneyplus.com': 'streaming',
  'max.com': 'streaming',
  'primevideo.com': 'streaming',
  'peacocktv.com': 'streaming',
  'paramountplus.com': 'streaming',
  'crunchyroll.com': 'streaming',
  'spotify.com': 'streaming',
  'open.spotify.com': 'streaming',
  'soundcloud.com': 'streaming',
  'pandora.com': 'streaming',
  'vimeo.com': 'streaming',
  'dailymotion.com': 'streaming',
  'tubitv.com': 'streaming',
  'pluto.tv': 'streaming',
  'rumble.com': 'streaming',
  'hianime.to': 'streaming',
  'aniwatchtv.to': 'streaming',

  // Generative AI
  'chatgpt.com': 'ai',
  'chat.openai.com': 'ai',
  'openai.com': 'ai',
  'claude.ai': 'ai',
  'anthropic.com': 'ai',
  'gemini.google.com': 'ai',
  'perplexity.ai': 'ai',
  'poe.com': 'ai',
  'copilot.microsoft.com': 'ai',
  'deepseek.com': 'ai',
  'chat.deepseek.com': 'ai',
  'grok.com': 'ai',
  'midjourney.com': 'ai',
  'suno.com': 'ai',
  'udio.com': 'ai',
  'quillbot.com': 'ai',
  'gauthmath.com': 'ai',
  'photomath.com': 'ai',
  'brain.ly': 'ai',
  'brainly.com': 'district_dependent',
  'chegg.com': 'district_dependent',

  // Shopping
  'amazon.com': 'shopping',
  'ebay.com': 'shopping',
  'etsy.com': 'shopping',
  'temu.com': 'shopping',
  'shein.com': 'shopping',
  'stockx.com': 'shopping',
  'nike.com': 'shopping',
  'walmart.com': 'shopping',
  'target.com': 'shopping',
  'bestbuy.com': 'shopping',
  'aliexpress.com': 'shopping',

  // Education & Reference
  'khanacademy.org': 'education',
  'wikipedia.org': 'education',
  'en.wikipedia.org': 'education',
  'britannica.com': 'education',
  'desmos.com': 'education',
  'quizlet.com': 'education',
  'kahoot.it': 'education',
  'kahoot.com': 'education',
  'blooket.com': 'education',
  'gimkit.com': 'education',
  'quizizz.com': 'education',
  'clever.com': 'education',
  'classlink.com': 'education',
  'schoology.com': 'education',
  'instructure.com': 'education',
  'blackboard.com': 'education',
  'edgenuity.com': 'education',
  'ixl.com': 'education',
  'duolingo.com': 'education',
  'collegeboard.org': 'education',
  'apclassroom.collegeboard.org': 'education',
  'wolframalpha.com': 'education',
  'merriam-webster.com': 'education',
  'dictionary.com': 'education',
  'pbs.org': 'education',
  'pbskids.org': 'education',
  'nationalgeographic.com': 'education',
  'nasa.gov': 'education',
  'abcya.com': 'education',
  'prodigygame.com': 'education',
  'code.org': 'education',
  'w3schools.com': 'education',
  'developer.mozilla.org': 'education',
  'coursera.org': 'education',
  'edx.org': 'education',
  'ck12.org': 'education',
  'newsela.com': 'education',
  'commonlit.org': 'education',
  'noredink.com': 'education',
  'deltamath.com': 'education',
  'geogebra.org': 'education',
  'ptable.com': 'education',
  'pubchem.ncbi.nlm.nih.gov': 'education',
  'scholar.google.com': 'education',

  // Productivity & Cloud
  'google.com': 'productivity',
  'docs.google.com': 'productivity',
  'drive.google.com': 'productivity',
  'classroom.google.com': 'productivity',
  'slides.google.com': 'productivity',
  'sheets.google.com': 'productivity',
  'forms.google.com': 'productivity',
  'calendar.google.com': 'productivity',
  'mail.google.com': 'productivity',
  'meet.google.com': 'productivity',
  'office.com': 'productivity',
  'microsoft.com': 'productivity',
  'microsoft365.com': 'productivity',
  'teams.microsoft.com': 'productivity',
  'onedrive.live.com': 'productivity',
  'outlook.com': 'productivity',
  'canva.com': 'productivity',
  'notion.so': 'productivity',
  'figma.com': 'productivity',
  'grammarly.com': 'productivity',
  'zoom.us': 'productivity',
  'dropbox.com': 'productivity',
  'adobe.com': 'productivity',
  'apple.com': 'productivity',
  'icloud.com': 'productivity',
  'bing.com': 'productivity',
  'duckduckgo.com': 'productivity',

  // Developer & Code Hosting
  'github.com': 'developer',
  'gitlab.com': 'developer',
  'stackoverflow.com': 'developer',
  'codepen.io': 'developer',
  'codesandbox.io': 'developer',
  'jsfiddle.net': 'developer',
  'npmjs.com': 'developer',
  'pypi.org': 'developer',
  'cloudflare.com': 'developer',
  'replit.com': 'developer',
  'vercel.com': 'developer',
  'netlify.com': 'developer',

  // News & Media
  'nytimes.com': 'news',
  'bbc.com': 'news',
  'bbc.co.uk': 'news',
  'cnn.com': 'news',
  'reuters.com': 'news',
  'apnews.com': 'news',
  'npr.org': 'news',
  'theguardian.com': 'news',
  'washingtonpost.com': 'news',
  'usatoday.com': 'news',
  'espn.com': 'district_dependent',
};

const DYNAMIC_HOST_SUFFIXES = [
  '.vercel.app',
  '.netlify.app',
  '.pages.dev',
  '.github.io',
  '.gitlab.io',
  '.glitch.me',
  '.replit.dev',
  '.repl.co',
  '.ai.studio',
  '.run.app',
  '.workers.dev',
  '.web.app',
  '.firebaseapp.com',
  '.onrender.com',
  '.surge.sh',
  '.neocities.org',
  '.railway.app',
  '.fly.dev',
  '.herokuapp.com',
  '.ngrok-free.app',
  '.trycloudflare.com',
  '.sites.google.com',
];

const LIGHTSPEED_BLOCK_HOSTS = [
  'lightspeedsystems.com',
  'lsfilter.com',
  'lsaccess.me',
  'relay.school',
  'lightspeed.school',
];

const LIGHTSPEED_BLOCK_TEXT_PATTERNS = [
  /blocked by lightspeed/i,
  /lightspeed\s+(filter|systems|relay|rocket)/i,
  /this\s+(site|page|website)\s+(has been|is)\s+blocked/i,
  /access\s+denied\s*[-–—]\s*lightspeed/i,
  /web\s+filter\s+(violation|block)/i,
  /lsfilter\.com/i,
  /relay\.school/i,
];

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  let bucket = rateLimitMap.get(ip);
  if (!bucket) {
    bucket = { timestamps: [] };
    rateLimitMap.set(ip, bucket);
  }
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  bucket.timestamps.push(now);

  // Periodic cleanup if map grows large
  if (rateLimitMap.size > 1000) {
    for (const [key, entry] of rateLimitMap.entries()) {
      if (entry.timestamps.length === 0 || entry.timestamps[entry.timestamps.length - 1] <= cutoff) {
        rateLimitMap.delete(key);
      }
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim().toLowerCase();
  const ipVersion = net.isIP(trimmed);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(trimmed);
  }
  if (ipVersion === 6) {
    if (trimmed === '::' || trimmed === '::1') return true;
    // IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
    if (trimmed.startsWith('::ffff:')) {
      const mapped = trimmed.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIpv4(mapped);
      }
      // Hex IPv4 form like 7f00:1
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0], 16);
        const lo = Number.parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrReservedIpv4(ipv4);
        }
      }
      return true;
    }
    // Unique local fc00::/7 (fc.. or fd..)
    if (trimmed.startsWith('fc') || trimmed.startsWith('fd')) return true;
    // Link-local fe80::/10 (fe80..febf)
    if (/^fe[89ab]/i.test(trimmed)) return true;
    // Multicast ff00::/8
    if (trimmed.startsWith('ff')) return true;
    // Documentation 2001:db8::/32
    if (trimmed.startsWith('2001:db8:') || trimmed.startsWith('2001:0db8:')) return true;
    return false;
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253) return true;
  // Block raw IP addresses and numeric/octal/hex IPv4 encodings
  if (net.isIP(host) !== 0) return true;
  if (/^\d+$/.test(host)) return true;
  if (/^0x[0-9a-f]+$/i.test(host)) return true;
  if (/^[\d.]+$/.test(host)) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    !host.includes('.')
  ) {
    return true;
  }
  return false;
}

export function normalizeAndValidateTargetUrl(
  rawInput: string,
): { ok: true; url: URL; normalized: string } | { ok: false; error: string } {
  if (typeof rawInput !== 'string') {
    return { ok: false, error: 'Please enter a website URL or domain.' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please enter a website URL or domain.' };
  }
  if (trimmed.length > MAX_INPUT_LENGTH) {
    return { ok: false, error: 'URL is too long (maximum 512 characters).' };
  }
  if (/[\r\n\t\0]/.test(trimmed)) {
    return { ok: false, error: 'URL contains invalid control characters.' };
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'Enter a valid website address (for example: poki.com).' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// websites can be checked.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded login credentials are not allowed.' };
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return { ok: false, error: 'Only standard web ports (80 and 443) can be checked.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (isBlockedHostname(hostname)) {
    return {
      ok: false,
      error: 'Private, local, or IP-only addresses cannot be checked.',
    };
  }

  // Strip hash fragment and normalize
  parsed.hash = '';
  return { ok: true, url: parsed, normalized: parsed.toString() };
}

async function resolveAndVerifyPublicDns(
  hostname: string,
): Promise<{ ok: true; addresses: string[] } | { ok: false; privateBlocked: boolean; error: string }> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  try {
    const records = await Promise.race([
      dns.lookup(hostname, { all: true, verbatim: true }),
      new Promise<never>((_resolve, reject) => {
        timeoutId = setTimeout(() => reject(new Error('DNS_TIMEOUT')), DNS_TIMEOUT_MS);
      }),
    ]);

    if (!records || records.length === 0) {
      return { ok: false, privateBlocked: false, error: 'Domain did not resolve in DNS.' };
    }

    const addresses = records.map((r) => r.address);
    for (const addr of addresses) {
      if (isPrivateOrReservedIp(addr)) {
        return {
          ok: false,
          privateBlocked: true,
          error: 'Target resolved to a private or reserved network address.',
        };
      }
    }

    return { ok: true, addresses };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'DNS lookup failed';
    return {
      ok: false,
      privateBlocked: false,
      error: msg === 'DNS_TIMEOUT' ? 'DNS lookup timed out.' : 'Domain could not be resolved (NXDOMAIN or DNS error).',
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHtmlMetadata(html: string): { title: string; description: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).slice(0, 140) : '';

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i);
  const description = descMatch ? decodeHtmlEntities(descMatch[1]).slice(0, 220) : '';

  return { title, description };
}

async function readBoundedText(response: globalThis.Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } catch {
    // Ignore stream truncation errors
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks).toString('utf8');
}

function lookupDomainCategory(hostname: string): keyof typeof CATEGORY_CATALOG | null {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  if (EXACT_DOMAIN_CATEGORIES[clean]) {
    return EXACT_DOMAIN_CATEGORIES[clean];
  }

  // Check parent domain segments (e.g. sub.poki.com -> poki.com)
  const parts = clean.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const suffix = parts.slice(i).join('.');
    if (EXACT_DOMAIN_CATEGORIES[suffix]) {
      return EXACT_DOMAIN_CATEGORIES[suffix];
    }
  }

  // Official education & government TLDs
  if (
    clean.endsWith('.edu') ||
    clean.endsWith('.gov') ||
    /\.k12\.[a-z]{2}\.us$/.test(clean) ||
    clean.endsWith('.ac.uk') ||
    clean.endsWith('.edu.au')
  ) {
    return 'education';
  }

  return null;
}

function isDynamicHostingDomain(hostname: string): boolean {
  const clean = hostname.toLowerCase();
  return DYNAMIC_HOST_SUFFIXES.some((suffix) => clean.endsWith(suffix));
}

function classifyFromSignals(
  hostname: string,
  finalHostname: string,
  title: string,
  description: string,
): {
  categoryKey: keyof typeof CATEGORY_CATALOG;
  dynamicHostFlag: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  const dynamicHostFlag =
    isDynamicHostingDomain(hostname) || isDynamicHostingDomain(finalHostname);

  // 1. Direct curated Lightspeed category lookup (check both requested & final host)
  const directKey =
    lookupDomainCategory(hostname) || lookupDomainCategory(finalHostname);
  if (directKey) {
    const def = CATEGORY_CATALOG[directKey];
    reasons.push(`Matched Lightspeed category database: ${def.category}.`);
    if (dynamicHostFlag) {
      reasons.push('Hosted on a shared/dynamic web hosting platform.');
    }
    return { categoryKey: directKey, dynamicHostFlag, reasons };
  }

  // 2. Inspect hostname + live HTML title & description keywords
  const combinedText = `${hostname} ${finalHostname} ${title} ${description}`.toLowerCase();

  if (
    /\b(web\s*proxy|unblocker|ultraviolet|rammerhead|holy\s*unblocker|interstellar|bypass\s+filter|cloak\s+tab|free\s*vpn|anonymizer|croxyproxy|proxy\s+browser)\b/i.test(
      combinedText,
    ) ||
    /(unblock|proxy|uv-static|rammerhead|bypass)/i.test(hostname)
  ) {
    reasons.push('Domain or page metadata contains web proxy / filter-bypass indicators.');
    return { categoryKey: 'proxy', dynamicHostFlag, reasons };
  }

  if (
    /\b(unblocked\s*games?|free\s+online\s+games?|play\s+games?\s+online|browser\s+games?|arcade\s+games?|\.io\s+game|slope\s+game|retro\s+bowl|fnf|minecraft\s+classic|geometry\s+dash|play\s+now\s+free)\b/i.test(
      combinedText,
    ) ||
    /(unblocked|games?|arcade|playgame|gaming|roblox|minecraft|fortnite)/i.test(hostname)
  ) {
    reasons.push('Domain or live page content matches the Lightspeed Games category.');
    return { categoryKey: 'games', dynamicHostFlag, reasons };
  }

  if (
    /\b(casino|sportsbook|betting|poker\s+online|slot\s+machine|gambling|nsfw|xxx|adult\s+video)\b/i.test(
      combinedText,
    )
  ) {
    reasons.push('Detected restricted / mature keywords blocked under CIPA filter rules.');
    return { categoryKey: 'mature', dynamicHostFlag, reasons };
  }

  if (
    /\b(watch\s+movies?\s+free|free\s+anime|stream\s+movies?|watch\s+tv\s+online|live\s+stream|music\s+streaming)\b/i.test(
      combinedText,
    ) ||
    /(anime|movies?|stream|tvshows?|watchfree)/i.test(hostname)
  ) {
    reasons.push('Detected media streaming / entertainment signals.');
    return { categoryKey: 'streaming', dynamicHostFlag, reasons };
  }

  if (
    /\b(ai\s+chat|chatbot|generative\s+ai|ai\s+assistant|ai\s+homework|ai\s+image\s+generator|large\s+language\s+model)\b/i.test(
      combinedText,
    )
  ) {
    reasons.push('Detected generative AI tool signals (policy varies by school district).');
    return { categoryKey: 'ai', dynamicHostFlag, reasons };
  }

  if (
    /\b(chat\s*room|social\s+network|community\s+forum|live\s+chat\s+with\s+strangers)\b/i.test(
      combinedText,
    )
  ) {
    reasons.push('Detected public chat or forum signals.');
    return { categoryKey: 'chat', dynamicHostFlag, reasons };
  }

  if (
    /\b(math\s+practice|study\s+guide|flashcards|encyclopedia|school\s+district|classroom|homework\s+portal|learning\s+management|science\s+lab|periodic\s+table|dictionary|thesaurus)\b/i.test(
      combinedText,
    )
  ) {
    reasons.push('Page metadata strongly indicates educational or reference content.');
    return { categoryKey: 'education', dynamicHostFlag, reasons };
  }

  if (
    /\b(shop\s+online|add\s+to\s+cart|free\s+shipping|online\s+store|buy\s+now|checkout)\b/i.test(
      combinedText,
    )
  ) {
    reasons.push('Detected online shopping / storefront signals.');
    return { categoryKey: 'shopping', dynamicHostFlag, reasons };
  }

  if (dynamicHostFlag) {
    reasons.push(
      'Hosted on a free or dynamic app platform (.vercel.app, .github.io, .pages.dev, etc.) that Lightspeed often flags as uncategorized or custom-hosted.',
    );
    return { categoryKey: 'dynamic_host', dynamicHostFlag: true, reasons };
  }

  reasons.push('No standard educational or blocked category match found — treated as Uncategorized.');
  return { categoryKey: 'uncategorized', dynamicHostFlag: false, reasons };
}

function detectLightspeedBlockPage(
  finalHostname: string,
  title: string,
  bodyExcerpt: string,
): { detected: boolean; reason: string | null } {
  const lowerHost = finalHostname.toLowerCase();
  if (LIGHTSPEED_BLOCK_HOSTS.some((h) => lowerHost === h || lowerHost.endsWith(`.${h}`))) {
    return {
      detected: true,
      reason: `Redirected directly to Lightspeed block host (${finalHostname}).`,
    };
  }

  const probeText = `${title}\n${bodyExcerpt.slice(0, 6000)}`;
  for (const pattern of LIGHTSPEED_BLOCK_TEXT_PATTERNS) {
    if (pattern.test(probeText)) {
      return {
        detected: true,
        reason: 'Response HTML contained a Lightspeed Filter / web-filter block page signature.',
      };
    }
  }

  return { detected: false, reason: null };
}

function getCachedResult(cacheKey: string): LightspeedServerCheckResult | null {
  const entry = resultCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    resultCache.delete(cacheKey);
    return null;
  }
  // Refresh LRU recency
  resultCache.delete(cacheKey);
  resultCache.set(cacheKey, entry);
  return { ...entry.result, cached: true };
}

function setCachedResult(cacheKey: string, result: LightspeedServerCheckResult): void {
  if (resultCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = resultCache.keys().next().value;
    if (oldestKey) resultCache.delete(oldestKey);
  }
  resultCache.set(cacheKey, {
    result,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

const DOMAIN_ALTERNATIVES: Record<string, AlternativeSuggestion[]> = {
  'poki.com': [
    { domain: 'coolmathgames.com', label: 'Coolmath Games', note: 'Often allowed on school networks' },
    { domain: 'hoodamath.com', label: 'Hooda Math', note: 'Math-categorized web games' },
    { domain: 'scratch.mit.edu', label: 'Scratch MIT', note: 'Educational game projects' },
  ],
  'crazygames.com': [
    { domain: 'coolmathgames.com', label: 'Coolmath Games', note: 'Frequently whitelisted' },
    { domain: 'scratch.mit.edu', label: 'Scratch MIT', note: 'Browser-playable MIT games' },
    { domain: 'mathplayground.com', label: 'Math Playground', note: 'School-friendly arcade games' },
  ],
  'roblox.com': [
    { domain: 'scratch.mit.edu', label: 'Scratch MIT', note: 'Community-built browser games' },
    { domain: 'coolmathgames.com', label: 'Coolmath Games', note: 'Lightweight web games' },
    { domain: 'itch.io', label: 'itch.io', note: 'Indie web-playable titles' },
  ],
  'now.gg': [
    { domain: 'coolmathgames.com', label: 'Coolmath Games', note: 'No cloud-proxy flag' },
    { domain: 'scratch.mit.edu', label: 'Scratch MIT', note: 'Education category' },
    { domain: 'geforcenow.com', label: 'GeForce NOW', note: 'Official cloud gaming host' },
  ],
  'youtube.com': [
    { domain: 'khanacademy.org', label: 'Khan Academy', note: 'Educational video lessons' },
    { domain: 'vimeo.com', label: 'Vimeo', note: 'Alternative video platform' },
    { domain: 'pbs.org', label: 'PBS Video', note: 'Education-safe documentaries' },
  ],
  'discord.com': [
    { domain: 'guilded.gg', label: 'Guilded', note: 'Alternative server chat' },
    { domain: 'app.element.io', label: 'Element Web', note: 'Open Matrix messaging client' },
    { domain: 'teams.microsoft.com', label: 'Microsoft Teams', note: 'School-approved chat' },
  ],
  'chatgpt.com': [
    { domain: 'perplexity.ai', label: 'Perplexity', note: 'Citation-first AI search' },
    { domain: 'gemini.google.com', label: 'Google Gemini', note: 'Often enabled in Workspace' },
    { domain: 'wolframalpha.com', label: 'WolframAlpha', note: 'Education-whitelisted solver' },
  ],
  'tiktok.com': [
    { domain: 'youtube.com', label: 'YouTube', note: 'Often allowed via SmartPlay' },
    { domain: 'vimeo.com', label: 'Vimeo', note: 'Short films & creator videos' },
  ],
  'reddit.com': [
    { domain: 'stackoverflow.com', label: 'Stack Overflow', note: 'Q&A for tech & coding' },
    { domain: 'wikipedia.org', label: 'Wikipedia', note: 'Reference articles' },
    { domain: 'quora.com', label: 'Quora', note: 'General Q&A platform' },
  ],
};

const CATEGORY_ALTERNATIVES: Partial<Record<keyof typeof CATEGORY_CATALOG, AlternativeSuggestion[]>> = {
  games: [
    { domain: 'coolmathgames.com', label: 'Coolmath Games', note: 'Often whitelisted in schools' },
    { domain: 'hoodamath.com', label: 'Hooda Math', note: 'Education-tagged games' },
    { domain: 'scratch.mit.edu', label: 'Scratch MIT', note: 'MIT interactive games' },
  ],
  proxy: [
    { domain: 'wikipedia.org', label: 'Wikipedia', note: 'Open reference site' },
    { domain: 'duckduckgo.com', label: 'DuckDuckGo', note: 'Privacy search engine' },
  ],
  ai: [
    { domain: 'wolframalpha.com', label: 'WolframAlpha', note: 'Math & science engine' },
    { domain: 'khanacademy.org', label: 'Khan Academy', note: 'Guided study explanations' },
    { domain: 'gemini.google.com', label: 'Google Gemini', note: 'Workspace AI assistant' },
  ],
  streaming: [
    { domain: 'pbs.org', label: 'PBS', note: 'Education-safe video' },
    { domain: 'vimeo.com', label: 'Vimeo', note: 'Creator video hub' },
  ],
};

function getSuggestedAlternatives(
  hostname: string,
  categoryKey: keyof typeof CATEGORY_CATALOG,
): AlternativeSuggestion[] {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  const exact = DOMAIN_ALTERNATIVES[clean];
  if (exact) {
    return exact.filter((alt) => alt.domain !== clean);
  }
  const byCategory = CATEGORY_ALTERNATIVES[categoryKey] ?? [];
  return byCategory.filter((alt) => alt.domain !== clean);
}

function detectServerProvider(headers: Headers): string {
  const server = (headers.get('server') || '').toLowerCase();
  const via = (headers.get('via') || '').toLowerCase();
  if (headers.get('cf-ray') || server.includes('cloudflare')) return 'Cloudflare';
  if (headers.get('x-vercel-id') || server.includes('vercel')) return 'Vercel Edge';
  if (headers.get('x-nf-request-id') || server.includes('netlify')) return 'Netlify';
  if (headers.get('x-amz-cf-id') || via.includes('cloudfront')) return 'Amazon CloudFront';
  if (headers.get('x-served-by')?.includes('cache') || server.includes('fastly')) return 'Fastly CDN';
  if (server.includes('gws') || server.includes('gfe') || server.includes('esf') || server.includes('sffe')) {
    return 'Google Front End';
  }
  if (server.includes('akamai') || headers.get('x-akamai-transformed')) return 'Akamai';
  if (server.includes('github')) return 'GitHub Pages';
  if (server.includes('nginx')) return 'NGINX';
  if (server.includes('apache')) return 'Apache';
  if (server.trim()) return server.trim().slice(0, 32);
  return 'Standard Web Server';
}

function buildErrorServerResult(
  rawInput: string,
  normalizedUrl: string,
  hostname: string,
  startedAt: number,
  error: string,
): LightspeedServerCheckResult {
  return {
    ok: false,
    input: rawInput,
    normalizedUrl,
    hostname,
    dnsOk: false,
    dnsRecordCount: 0,
    ipFamilies: [],
    httpOk: false,
    statusCode: null,
    latencyMs: Date.now() - startedAt,
    finalUrl: normalizedUrl,
    redirected: false,
    redirectCount: 0,
    redirectChain: [],
    tlsValid: normalizedUrl.startsWith('https://'),
    serverProvider: '',
    contentType: '',
    framePolicy: 'Unknown',
    securityHeaders: {
      hsts: false,
      xContentTypeOptions: false,
      referrerPolicy: null,
      cspPresent: false,
    },
    pageTitle: '',
    pageDescription: '',
    lightspeedCategory: CATEGORY_CATALOG.uncategorized.category,
    categoryRisk: 'uncategorized',
    lightspeedPolicyNote: '',
    blockPageDetected: false,
    blockPageReason: null,
    iframeBlocked: false,
    dynamicHostFlag: false,
    proxyRecommended: false,
    suggestedAlternatives: [],
    cached: false,
    checkedAt: Date.now(),
    reasons: [error],
    error,
  };
}

async function executeFreshLightspeedCheck(
  rawInput: string,
  initialUrl: URL,
  normalized: string,
  cacheKey: string,
  startedAt: number,
): Promise<LightspeedServerCheckResult> {
  // Step 1: Resolve DNS and strictly verify all resolved IPs are public
  const dnsCheck = await resolveAndVerifyPublicDns(initialUrl.hostname);
  if (!dnsCheck.ok) {
    if (dnsCheck.privateBlocked) {
      return buildErrorServerResult(
        rawInput,
        normalized,
        initialUrl.hostname,
        startedAt,
        dnsCheck.error,
      );
    }

    // Domain genuinely failed public DNS (NXDOMAIN / offline)
    const fallbackClass = classifyFromSignals(initialUrl.hostname, initialUrl.hostname, '', '');
    const def = CATEGORY_CATALOG[fallbackClass.categoryKey];
    const offlineResult: LightspeedServerCheckResult = {
      ok: true,
      input: rawInput,
      normalizedUrl: normalized,
      hostname: initialUrl.hostname,
      dnsOk: false,
      dnsRecordCount: 0,
      ipFamilies: [],
      httpOk: false,
      statusCode: null,
      latencyMs: Date.now() - startedAt,
      finalUrl: normalized,
      redirected: false,
      redirectCount: 0,
      redirectChain: [],
      tlsValid: false,
      serverProvider: '',
      contentType: '',
      framePolicy: 'Unavailable',
      securityHeaders: {
        hsts: false,
        xContentTypeOptions: false,
        referrerPolicy: null,
        cspPresent: false,
      },
      pageTitle: '',
      pageDescription: '',
      lightspeedCategory: def.category,
      categoryRisk: def.risk,
      lightspeedPolicyNote: def.policyNote,
      blockPageDetected: false,
      blockPageReason: null,
      iframeBlocked: false,
      dynamicHostFlag: fallbackClass.dynamicHostFlag,
      proxyRecommended: false,
      suggestedAlternatives: getSuggestedAlternatives(
        initialUrl.hostname,
        fallbackClass.categoryKey,
      ),
      cached: false,
      checkedAt: Date.now(),
      reasons: [dnsCheck.error, ...fallbackClass.reasons],
    };
    setCachedResult(cacheKey, offlineResult);
    return offlineResult;
  }

  const ipFamilies = Array.from(
    new Set(dnsCheck.addresses.map((addr) => (net.isIP(addr) === 6 ? 'IPv6' : 'IPv4'))),
  );

  // Step 2: Safe manual-redirect HTTP probe with strict re-validation on every hop
  let currentUrl = initialUrl;
  let redirectCount = 0;
  const redirectChain: RedirectHop[] = [];
  let statusCode: number | null = null;
  let httpOk = false;
  let tlsValid = currentUrl.protocol === 'https:';
  let serverProvider = 'Standard Web Server';
  let contentTypeShort = '';
  let framePolicy = 'Embeddable (No restrictions)';
  let securityHeaders: SecurityHeadersSummary = {
    hsts: false,
    xContentTypeOptions: false,
    referrerPolicy: null,
    cspPresent: false,
  };
  let pageTitle = '';
  let pageDescription = '';
  let bodyExcerpt = '';
  let iframeBlocked = false;
  let fetchErrorReason: string | null = null;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      statusCode = response.status;
      tlsValid = currentUrl.protocol === 'https:';
      serverProvider = detectServerProvider(response.headers);

      const location = response.headers.get('location');
      const isRedirectStatus = statusCode >= 300 && statusCode < 400 && Boolean(location);

      if (isRedirectStatus && location && hop < MAX_REDIRECT_HOPS) {
        redirectChain.push({ url: currentUrl.toString(), status: statusCode });
        await response.body?.cancel().catch(() => {});

        let nextParsed: URL;
        try {
          nextParsed = new URL(location, currentUrl);
        } catch {
          break;
        }

        const nextValidated = normalizeAndValidateTargetUrl(nextParsed.toString());
        if (!nextValidated.ok) {
          fetchErrorReason = 'Redirect pointed to an unsupported or private address.';
          break;
        }

        const nextDns = await resolveAndVerifyPublicDns(nextValidated.url.hostname);
        if (!nextDns.ok) {
          fetchErrorReason = nextDns.privateBlocked
            ? 'Redirect resolved to a private network address and was stopped.'
            : 'Redirect target failed DNS resolution.';
          break;
        }

        currentUrl = nextValidated.url;
        redirectCount += 1;
        continue;
      }

      redirectChain.push({ url: currentUrl.toString(), status: statusCode });

      // Inspect framing & security headers
      const xfoRaw = response.headers.get('x-frame-options') || '';
      const xfo = xfoRaw.toLowerCase();
      const csp = (response.headers.get('content-security-policy') || '').toLowerCase();
      const hasCspFrameBlock = /frame-ancestors\s+[^;]*(?:'none'|'self')/.test(csp);
      if (xfo.includes('deny')) {
        iframeBlocked = true;
        framePolicy = 'Blocked (X-Frame-Options: DENY)';
      } else if (xfo.includes('sameorigin')) {
        iframeBlocked = true;
        framePolicy = 'Restricted (X-Frame-Options: SAMEORIGIN)';
      } else if (hasCspFrameBlock) {
        iframeBlocked = true;
        framePolicy = 'Restricted (CSP frame-ancestors)';
      } else {
        iframeBlocked = false;
        framePolicy = 'Allowed (No frame block header)';
      }

      const referrerRaw = response.headers.get('referrer-policy');
      securityHeaders = {
        hsts: Boolean(response.headers.get('strict-transport-security')),
        xContentTypeOptions:
          (response.headers.get('x-content-type-options') || '').toLowerCase().includes('nosniff'),
        referrerPolicy: referrerRaw ? referrerRaw.trim().slice(0, 48) : null,
        cspPresent: csp.length > 0,
      };

      // 2xx, 3xx, 401/403 (bot-protected sites like Cloudflare still prove site is online)
      httpOk = statusCode >= 200 && statusCode < 405;

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      contentTypeShort = contentType.split(';')[0]?.trim() || '';
      if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
        bodyExcerpt = await readBoundedText(response, MAX_BODY_BYTES);
        const meta = extractHtmlMetadata(bodyExcerpt);
        pageTitle = meta.title;
        pageDescription = meta.description;
      } else {
        await response.body?.cancel().catch(() => {});
      }

      break;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        fetchErrorReason = 'Website took longer than 5 seconds to respond.';
      } else {
        // Retry once over HTTP if HTTPS failed due to TLS/cert mismatch
        if (currentUrl.protocol === 'https:' && hop === 0 && redirectCount === 0) {
          const httpFallback = new URL(currentUrl.toString());
          httpFallback.protocol = 'http:';
          currentUrl = httpFallback;
          tlsValid = false;
          continue;
        }
        fetchErrorReason = 'Could not complete HTTP connection to the website server.';
      }
      break;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  const blockCheck = detectLightspeedBlockPage(currentUrl.hostname, pageTitle, bodyExcerpt);
  const classified = classifyFromSignals(
    initialUrl.hostname,
    currentUrl.hostname,
    pageTitle,
    pageDescription,
  );
  const categoryDef = CATEGORY_CATALOG[classified.categoryKey];

  const reasons: string[] = [];
  if (httpOk) {
    reasons.push(
      `Public server responded with HTTP ${statusCode} via ${serverProvider}${redirectCount > 0 ? ` after ${redirectCount} redirect${redirectCount > 1 ? 's' : ''}` : ''}.`,
    );
  } else if (statusCode !== null) {
    reasons.push(`Public server returned HTTP ${statusCode}.`);
  } else if (fetchErrorReason) {
    reasons.push(fetchErrorReason);
  }

  if (blockCheck.detected && blockCheck.reason) {
    reasons.unshift(blockCheck.reason);
  }
  reasons.push(...classified.reasons);

  const proxyRecommended =
    blockCheck.detected ||
    categoryDef.risk === 'blocked' ||
    categoryDef.risk === 'usually_blocked' ||
    categoryDef.risk === 'uncategorized';

  const result: LightspeedServerCheckResult = {
    ok: true,
    input: rawInput,
    normalizedUrl: normalized,
    hostname: initialUrl.hostname,
    dnsOk: true,
    dnsRecordCount: dnsCheck.addresses.length,
    ipFamilies,
    httpOk,
    statusCode,
    latencyMs: Date.now() - startedAt,
    finalUrl: currentUrl.toString(),
    redirected: redirectCount > 0,
    redirectCount,
    redirectChain,
    tlsValid,
    serverProvider,
    contentType: contentTypeShort,
    framePolicy,
    securityHeaders,
    pageTitle,
    pageDescription,
    lightspeedCategory: categoryDef.category,
    categoryRisk: blockCheck.detected ? 'blocked' : categoryDef.risk,
    lightspeedPolicyNote: categoryDef.policyNote,
    blockPageDetected: blockCheck.detected,
    blockPageReason: blockCheck.reason,
    iframeBlocked,
    dynamicHostFlag: classified.dynamicHostFlag,
    proxyRecommended,
    suggestedAlternatives: getSuggestedAlternatives(
      initialUrl.hostname,
      classified.categoryKey,
    ),
    cached: false,
    checkedAt: Date.now(),
    reasons,
  };

  setCachedResult(cacheKey, result);
  return result;
}

async function performSingleLightspeedCheck(
  rawInput: string,
  bypassCache = false,
): Promise<LightspeedServerCheckResult> {
  const startedAt = Date.now();
  const validated = normalizeAndValidateTargetUrl(rawInput);

  if (!validated.ok) {
    return buildErrorServerResult(rawInput, '', '', startedAt, validated.error);
  }

  const { url: initialUrl, normalized } = validated;
  const cacheKey = `${initialUrl.origin}${initialUrl.pathname}`.toLowerCase();

  if (!bypassCache) {
    const cached = getCachedResult(cacheKey);
    if (cached) {
      return { ...cached, input: rawInput };
    }
    const existingFlight = inFlightChecks.get(cacheKey);
    if (existingFlight) {
      const shared = await existingFlight;
      return { ...shared, input: rawInput };
    }
  }

  const promise = executeFreshLightspeedCheck(
    rawInput,
    initialUrl,
    normalized,
    cacheKey,
    startedAt,
  );
  inFlightChecks.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    if (inFlightChecks.get(cacheKey) === promise) {
      inFlightChecks.delete(cacheKey);
    }
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runner(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
}

const MAX_REQUEST_BODY_BYTES = 32 * 1024;

function parseJsonRequestBody(
  req: Request,
): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  const raw = req.body;
  if (Buffer.isBuffer(raw)) {
    if (raw.byteLength === 0) return { ok: true, data: {} };
    if (raw.byteLength > MAX_REQUEST_BODY_BYTES) {
      return { ok: false, error: 'Request payload is too large.' };
    }
    try {
      const parsed = JSON.parse(raw.toString('utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ok: true, data: parsed as Record<string, unknown> };
      }
      return { ok: false, error: 'Invalid JSON request body.' };
    } catch {
      return { ok: false, error: 'Invalid JSON request body.' };
    }
  }
  if (typeof raw === 'string') {
    if (raw.length > MAX_REQUEST_BODY_BYTES) {
      return { ok: false, error: 'Request payload is too large.' };
    }
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ok: true, data: parsed as Record<string, unknown> };
      }
      return { ok: false, error: 'Invalid JSON request body.' };
    } catch {
      return { ok: false, error: 'Invalid JSON request body.' };
    }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ok: true, data: raw as Record<string, unknown> };
  }
  return { ok: true, data: {} };
}

export function registerLightspeedCheckerRoutes(app: Express): void {
  app.post('/api/lightspeed-check', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const ip = getClientIp(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many checks. Please wait ${rate.retryAfterSec}s and try again.`,
      });
      return;
    }

    const parsedBody = parseJsonRequestBody(req);
    if (!parsedBody.ok) {
      res.status(400).json({ ok: false, error: parsedBody.error });
      return;
    }

    const body = parsedBody.data as {
      url?: unknown;
      urls?: unknown;
      bypassCache?: unknown;
    };
    const bypassCache = body.bypassCache === true;

    // Batch mode: { urls: string[] }
    if (Array.isArray(body.urls)) {
      const cleaned = body.urls
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        .map((u) => u.trim());

      if (cleaned.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Provide at least one website URL to check.',
        });
        return;
      }

      if (cleaned.length > MAX_BATCH_URLS) {
        res.status(400).json({
          ok: false,
          error: `Batch check supports up to ${MAX_BATCH_URLS} websites at once.`,
        });
        return;
      }

      const results = await runWithConcurrency(cleaned, BATCH_CONCURRENCY, (item) =>
        performSingleLightspeedCheck(item, bypassCache),
      );

      res.json({
        ok: true,
        mode: 'batch',
        count: results.length,
        results,
      });
      return;
    }

    // Single URL mode: { url: string }
    if (typeof body.url !== 'string' || !body.url.trim()) {
      res.status(400).json({
        ok: false,
        error: 'Provide a website URL or domain to check.',
      });
      return;
    }

    const single = await performSingleLightspeedCheck(body.url.trim(), bypassCache);
    if (!single.ok) {
      res.status(400).json({
        ok: false,
        error: single.error || 'Could not validate that website address.',
        result: single,
      });
      return;
    }

    res.json({
      ok: true,
      mode: 'single',
      result: single,
    });
  });

  // Subdomain scanner: safely checks common or extended subdomains of a validated public domain
  const STANDARD_SUBDOMAINS = ['www', 'm', 'app', 'play', 'docs', 'beta'];
  const EXTENDED_SUBDOMAINS = [
    'www',
    'm',
    'app',
    'play',
    'docs',
    'beta',
    'api',
    'cdn',
    'blog',
    'help',
    'support',
    'portal',
    'login',
    'student',
    'classroom',
    'mail',
  ];

  function extractBaseDomain(hostname: string): string {
    const clean = hostname.toLowerCase().replace(/^www\./, '');
    const parts = clean.split('.');
    if (parts.length >= 3 && parts[parts.length - 1].length > 2) {
      return parts.slice(-2).join('.');
    }
    return clean;
  }

  async function inspectTlsCertificate(
    publicIp: string,
    servername: string,
  ): Promise<{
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
  }> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (payload: {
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
      }) => {
        if (settled) return;
        settled = true;
        resolve(payload);
      };

      const socket = tls.connect(
        {
          host: publicIp,
          port: 443,
          servername,
          rejectUnauthorized: false,
          timeout: 3500,
        },
        () => {
          try {
            const cert = socket.getPeerCertificate(false);
            const cipherInfo = socket.getCipher();
            const protocol = socket.getProtocol();
            const authorized = socket.authorized;
            socket.end();

            if (!cert || Object.keys(cert).length === 0) {
              done({
                available: false,
                authorized: false,
                protocol: protocol || null,
                cipher: cipherInfo?.name || null,
                subjectCn: null,
                issuerOrg: null,
                issuerCn: null,
                validFrom: null,
                validTo: null,
                daysRemaining: null,
                expired: false,
                expiringSoon: false,
                selfSigned: false,
                sanCount: 0,
                keyBits: null,
                fingerprint256: null,
                error: 'No TLS certificate presented.',
              });
              return;
            }

            const validToMs = cert.valid_to ? Date.parse(cert.valid_to) : NaN;
            const daysRemaining = Number.isFinite(validToMs)
              ? Math.floor((validToMs - Date.now()) / (24 * 60 * 60 * 1000))
              : null;
            const subjectCn =
              typeof cert.subject?.CN === 'string' ? cert.subject.CN : null;
            const issuerCn =
              typeof cert.issuer?.CN === 'string' ? cert.issuer.CN : null;
            const issuerOrg =
              typeof cert.issuer?.O === 'string' ? cert.issuer.O : null;
            const sanList =
              typeof cert.subjectaltname === 'string'
                ? cert.subjectaltname.split(',').filter(Boolean)
                : [];
            const selfSigned =
              Boolean(subjectCn && issuerCn && subjectCn === issuerCn && !authorized);

            done({
              available: true,
              authorized,
              protocol: protocol || null,
              cipher: cipherInfo?.name || null,
              subjectCn,
              issuerOrg,
              issuerCn,
              validFrom: cert.valid_from || null,
              validTo: cert.valid_to || null,
              daysRemaining,
              expired: daysRemaining !== null && daysRemaining < 0,
              expiringSoon:
                daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 30,
              selfSigned,
              sanCount: sanList.length,
              keyBits: typeof cert.bits === 'number' ? cert.bits : null,
              fingerprint256:
                typeof cert.fingerprint256 === 'string'
                  ? cert.fingerprint256.slice(0, 47)
                  : null,
            });
          } catch {
            socket.destroy();
            done({
              available: false,
              authorized: false,
              protocol: null,
              cipher: null,
              subjectCn: null,
              issuerOrg: null,
              issuerCn: null,
              validFrom: null,
              validTo: null,
              daysRemaining: null,
              expired: false,
              expiringSoon: false,
              selfSigned: false,
              sanCount: 0,
              keyBits: null,
              fingerprint256: null,
              error: 'TLS handshake inspection failed.',
            });
          }
        },
      );

      socket.on('timeout', () => {
        socket.destroy();
        done({
          available: false,
          authorized: false,
          protocol: null,
          cipher: null,
          subjectCn: null,
          issuerOrg: null,
          issuerCn: null,
          validFrom: null,
          validTo: null,
          daysRemaining: null,
          expired: false,
          expiringSoon: false,
          selfSigned: false,
          sanCount: 0,
          keyBits: null,
          fingerprint256: null,
          error: 'TLS connection timed out.',
        });
      });

      socket.on('error', () => {
        socket.destroy();
        done({
          available: false,
          authorized: false,
          protocol: null,
          cipher: null,
          subjectCn: null,
          issuerOrg: null,
          issuerCn: null,
          validFrom: null,
          validTo: null,
          daysRemaining: null,
          expired: false,
          expiringSoon: false,
          selfSigned: false,
          sanCount: 0,
          keyBits: null,
          fingerprint256: null,
          error: 'Could not open HTTPS port 443.',
        });
      });
    });
  }

  async function safeBoundedPublicFetch(
    targetUrl: URL,
    method: 'GET' | 'HEAD' = 'GET',
    maxBytes = 16 * 1024,
  ): Promise<{
    ok: boolean;
    status: number | null;
    headers: Headers | null;
    bodyText: string;
    finalUrl: string;
    latencyMs: number;
  }> {
    const started = Date.now();
    let current = targetUrl;
    for (let hop = 0; hop <= 2; hop += 1) {
      const dnsOk = await resolveAndVerifyPublicDns(current.hostname);
      if (!dnsOk.ok) {
        return {
          ok: false,
          status: null,
          headers: null,
          bodyText: '',
          finalUrl: current.toString(),
          latencyMs: Date.now() - started,
        };
      }
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 3500);
      try {
        const resp = await fetch(current.toString(), {
          method,
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Accept: 'text/html,application/json,text/plain,*/*;q=0.8',
          },
        });
        const loc = resp.headers.get('location');
        if (resp.status >= 300 && resp.status < 400 && loc && hop < 2) {
          let nextUrl: URL;
          try {
            nextUrl = new URL(loc, current);
          } catch {
            return {
              ok: true,
              status: resp.status,
              headers: resp.headers,
              bodyText: '',
              finalUrl: current.toString(),
              latencyMs: Date.now() - started,
            };
          }
          const validNext = normalizeAndValidateTargetUrl(nextUrl.toString());
          if (!validNext.ok) {
            return {
              ok: false,
              status: resp.status,
              headers: resp.headers,
              bodyText: '',
              finalUrl: current.toString(),
              latencyMs: Date.now() - started,
            };
          }
          current = validNext.url;
          continue;
        }

        let bodyText = '';
        if (method === 'GET' && resp.body) {
          const reader = resp.body.getReader();
          const chunks: Uint8Array[] = [];
          let total = 0;
          try {
            while (total < maxBytes) {
              const { done, value } = await reader.read();
              if (done || !value) break;
              const remaining = maxBytes - total;
              chunks.push(value.byteLength > remaining ? value.subarray(0, remaining) : value);
              total += Math.min(value.byteLength, remaining);
            }
          } finally {
            reader.cancel().catch(() => {});
          }
          bodyText = Buffer.concat(chunks).toString('utf8');
        }

        return {
          ok: true,
          status: resp.status,
          headers: resp.headers,
          bodyText,
          finalUrl: current.toString(),
          latencyMs: Date.now() - started,
        };
      } catch {
        return {
          ok: false,
          status: null,
          headers: null,
          bodyText: '',
          finalUrl: current.toString(),
          latencyMs: Date.now() - started,
        };
      } finally {
        clearTimeout(tid);
      }
    }
    return {
      ok: false,
      status: null,
      headers: null,
      bodyText: '',
      finalUrl: current.toString(),
      latencyMs: Date.now() - started,
    };
  }

  app.post('/api/lightspeed-subdomains', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const ip = getClientIp(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many checks. Please wait ${rate.retryAfterSec}s and try again.`,
      });
      return;
    }

    const parsedBody = parseJsonRequestBody(req);
    if (!parsedBody.ok) {
      res.status(400).json({ ok: false, error: parsedBody.error });
      return;
    }

    const rawDomain = parsedBody.data.domain;
    const mode = parsedBody.data.mode === 'extended' ? 'extended' : 'standard';
    if (typeof rawDomain !== 'string' || !rawDomain.trim()) {
      res.status(400).json({ ok: false, error: 'Provide a website domain to scan.' });
      return;
    }

    const validated = normalizeAndValidateTargetUrl(rawDomain.trim());
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const baseDomain = extractBaseDomain(validated.url.hostname);
    const list = mode === 'extended' ? EXTENDED_SUBDOMAINS : STANDARD_SUBDOMAINS;
    const candidates = list.map((prefix) => `${prefix}.${baseDomain}`);
    const results = await runWithConcurrency(candidates, BATCH_CONCURRENCY, (host) =>
      performSingleLightspeedCheck(host, false),
    );

    const activeSubdomains = results.filter((r) => r.ok && r.dnsOk);

    res.json({
      ok: true,
      baseDomain,
      mode,
      scannedCount: candidates.length,
      foundCount: activeSubdomains.length,
      results: activeSubdomains,
    });
  });

  // Deep Domain Audit: Full DNS Suite, Live TLS Cert, Full Security Headers Matrix & Grade, Tech Stack, Well-Known Probes
  app.post('/api/lightspeed-deep-audit', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const ip = getClientIp(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many checks. Please wait ${rate.retryAfterSec}s and try again.`,
      });
      return;
    }

    const parsedBody = parseJsonRequestBody(req);
    if (!parsedBody.ok) {
      res.status(400).json({ ok: false, error: parsedBody.error });
      return;
    }

    const rawUrl = parsedBody.data.url;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      res.status(400).json({ ok: false, error: 'Provide a website URL or domain to audit.' });
      return;
    }

    const validated = normalizeAndValidateTargetUrl(rawUrl.trim());
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const startedAt = Date.now();
    const hostname = validated.url.hostname.toLowerCase();
    const baseDomain = extractBaseDomain(hostname);

    const publicDns = await resolveAndVerifyPublicDns(hostname);
    if (!publicDns.ok) {
      res.status(publicDns.privateBlocked ? 400 : 200).json({
        ok: false,
        error: publicDns.error,
      });
      return;
    }

    const primaryIp = publicDns.addresses[0];
    const dnsStarted = Date.now();

    const safeDns = async <T,>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await Promise.race([
          fn(),
          new Promise<T>((resolve) => setTimeout(() => resolve(fallback), 2500)),
        ]);
      } catch {
        return fallback;
      }
    };

    const [
      aRecords,
      aaaaRecords,
      mxRecords,
      txtRecords,
      nsRecords,
      cnameRecords,
      caaRecords,
      dmarcTxt,
      tlsInfo,
      mainFetch,
      httpUpgradeFetch,
      robotsFetch,
      sitemapFetch,
      securityTxtFetch,
      adsTxtFetch,
      manifestFetch,
    ] = await Promise.all([
      safeDns(() => dns.resolve4(hostname), [] as string[]),
      safeDns(() => dns.resolve6(hostname), [] as string[]),
      safeDns(
        () =>
          dns
            .resolveMx(baseDomain)
            .then((arr) =>
              arr
                .sort((a, b) => a.priority - b.priority)
                .slice(0, 6)
                .map((m) => `${m.priority} ${m.exchange}`),
            ),
        [] as string[],
      ),
      safeDns(
        () =>
          dns
            .resolveTxt(baseDomain)
            .then((arr) => arr.map((parts) => parts.join('')).slice(0, 12)),
        [] as string[],
      ),
      safeDns(() => dns.resolveNs(baseDomain).then((arr) => arr.slice(0, 6)), [] as string[]),
      safeDns(() => dns.resolveCname(hostname).then((arr) => arr.slice(0, 4)), [] as string[]),
      safeDns(
        () =>
          dns
            .resolveCaa(baseDomain)
            .then((arr) =>
              arr
                .slice(0, 6)
                .map((r) => `${r.issue || r.issuewild || r.iodef || 'policy'}`),
            ),
        [] as string[],
      ),
      safeDns(
        () =>
          dns
            .resolveTxt(`_dmarc.${baseDomain}`)
            .then((arr) => arr.map((p) => p.join(''))),
        [] as string[],
      ),
      inspectTlsCertificate(primaryIp, hostname),
      safeBoundedPublicFetch(validated.url, 'GET', 48 * 1024),
      safeBoundedPublicFetch(new URL(`http://${hostname}/`), 'HEAD', 0),
      safeBoundedPublicFetch(new URL(`https://${hostname}/robots.txt`), 'GET', 8 * 1024),
      safeBoundedPublicFetch(new URL(`https://${hostname}/sitemap.xml`), 'HEAD', 0),
      safeBoundedPublicFetch(
        new URL(`https://${hostname}/.well-known/security.txt`),
        'HEAD',
        0,
      ),
      safeBoundedPublicFetch(new URL(`https://${hostname}/ads.txt`), 'HEAD', 0),
      safeBoundedPublicFetch(new URL(`https://${hostname}/manifest.json`), 'HEAD', 0),
    ]);

    const dnsLatencyMs = Date.now() - dnsStarted;
    const spfRecord = txtRecords.find((t) => /^v=spf1\b/i.test(t)) || null;
    const dmarcRecord = dmarcTxt.find((t) => /^v=dmarc1\b/i.test(t)) || null;

    // Security header audit & A+ to F scoring
    const hdr = mainFetch.headers;
    const hstsHeader = hdr?.get('strict-transport-security') || null;
    const cspHeader = hdr?.get('content-security-policy') || null;
    const xfoHeader = hdr?.get('x-frame-options') || null;
    const xctoHeader = hdr?.get('x-content-type-options') || null;
    const referrerHeader = hdr?.get('referrer-policy') || null;
    const permissionsHeader = hdr?.get('permissions-policy') || null;
    const coopHeader = hdr?.get('cross-origin-opener-policy') || null;
    const coepHeader = hdr?.get('cross-origin-embedder-policy') || null;
    const corpHeader = hdr?.get('cross-origin-resource-policy') || null;
    const corsHeader = hdr?.get('access-control-allow-origin') || null;
    const altSvcHeader = hdr?.get('alt-svc') || null;
    const cacheControl = hdr?.get('cache-control') || null;
    const contentEncoding = hdr?.get('content-encoding') || null;
    const serverHeader = hdr?.get('server') || null;
    const poweredBy = hdr?.get('x-powered-by') || null;
    const etag = hdr?.get('etag') || null;
    const rawSetCookie = hdr?.get('set-cookie') || '';

    const cookieNamesCount = rawSetCookie
      ? rawSetCookie.split(/,(?=[^;,=\s]+=)/).length
      : 0;
    const cookiesSecure = !rawSetCookie || /\bsecure\b/i.test(rawSetCookie);
    const cookiesHttpOnly = !rawSetCookie || /\bhttponly\b/i.test(rawSetCookie);
    const cookiesSameSite = !rawSetCookie || /\bsamesite=/i.test(rawSetCookie);

    let securityScore = 0;
    if (tlsInfo.available && tlsInfo.authorized && !tlsInfo.expired) securityScore += 25;
    else if (tlsInfo.available) securityScore += 12;
    if (hstsHeader) securityScore += 18;
    if (cspHeader) securityScore += 18;
    if (xfoHeader || (cspHeader && /frame-ancestors/i.test(cspHeader))) securityScore += 10;
    if (xctoHeader && xctoHeader.toLowerCase().includes('nosniff')) securityScore += 9;
    if (referrerHeader) securityScore += 8;
    if (permissionsHeader) securityScore += 6;
    if (coopHeader || corpHeader) securityScore += 6;
    securityScore = Math.min(100, securityScore);

    const securityGrade =
      securityScore >= 95
        ? 'A+'
        : securityScore >= 85
          ? 'A'
          : securityScore >= 72
            ? 'B'
            : securityScore >= 55
              ? 'C'
              : securityScore >= 40
                ? 'D'
                : 'F';

    // Tech stack & page structure profiler
    const html = mainFetch.bodyText || '';
    const htmlLower = html.toLowerCase();
    const frameworks: string[] = [];
    const trackers: string[] = [];

    if (html.includes('__NEXT_DATA__') || html.includes('/_next/')) frameworks.push('Next.js');
    if (html.includes('__NUXT__') || html.includes('/_nuxt/')) frameworks.push('Nuxt');
    if (html.includes('wp-content') || html.includes('wp-includes')) frameworks.push('WordPress');
    if (html.includes('cdn.shopify.com')) frameworks.push('Shopify');
    if (html.includes('data-reactroot') || html.includes('react-dom')) frameworks.push('React');
    if (html.includes('ng-version') || html.includes('ng-app')) frameworks.push('Angular');
    if (html.includes('__svelte') || html.includes('svelte-')) frameworks.push('Svelte');
    if (html.includes('astro-island')) frameworks.push('Astro');
    if (html.includes('squarespace.com')) frameworks.push('Squarespace');
    if (html.includes('wixstatic.com')) frameworks.push('Wix');
    if (html.includes('webflow.com')) frameworks.push('Webflow');
    if (poweredBy && !frameworks.includes(poweredBy)) frameworks.push(poweredBy);

    if (htmlLower.includes('googletagmanager.com') || htmlLower.includes('gtag(')) {
      trackers.push('Google Analytics / GTM');
    }
    if (htmlLower.includes('connect.facebook.net') || htmlLower.includes('fbq(')) {
      trackers.push('Meta Pixel');
    }
    if (htmlLower.includes('hotjar.com')) trackers.push('Hotjar');
    if (htmlLower.includes('plausible.io')) trackers.push('Plausible');
    if (htmlLower.includes('posthog')) trackers.push('PostHog');
    if (htmlLower.includes('clarity.ms')) trackers.push('Microsoft Clarity');
    if (htmlLower.includes('googlesyndication.com') || htmlLower.includes('doubleclick.net')) {
      trackers.push('Google Ads / DoubleClick');
    }

    const scriptCount = (html.match(/<script\b/gi) || []).length;
    const iframeCount = (html.match(/<iframe\b/gi) || []).length;
    const stylesheetCount = (html.match(/rel=["']stylesheet["']/gi) || []).length;
    const hasOpenGraph = /property=["']og:/i.test(html);
    const hasTwitterCard = /name=["']twitter:/i.test(html);
    const hasViewportMeta = /name=["']viewport["']/i.test(html);
    const hasCanonical = /rel=["']canonical["']/i.test(html);
    const hasServiceWorker = /serviceWorker\.register/i.test(html);
    const hasWebSocketHint = /\bnew\s+WebSocket\b|wss:\/\//i.test(html);
    const hasWebRtcHint = /\bRTCPeerConnection\b/i.test(html);
    const langMatch = html.match(/<html[^>]+lang=["']([^"']{2,15})["']/i);
    const htmlLang = langMatch ? langMatch[1] : null;

    // Robots.txt parser
    const robotsOk = robotsFetch.ok && robotsFetch.status === 200;
    const robotsDisallowCount = robotsOk
      ? (robotsFetch.bodyText.match(/^disallow:/gim) || []).length
      : 0;
    const robotsSitemapCount = robotsOk
      ? (robotsFetch.bodyText.match(/^sitemap:/gim) || []).length
      : 0;

    // HTTP -> HTTPS redirect upgrade verification
    const upgradesHttpToHttps =
      httpUpgradeFetch.ok && httpUpgradeFetch.finalUrl.startsWith('https://');

    const cdnProvider = hdr ? detectServerProvider(hdr) : 'Unknown';
    const supportsHttp3 = Boolean(altSvcHeader && /h3/i.test(altSvcHeader));

    // Grade-level suitability & Lightspeed readiness heuristics
    const quickClass = classifyFromSignals(hostname, hostname, '', html.slice(0, 2000));
    const catRisk = CATEGORY_CATALOG[quickClass.categoryKey].risk;
    const gradeSuitability =
      catRisk === 'usually_allowed'
        ? 'K–12 (Elementary, Middle, High School)'
        : catRisk === 'district_dependent'
          ? 'High School / Staff (District Policy)'
          : 'Staff / Unfiltered Only';

    res.json({
      ok: true,
      hostname,
      baseDomain,
      auditedAt: Date.now(),
      totalLatencyMs: Date.now() - startedAt,
      dns: {
        latencyMs: dnsLatencyMs,
        ipv4: aRecords.slice(0, 8),
        ipv6: aaaaRecords.slice(0, 6),
        mx: mxRecords,
        ns: nsRecords,
        cname: cnameRecords,
        caa: caaRecords,
        txtCount: txtRecords.length,
        hasSpf: Boolean(spfRecord),
        spfSummary: spfRecord ? spfRecord.slice(0, 120) : null,
        hasDmarc: Boolean(dmarcRecord),
        dmarcSummary: dmarcRecord ? dmarcRecord.slice(0, 120) : null,
        ipv6Ready: aaaaRecords.length > 0,
      },
      tls: tlsInfo,
      headers: {
        statusCode: mainFetch.status,
        securityScore,
        securityGrade,
        hsts: hstsHeader,
        cspPresent: Boolean(cspHeader),
        xFrameOptions: xfoHeader,
        xContentTypeOptions: xctoHeader,
        referrerPolicy: referrerHeader,
        permissionsPolicy: Boolean(permissionsHeader),
        coop: coopHeader,
        coep: coepHeader,
        corp: corpHeader,
        cors: corsHeader,
        cacheControl,
        contentEncoding,
        server: serverHeader,
        poweredBy,
        etagPresent: Boolean(etag),
        supportsHttp3,
        upgradesHttpToHttps,
        cookieSummary: {
          count: cookieNamesCount,
          secure: cookiesSecure,
          httpOnly: cookiesHttpOnly,
          sameSite: cookiesSameSite,
        },
      },
      techStack: {
        cdnProvider,
        frameworks,
        trackers,
        scriptCount,
        iframeCount,
        stylesheetCount,
        hasOpenGraph,
        hasTwitterCard,
        hasViewportMeta,
        hasCanonical,
        hasServiceWorker,
        hasWebSocketHint,
        hasWebRtcHint,
        htmlLang,
      },
      discovery: {
        robotsTxt: {
          present: robotsOk,
          disallowCount: robotsDisallowCount,
          sitemapCount: robotsSitemapCount,
        },
        sitemapXml: sitemapFetch.ok && sitemapFetch.status === 200,
        securityTxt: securityTxtFetch.ok && securityTxtFetch.status === 200,
        adsTxt: adsTxtFetch.ok && adsTxtFetch.status === 200,
        manifestJson: manifestFetch.ok && manifestFetch.status === 200,
      },
      lightspeedReadiness: {
        category: CATEGORY_CATALOG[quickClass.categoryKey].category,
        risk: catRisk,
        gradeSuitability,
        dynamicHostFlag: quickClass.dynamicHostFlag,
        smartPlayEligible: quickClass.categoryKey === 'youtube',
        cipaSensitive:
          quickClass.categoryKey === 'mature' ||
          quickClass.categoryKey === 'proxy' ||
          quickClass.categoryKey === 'chat',
        realtimeSignals: [
          hasWebSocketHint ? 'WebSocket' : null,
          hasWebRtcHint ? 'WebRTC' : null,
          hasServiceWorker ? 'Service Worker' : null,
        ].filter(Boolean) as string[],
      },
    });
  });

  // Subpage Path Prober: safely probes up to 10 sanitized paths on a validated public domain
  const DEFAULT_PROBE_PATHS = ['/', '/about', '/login', '/docs', '/blog', '/help', '/play', '/search'];

  app.post('/api/lightspeed-probe-paths', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const ip = getClientIp(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many checks. Please wait ${rate.retryAfterSec}s and try again.`,
      });
      return;
    }

    const parsedBody = parseJsonRequestBody(req);
    if (!parsedBody.ok) {
      res.status(400).json({ ok: false, error: parsedBody.error });
      return;
    }

    const rawDomain = parsedBody.data.domain;
    if (typeof rawDomain !== 'string' || !rawDomain.trim()) {
      res.status(400).json({ ok: false, error: 'Provide a website domain to probe.' });
      return;
    }

    const validated = normalizeAndValidateTargetUrl(rawDomain.trim());
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const rawPaths = Array.isArray(parsedBody.data.paths)
      ? parsedBody.data.paths
          .filter((p): p is string => typeof p === 'string')
          .map((p) => p.trim())
          .filter((p) => p.length > 0 && p.length <= 80 && !p.includes('..') && !p.includes('@'))
          .map((p) => (p.startsWith('/') ? p : `/${p}`))
          .slice(0, 10)
      : DEFAULT_PROBE_PATHS;

    const pathsToTest = rawPaths.length > 0 ? rawPaths : DEFAULT_PROBE_PATHS;
    const origin = `https://${validated.url.hostname}`;

    const probed = await runWithConcurrency(pathsToTest, 5, async (pathStr) => {
      const target = new URL(pathStr, origin);
      const result = await safeBoundedPublicFetch(target, 'HEAD', 0);
      return {
        path: pathStr,
        url: target.toString(),
        ok: result.ok && result.status !== null && result.status < 400,
        status: result.status,
        finalUrl: result.finalUrl,
        redirected: result.finalUrl !== target.toString(),
        latencyMs: result.latencyMs,
      };
    });

    res.json({
      ok: true,
      hostname: validated.url.hostname,
      results: probed,
    });
  });

  // RDAP Domain Registration & Age Lookup (detects Newly Registered <90d Lightspeed risk)
  app.post('/api/lightspeed-rdap', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const ip = getClientIp(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many checks. Please wait ${rate.retryAfterSec}s and try again.`,
      });
      return;
    }

    const parsedBody = parseJsonRequestBody(req);
    if (!parsedBody.ok) {
      res.status(400).json({ ok: false, error: parsedBody.error });
      return;
    }

    const rawDomain = parsedBody.data.domain;
    if (typeof rawDomain !== 'string' || !rawDomain.trim()) {
      res.status(400).json({ ok: false, error: 'Provide a website domain for RDAP lookup.' });
      return;
    }

    const validated = normalizeAndValidateTargetUrl(rawDomain.trim());
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const baseDomain = extractBaseDomain(validated.url.hostname);
    const tld = baseDomain.split('.').pop()?.toLowerCase() || '';
    const enc = encodeURIComponent(baseDomain);

    const rdapEndpoints: string[] = [];
    if (tld === 'com') {
      rdapEndpoints.push(`https://rdap.verisign.com/com/v1/domain/${enc}`);
    } else if (tld === 'net') {
      rdapEndpoints.push(`https://rdap.verisign.com/net/v1/domain/${enc}`);
    } else if (tld === 'org') {
      rdapEndpoints.push(`https://rdap.publicinterestregistry.org/rdap/domain/${enc}`);
    } else if (tld === 'io' || tld === 'info' || tld === 'pro') {
      rdapEndpoints.push(`https://rdap.identitydigital.services/rdap/domain/${enc}`);
    } else if (tld === 'dev' || tld === 'app' || tld === 'page') {
      rdapEndpoints.push(`https://pubapi.registry.google/rdap/domain/${enc}`);
    } else if (tld === 'ai') {
      rdapEndpoints.push(`https://rdap.identitydigital.services/rdap/domain/${enc}`);
    }
    rdapEndpoints.push(`https://rdap.org/domain/${enc}`);

    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5500);

    try {
      let rdapResp: globalThis.Response | null = null;
      let lastStatus = 0;

      for (const endpoint of rdapEndpoints) {
        try {
          const resp = await fetch(endpoint, {
            method: 'GET',
            signal: controller.signal,
            headers: {
              Accept: 'application/rdap+json, application/json',
              'User-Agent': 'LightspeedBlockChecker/2.0 (RDAP lookup)',
            },
          });
          lastStatus = resp.status;
          if (resp.ok) {
            rdapResp = resp;
            break;
          }
          await resp.body?.cancel().catch(() => {});
        } catch {
          // Try next endpoint
        }
      }

      if (!rdapResp) {
        res.json({
          ok: false,
          baseDomain,
          error:
            lastStatus > 0
              ? `RDAP registry returned HTTP ${lastStatus} for ${baseDomain}.`
              : `RDAP registry is unavailable for .${tld} domains.`,
        });
        return;
      }

      const rawText = (await rdapResp.text()).slice(0, 64 * 1024);
      const data = JSON.parse(rawText) as {
        events?: Array<{ eventAction?: string; eventDate?: string }>;
        status?: string[];
        secureDNS?: { delegationSigned?: boolean };
        entities?: Array<{
          roles?: string[];
          vcardArray?: unknown[];
        }>;
      };

      const findEvent = (action: string): string | null =>
        data.events?.find((e) => e.eventAction?.toLowerCase() === action)?.eventDate || null;

      const createdAt = findEvent('registration');
      const expiresAt = findEvent('expiration');
      const updatedAt = findEvent('last changed');
      const createdMs = createdAt ? Date.parse(createdAt) : NaN;
      const ageDays = Number.isFinite(createdMs)
        ? Math.max(0, Math.floor((Date.now() - createdMs) / (24 * 60 * 60 * 1000)))
        : null;

      let registrar: string | null = null;
      const regEntity = data.entities?.find((ent) => ent.roles?.includes('registrar'));
      if (regEntity && Array.isArray(regEntity.vcardArray) && Array.isArray(regEntity.vcardArray[1])) {
        const fields = regEntity.vcardArray[1] as unknown[];
        for (const f of fields) {
          if (Array.isArray(f) && f[0] === 'fn' && typeof f[3] === 'string') {
            registrar = f[3];
            break;
          }
        }
      }

      res.json({
        ok: true,
        baseDomain,
        registrar,
        createdAt,
        expiresAt,
        updatedAt,
        ageDays,
        newlyRegisteredRisk: ageDays !== null && ageDays < 90,
        dnssecSigned: Boolean(data.secureDNS?.delegationSigned),
        statuses: Array.isArray(data.status) ? data.status.slice(0, 6) : [],
      });
    } catch {
      res.json({
        ok: false,
        baseDomain,
        error: 'RDAP registry lookup timed out or is unavailable for this TLD.',
      });
    } finally {
      clearTimeout(tid);
    }
  });

  // Live Multi-Sample Latency & Jitter Benchmarker (2..5 live probes)
  app.post('/api/lightspeed-ping-series', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const ip = getClientIp(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many checks. Please wait ${rate.retryAfterSec}s and try again.`,
      });
      return;
    }

    const parsedBody = parseJsonRequestBody(req);
    if (!parsedBody.ok) {
      res.status(400).json({ ok: false, error: parsedBody.error });
      return;
    }

    const rawUrl = parsedBody.data.url;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      res.status(400).json({ ok: false, error: 'Provide a website URL to benchmark.' });
      return;
    }

    const validated = normalizeAndValidateTargetUrl(rawUrl.trim());
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const rawSamples = Number(parsedBody.data.samples);
    const sampleCount = Number.isFinite(rawSamples)
      ? Math.max(2, Math.min(5, Math.round(rawSamples)))
      : 4;

    const samples: Array<{ index: number; ok: boolean; status: number | null; latencyMs: number }> =
      [];

    for (let i = 0; i < sampleCount; i += 1) {
      const probe = await safeBoundedPublicFetch(validated.url, 'HEAD', 0);
      samples.push({
        index: i + 1,
        ok: probe.ok && probe.status !== null,
        status: probe.status,
        latencyMs: probe.latencyMs,
      });
    }

    const okLatencies = samples.filter((s) => s.ok).map((s) => s.latencyMs);
    const minMs = okLatencies.length > 0 ? Math.min(...okLatencies) : 0;
    const maxMs = okLatencies.length > 0 ? Math.max(...okLatencies) : 0;
    const avgMs =
      okLatencies.length > 0
        ? Math.round(okLatencies.reduce((a, b) => a + b, 0) / okLatencies.length)
        : 0;
    let jitterSum = 0;
    for (let i = 1; i < okLatencies.length; i += 1) {
      jitterSum += Math.abs(okLatencies[i] - okLatencies[i - 1]);
    }
    const jitterMs =
      okLatencies.length > 1 ? Math.round(jitterSum / (okLatencies.length - 1)) : 0;
    const successRatePct = Math.round((okLatencies.length / sampleCount) * 100);

    res.json({
      ok: true,
      hostname: validated.url.hostname,
      sampleCount,
      minMs,
      avgMs,
      maxMs,
      jitterMs,
      successRatePct,
      samples,
    });
  });

  app.get('/api/lightspeed-stats', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const now = Date.now();
    let activeEntries = 0;
    for (const entry of resultCache.values()) {
      if (entry.expiresAt > now) activeEntries += 1;
    }
    res.json({
      ok: true,
      cacheEntries: activeEntries,
      maxCacheEntries: MAX_CACHE_ENTRIES,
      cacheTtlSec: Math.round(CACHE_TTL_MS / 1000),
      maxBatchUrls: MAX_BATCH_URLS,
    });
  });
}
