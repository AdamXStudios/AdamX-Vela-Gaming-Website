import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import WebSocket, { WebSocketServer } from 'ws';
import { attachLiveChatServer } from './chatServer.ts';
import { attachStaffVerificationServer } from './staffServer.ts';
import { attachLivePollsServer } from './pollsServer.ts';
import { attachTrollServer } from './trollServer.ts';
import { attachSupportServer } from './supportServer.ts';
import { attachSoundboardServer } from './soundboardServer.ts';
import { attachGameRequestsServer } from './gameRequestsServer.ts';
import { attachProxyScriptsServer } from './proxyScriptsServer.ts';
import { attachNukeServer } from './nukeServer.ts';
import { registerYoutubeRoutes, resolveYoutubeInterceptRedirect } from './youtubeServer.ts';
import { registerLightspeedCheckerRoutes } from './lightspeedCheckerServer.ts';
import {
  getCachedNowggAsset,
  isCacheableNowggStaticAsset,
  optimizeNowggGameHtml,
  resolveNowggDirectJump,
  setCachedNowggAsset,
  shouldShortCircuitNowggBloat,
} from './nowggOptimizer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Put raw.githubusercontent.com first because jsDelivr blocks the gn-math org
const GN_ZONES_URLS = [
  'https://raw.githubusercontent.com/gn-math/assets/main/zones.json',
  'https://cdn.statically.io/gh/gn-math/assets/main/zones.json',
];

const GN_HTML_BASES = [
  'https://raw.githubusercontent.com/gn-math/html/main/',
  'https://cdn.statically.io/gh/gn-math/html/main/',
];

const GN_COVER_BASES = [
  'https://raw.githubusercontent.com/gn-math/covers/main/',
  'https://cdn.statically.io/gh/gn-math/covers/main/',
];

const MAX_PROXY_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20000;

interface RawZone {
  id?: number | string;
  name?: string;
  cover?: string;
  url?: string;
  author?: string;
  authorLink?: string;
  special?: string[];
  featured?: boolean;
}

interface NormalizedGame {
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

interface StoredCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expiresAt: number | null;
  secure: boolean;
  httpOnly: boolean;
  hostOnly: boolean;
}

interface CookieSession {
  sid: string;
  cookies: Map<string, StoredCookie>;
  lastAccess: number;
}

const cookieSessions = new Map<string, CookieSession>();
const MAX_COOKIE_SESSIONS = 200;
const COOKIE_SESSION_TTL_MS = 2 * 60 * 60 * 1000;

let cachedGames: { data: NormalizedGame[]; fetchedAt: number; source: string } | null = null;
const GAMES_CACHE_TTL_MS = 10 * 60 * 1000;

function encodeBase64Url(input: string): string {
  return Buffer.from(input, 'utf-8').toString('base64url');
}

function decodeBase64Url(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf-8');
}

function decodeBasicHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&#38;/g, '&')
    .replace(/&#x26;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildPathProxyUrl(absoluteUrl: string): string {
  try {
    const parsed = new URL(absoluteUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return absoluteUrl;
    }
    const encodedOrigin = encodeBase64Url(parsed.origin);
    const pathname = parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`;
    return `/p/${encodedOrigin}${pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return `/api/proxy?u=${encodeBase64Url(absoluteUrl)}`;
  }
}

// --- SSRF Protection ---

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (net.isIPv4(normalized)) {
    return isBlockedIpv4(normalized);
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIPv4(mapped)) return isBlockedIpv4(mapped);
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    ) {
      return true;
    }
    if (normalized.startsWith('ff')) return true;
    return false;
  }
  return true;
}

const dnsValidationCache = new Map<string, { allowed: boolean; expiresAt: number }>();
const DNS_CACHE_TTL_MS = 60 * 1000;
const MAX_DNS_CACHE_ENTRIES = 500;

async function validateExternalUrl(
  raw: string,
  extraBlockedHosts?: Set<string>
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS protocols are permitted');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not allowed');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal' ||
    hostname === 'metadata' ||
    (extraBlockedHosts && extraBlockedHosts.has(hostname))
  ) {
    throw new Error('Access to local, internal, or self hosts is restricted');
  }

  const strippedHost =
    hostname.startsWith('[') && hostname.endsWith(']')
      ? hostname.slice(1, -1)
      : hostname;

  if (net.isIP(strippedHost)) {
    if (isBlockedIp(strippedHost)) {
      throw new Error('Access to private or reserved IP addresses is restricted');
    }
    return parsed;
  }

  const now = Date.now();
  const cached = dnsValidationCache.get(strippedHost);
  if (cached && cached.expiresAt > now) {
    if (!cached.allowed) {
      throw new Error('Target resolves to a restricted network address');
    }
    return parsed;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dns.lookup(strippedHost, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname: ${strippedHost}`);
  }

  if (!addresses.length) {
    throw new Error('No DNS records found for host');
  }

  for (const record of addresses) {
    if (isBlockedIp(record.address)) {
      if (dnsValidationCache.size >= MAX_DNS_CACHE_ENTRIES) {
        const firstKey = dnsValidationCache.keys().next().value;
        if (firstKey) dnsValidationCache.delete(firstKey);
      }
      dnsValidationCache.set(strippedHost, { allowed: false, expiresAt: now + DNS_CACHE_TTL_MS });
      throw new Error('Target resolves to a restricted network address');
    }
  }

  if (dnsValidationCache.size >= MAX_DNS_CACHE_ENTRIES) {
    const firstKey = dnsValidationCache.keys().next().value;
    if (firstKey) dnsValidationCache.delete(firstKey);
  }
  dnsValidationCache.set(strippedHost, { allowed: true, expiresAt: now + DNS_CACHE_TTL_MS });

  return parsed;
}

// --- Per-Session Isolated Proxy Cookie Jar ---

function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function seedBaselineConsentCookies(session: CookieSession): void {
  const farFuture = Date.now() + 180 * 24 * 60 * 60 * 1000;
  // Standard non-tracking consent flags so YouTube/Google don't stall on an EU/cloud-IP consent wall
  session.cookies.set('youtube.com|/|SOCS', {
    name: 'SOCS',
    value: 'CAESHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAmVuIAEaBgiAo_CmBg',
    domain: 'youtube.com',
    path: '/',
    expiresAt: farFuture,
    secure: true,
    httpOnly: false,
    hostOnly: false,
  });
  session.cookies.set('google.com|/|SOCS', {
    name: 'SOCS',
    value: 'CAESHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAmVuIAEaBgiAo_CmBg',
    domain: 'google.com',
    path: '/',
    expiresAt: farFuture,
    secure: true,
    httpOnly: false,
    hostOnly: false,
  });
  session.cookies.set('youtube.com|/|CONSENT', {
    name: 'CONSENT',
    value: 'YES+cb',
    domain: 'youtube.com',
    path: '/',
    expiresAt: farFuture,
    secure: true,
    httpOnly: false,
    hostOnly: false,
  });
}

function appendProxySessionCookie(req: Request, res: Response, sid: string): void {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  // Path=/ ensures /p/*, /api/bare, /api/ws-proxy, /api/proxy-cookie, and /api/proxy-session/reset share one isolated jar
  const cookieParts = [`vela_px_sid=${sid}`, 'Path=/', 'HttpOnly', 'Max-Age=7200'];
  if (isSecure) {
    cookieParts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    cookieParts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', cookieParts.join('; '));
  res.setHeader('X-Vela-Sid', sid);
}

function extractExistingSidFromRequest(req: Request): string | null {
  const parsedCookies = parseCookieHeader(req.headers.cookie);
  const cookieSid = parsedCookies['vela_px_sid'];
  if (cookieSid && /^[a-f0-9]{32}$/.test(cookieSid) && cookieSessions.has(cookieSid)) {
    return cookieSid;
  }
  // Fallback for embedded iframes where browser privacy settings strip 3rd-party cookies:
  // only accept a server-minted sid that already exists in cookieSessions (prevents session fixation).
  const headerSid = typeof req.headers['x-vela-sid'] === 'string' ? req.headers['x-vela-sid'].trim() : '';
  if (headerSid && /^[a-f0-9]{32}$/.test(headerSid) && cookieSessions.has(headerSid)) {
    return headerSid;
  }
  return null;
}

function getOrCreateProxySession(req: Request, res: Response): CookieSession {
  const now = Date.now();
  if (cookieSessions.size > MAX_COOKIE_SESSIONS) {
    for (const [sid, session] of cookieSessions.entries()) {
      if (now - session.lastAccess > COOKIE_SESSION_TTL_MS) {
        cookieSessions.delete(sid);
      }
    }
    if (cookieSessions.size > MAX_COOKIE_SESSIONS) {
      const oldestKey = cookieSessions.keys().next().value;
      if (oldestKey) cookieSessions.delete(oldestKey);
    }
  }

  let sid = extractExistingSidFromRequest(req);
  if (!sid) {
    sid = crypto.randomBytes(16).toString('hex');
    const freshSession: CookieSession = { sid, cookies: new Map(), lastAccess: now };
    seedBaselineConsentCookies(freshSession);
    cookieSessions.set(sid, freshSession);
    appendProxySessionCookie(req, res, sid);
  } else {
    res.setHeader('X-Vela-Sid', sid);
  }

  const session = cookieSessions.get(sid)!;
  session.lastAccess = now;
  return session;
}

function resetProxySession(req: Request, res: Response): void {
  const oldSid = extractExistingSidFromRequest(req);
  if (oldSid && cookieSessions.has(oldSid)) {
    cookieSessions.delete(oldSid);
  }
  const newSid = crypto.randomBytes(16).toString('hex');
  const freshSession: CookieSession = { sid: newSid, cookies: new Map(), lastAccess: Date.now() };
  seedBaselineConsentCookies(freshSession);
  cookieSessions.set(newSid, freshSession);
  appendProxySessionCookie(req, res, newSid);
}

const MAX_COOKIES_PER_SESSION = 400;

function storeUpstreamSetCookies(
  session: CookieSession,
  targetUrl: URL,
  setCookieHeaders: string[],
  fromClientJs = false
): void {
  const now = Date.now();
  const targetHost = targetUrl.hostname.toLowerCase();

  for (const rawCookie of setCookieHeaders) {
    const segments = rawCookie.split(';').map((s) => s.trim());
    if (!segments[0]) continue;
    const eqIdx = segments[0].indexOf('=');
    if (eqIdx <= 0) continue;

    const name = segments[0].slice(0, eqIdx).trim();
    const value = segments[0].slice(eqIdx + 1).trim();
    if (!name || /[\r\n]/.test(name) || /[\r\n]/.test(value)) continue;

    let domain = targetHost;
    let hostOnly = true;
    let cookiePath = '/';
    let expiresAt: number | null = null;
    let secure = false;
    let httpOnly = false;

    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      const [attrKeyRaw, ...rest] = seg.split('=');
      const attrKey = attrKeyRaw.trim().toLowerCase();
      const attrVal = rest.join('=').trim();
      if (attrKey === 'domain' && attrVal) {
        const cleanDom = attrVal.replace(/^\./, '').toLowerCase();
        if (targetHost === cleanDom || targetHost.endsWith(`.${cleanDom}`)) {
          domain = cleanDom;
          hostOnly = false;
        }
      } else if (attrKey === 'path' && attrVal) {
        cookiePath = attrVal.startsWith('/') ? attrVal : '/';
      } else if (attrKey === 'max-age' && attrVal) {
        const secs = Number(attrVal);
        if (!Number.isNaN(secs)) {
          expiresAt = now + secs * 1000;
        }
      } else if (attrKey === 'expires' && attrVal && expiresAt === null) {
        const parsedTime = Date.parse(attrVal);
        if (!Number.isNaN(parsedTime)) {
          expiresAt = parsedTime;
        }
      } else if (attrKey === 'secure') {
        secure = true;
      } else if (attrKey === 'httponly') {
        httpOnly = true;
      }
    }

    // Enforce RFC 6265 __Host- and __Secure- prefix semantics
    if (name.startsWith('__Host-')) {
      domain = targetHost;
      hostOnly = true;
      cookiePath = '/';
      secure = true;
    } else if (name.startsWith('__Secure-')) {
      secure = true;
    }

    const key = `${domain}|${cookiePath}|${name}`;

    // Client-side document.cookie writes must never overwrite or delete server-set HttpOnly cookies
    if (fromClientJs) {
      httpOnly = false;
      const existing = session.cookies.get(key);
      if (existing && existing.httpOnly) {
        continue;
      }
    }

    if (expiresAt !== null && expiresAt <= now) {
      session.cookies.delete(key);
    } else {
      // Refresh LRU insertion order on update so active auth cookies are never evicted prematurely
      if (session.cookies.has(key)) {
        session.cookies.delete(key);
      } else if (session.cookies.size >= MAX_COOKIES_PER_SESSION) {
        const firstKey = session.cookies.keys().next().value;
        if (firstKey) session.cookies.delete(firstKey);
      }
      session.cookies.set(key, {
        name,
        value,
        domain,
        path: cookiePath,
        expiresAt,
        secure,
        httpOnly,
        hostOnly,
      });
    }
  }
}

function cookieMatchesTarget(cookie: StoredCookie, host: string, pathname: string, isHttps: boolean): boolean {
  if (cookie.secure && !isHttps) return false;
  const domainMatches = cookie.hostOnly
    ? host === cookie.domain
    : host === cookie.domain || host.endsWith(`.${cookie.domain}`);
  if (!domainMatches) return false;
  if (cookie.path === '/') return true;
  if (pathname === cookie.path) return true;
  if (cookie.path.endsWith('/')) return pathname.startsWith(cookie.path);
  return pathname.startsWith(`${cookie.path}/`);
}

function buildCookieHeaderForTarget(
  session: CookieSession,
  targetUrl: URL,
  clientVisibleOnly = false
): string {
  const now = Date.now();
  const host = targetUrl.hostname.toLowerCase();
  const pathname = targetUrl.pathname || '/';
  const isHttps = targetUrl.protocol === 'https:';
  const matched: StoredCookie[] = [];

  for (const [key, cookie] of session.cookies.entries()) {
    if (cookie.expiresAt !== null && cookie.expiresAt <= now) {
      session.cookies.delete(key);
      continue;
    }
    if (clientVisibleOnly && cookie.httpOnly) continue;
    if (cookieMatchesTarget(cookie, host, pathname, isHttps)) {
      matched.push(cookie);
    }
  }

  // RFC 6265: longer/more specific path and domain cookies come first
  matched.sort((a, b) => {
    if (b.path.length !== a.path.length) return b.path.length - a.path.length;
    return b.domain.length - a.domain.length;
  });

  return matched.map((c) => `${c.name}=${c.value}`).join('; ');
}

function getSetCookiesFromHeaders(headers: Headers): string[] {
  const maybeHeaders = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof maybeHeaders.getSetCookie === 'function') {
    return maybeHeaders.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

function getRootDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

async function safeFetch(
  initialUrl: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: Buffer;
    session?: CookieSession;
    blockedHosts?: Set<string>;
    refererOrigin?: string | null;
    refererUrl?: string | null;
    sendOrigin?: boolean;
    fetchDest?: string;
    fetchMode?: string;
  } = {},
  maxRedirects = 10
): Promise<{ response: globalThis.Response; finalUrl: string }> {
  let currentUrl = initialUrl;
  let method = options.method || 'GET';
  let body = options.body;
  let currentRefererUrl = options.refererUrl || null;
  let currentRefererOrigin = options.refererOrigin || null;
  let sendOrigin = Boolean(options.sendOrigin);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await validateExternalUrl(currentUrl, options.blockedHosts);
    const reqHeaders: Record<string, string> = { ...(options.headers || {}) };

    // Remove body-specific headers if a POST redirected to GET
    if (method === 'GET' || method === 'HEAD') {
      for (const k of Object.keys(reqHeaders)) {
        if (k.toLowerCase() === 'content-type') delete reqHeaders[k];
      }
    }

    const effectiveOrigin = currentRefererOrigin || validated.origin;

    // Chrome strict-origin-when-cross-origin Referer behavior:
    // keep full calling URL (with path & query) on same-origin calls (needed by Google Sign-In batchexecute & auth APIs),
    // send origin-only Referer on cross-origin calls.
    let refererHeader = `${effectiveOrigin}/`;
    if (currentRefererUrl) {
      try {
        const refParsed = new URL(currentRefererUrl);
        if (refParsed.origin === validated.origin) {
          refererHeader = `${refParsed.origin}${refParsed.pathname}${refParsed.search}`;
        } else {
          refererHeader = `${refParsed.origin}/`;
        }
      } catch {
        refererHeader = `${effectiveOrigin}/`;
      }
    }
    reqHeaders['Referer'] = refererHeader;

    if (method !== 'GET' && method !== 'HEAD') {
      reqHeaders['Origin'] = effectiveOrigin;
    } else if (sendOrigin && hop === 0) {
      reqHeaders['Origin'] = effectiveOrigin;
    }

    // Realistic Sec-Fetch-* metadata so modern CDNs & auth servers serve full responses
    const dest = options.fetchDest || 'document';
    const mode = options.fetchMode || (dest === 'document' || dest === 'iframe' ? 'navigate' : 'cors');
    let secSite = 'same-origin';
    try {
      const refParsed = new URL(effectiveOrigin);
      if (refParsed.origin === validated.origin) {
        secSite = dest === 'document' && !currentRefererOrigin ? 'none' : 'same-origin';
      } else if (getRootDomain(refParsed.hostname) === getRootDomain(validated.hostname)) {
        secSite = 'same-site';
      } else {
        secSite = 'cross-site';
      }
    } catch {
      secSite = 'none';
    }
    reqHeaders['Sec-Fetch-Dest'] = dest === 'iframe' ? 'document' : dest;
    reqHeaders['Sec-Fetch-Mode'] = mode;
    reqHeaders['Sec-Fetch-Site'] = secSite;
    if (dest === 'document' || dest === 'iframe') {
      reqHeaders['Sec-Fetch-User'] = '?1';
      reqHeaders['Upgrade-Insecure-Requests'] = '1';
    }

    if (options.session) {
      const cookieStr = buildCookieHeaderForTarget(options.session, validated);
      if (cookieStr) {
        reqHeaders['Cookie'] = cookieStr;
      }
    }

    const isNowggFunHost = /(?:^|\.)nowgg\.fun$/i.test(validated.hostname);
    const maxAttempts = isNowggFunHost ? 6 : 1;
    let response!: globalThis.Response;
    let lastFetchErr: unknown = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const connectCtrl = new AbortController();
      const connectTimer = setTimeout(() => connectCtrl.abort(), FETCH_TIMEOUT_MS);
      try {
        response = await fetch(validated.toString(), {
          method,
          headers: reqHeaders,
          body: method === 'GET' || method === 'HEAD' ? undefined : (body as unknown as BodyInit),
          redirect: 'manual',
          signal: connectCtrl.signal,
        });
        lastFetchErr = null;
      } catch (err) {
        lastFetchErr = err;
        if (attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
          continue;
        }
        throw err;
      } finally {
        clearTimeout(connectTimer);
      }

      if (
        isNowggFunHost &&
        attempt < maxAttempts - 1 &&
        (response.status === 404 ||
          response.status === 500 ||
          response.status === 502 ||
          response.status === 503 ||
          response.status === 504)
      ) {
        const cl = Number(response.headers.get('content-length') || '0');
        if (!cl || cl <= 8192) {
          const errBuf = Buffer.from(await response.arrayBuffer());
          const errText = errBuf.toString('utf-8');
          const isTransientProxyPoolErr =
            response.status >= 500 ||
            /couldn't get file from target|proxy refused CONNECT|Error occurred while trying to proxy|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up/i.test(
              errText
            );
          if (isTransientProxyPoolErr) {
            await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
            continue;
          }
          response = new Response(errBuf, {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          });
        }
      }
      break;
    }
    if (lastFetchErr) throw lastFetchErr;

    if (options.session) {
      const setCookies = getSetCookiesFromHeaders(response.headers);
      if (setCookies.length > 0) {
        storeUpstreamSetCookies(options.session, validated, setCookies, false);
      }
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: validated.toString() };
      }
      const nextUrl = new URL(location, validated);
      currentRefererUrl = validated.toString();
      currentRefererOrigin = validated.origin;
      currentUrl = nextUrl.toString();
      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && method === 'POST')
      ) {
        method = 'GET';
        body = undefined;
        sendOrigin = false;
      }
      continue;
    }

    return { response, finalUrl: validated.toString() };
  }

  throw new Error('Too many redirects');
}

// --- Proxy HTML / CSS / JS Rewriting ---

function resolveAndProxyUrl(rawVal: string, baseUrl: string, forHtmlAttr = false): string {
  const decoded = forHtmlAttr ? decodeBasicHtmlEntities(rawVal) : rawVal;
  const trimmed = decoded.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('about:') ||
    trimmed.startsWith('/p/') ||
    trimmed.startsWith('/api/proxy') ||
    trimmed.startsWith('/api/search') ||
    trimmed.startsWith('/api/yt') ||
    trimmed.startsWith('/__vela__/')
  ) {
    return rawVal;
  }

  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return rawVal;
    }
    const proxied = buildPathProxyUrl(resolved.toString());
    return forHtmlAttr ? proxied.replace(/&/g, '&amp;') : proxied;
  } catch {
    return rawVal;
  }
}

function rewriteCssUrls(css: string, baseUrl: string): string {
  let out = css.replace(
    /url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi,
    (_match, quote: string, urlStr: string) => {
      const rewritten = resolveAndProxyUrl(urlStr, baseUrl, false);
      return `url(${quote || '"'}${rewritten}${quote || '"'})`;
    }
  );
  out = out.replace(
    /@import\s+(['"])([^'"]+)\1/gi,
    (_match, quote: string, urlStr: string) => {
      const rewritten = resolveAndProxyUrl(urlStr, baseUrl, false);
      return `@import ${quote}${rewritten}${quote}`;
    }
  );
  return out;
}

function rewriteSrcset(srcset: string, baseUrl: string): string {
  return srcset
    .split(',')
    .map((candidate) => {
      const trimmed = candidate.trim();
      if (!trimmed) return '';
      const parts = trimmed.split(/\s+/);
      const urlPart = parts[0];
      const descriptor = parts.slice(1).join(' ');
      const proxied = resolveAndProxyUrl(urlPart, baseUrl, true);
      return descriptor ? `${proxied} ${descriptor}` : proxied;
    })
    .filter(Boolean)
    .join(', ');
}

const JS_REGEX_PREFIX_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'typeof',
  'void',
  'delete',
  'in',
  'instanceof',
  'new',
  'of',
  'else',
  'do',
  'yield',
  'await',
]);

const JS_SKIP_LOC_BASE_IDENTS = new Set([
  'super',
  'return',
  'throw',
  'case',
  'else',
  'typeof',
  'void',
  'delete',
  'in',
  'of',
  'new',
  'yield',
  'await',
  'class',
  'function',
  'import',
  'export',
]);

function rewriteJsCodeSegment(seg: string): string {
  if (
    !seg.includes('location') &&
    !seg.includes('.origin') &&
    !seg.includes('top') &&
    !seg.includes('parent') &&
    !seg.includes('import.meta')
  ) {
    return seg;
  }

  let out = seg;

  // 0. Confine top/parent equality checks inside the Vela proxy frame boundary
  // (top-level proxied pages see window === window.__vela$top() as true; nested proxied iframes like vc.quenq.com see false)
  if (out.includes('top') || out.includes('parent')) {
    const wrapFrameRef = (ref: string): string => {
      const trimmed = ref.trim();
      if (
        trimmed === 'top' ||
        trimmed === 'window.top' ||
        trimmed === 'self.top' ||
        trimmed === 'globalThis.top'
      ) {
        return 'window.__vela$top()';
      }
      if (
        trimmed === 'parent' ||
        trimmed === 'window.parent' ||
        trimmed === 'self.parent' ||
        trimmed === 'globalThis.parent'
      ) {
        return 'window.__vela$parent()';
      }
      return trimmed;
    };
    out = out.replace(
      /(?<![.$\w])((?:(?:window|self|globalThis)\.)?(?:top|parent))\s*([!=]==?)\s*((?:(?:window|self|globalThis)\.)?(?:self|window|globalThis|top|parent))\b/g,
      (_m, lhs: string, op: string, rhs: string) => `${wrapFrameRef(lhs)}${op}${wrapFrameRef(rhs)}`
    );
    out = out.replace(
      /(?<![.$\w])((?:(?:window|self|globalThis)\.)?(?:self|window|globalThis))\s*([!=]==?)\s*((?:(?:window|self|globalThis)\.)?(?:top|parent))\b/g,
      (_m, lhs: string, op: string, rhs: string) => `${wrapFrameRef(lhs)}${op}${wrapFrameRef(rhs)}`
    );
  }

  // 0b. Destructuring location/top/parent/origin from window/self/globalThis (e.g., Vue Router `const { history: t, location: n } = window`)
  if (out.includes('window') || out.includes('self') || out.includes('globalThis')) {
    out = out.replace(
      /(\{[^{}]*\b(?:location|top|parent|origin)\b[^{}]*\}\s*=\s*)(?:window|self|globalThis)\b(?![.$\w])/g,
      '$1window.__vela$win'
    );
  }

  // 0c. Decode proxied import.meta.url so ESM apps (e.g., Vite/Vue Router base path `new URL("../", import.meta.url).pathname`) see the real upstream URL
  if (out.includes('import.meta')) {
    out = out.replace(
      /(?<!__vela\$decodeUrl\|\|\(u=>u\)\)\()(?<![.$\w])import\.meta\.url\b(?!\s*=[^=])/g,
      '((globalThis.__vela$decodeUrl||(u=>u))(import.meta.url))'
    );
  }

  if (out.includes('location') || out.includes('.origin')) {
    // 1. Direct global/document/frame location assignment (e.g., window.location = "/login", top.location = url)
    out = out.replace(
      /(?<![.$\w])(?:window\.(?:top|parent|self)|window|self|globalThis|document|top|parent)\.location\b(?=\s*=[^=])/g,
      'window.__vela$loc.href'
    );

    // 2. Direct global/document/frame location reads & member accesses
    out = out.replace(
      /(?<!\bdelete\s+)(?<![.$\w])(?:window\.(?:top|parent|self)|window|self|globalThis|document|top|parent)\.location\b(?!\s*=[^=])/g,
      'window.__vela$loc'
    );

    // 2b. Aliased window top/parent location access (e.g., a.top.location.href in Google AccountsSignInUi)
    if (out.includes('.top.location') || out.includes('.parent.location')) {
      out = out.replace(
        /(?<!\bdelete\s+)(?<![.$\w])([A-Za-z_$][\w$]*)\.(top|parent)\.location\b(?=\s*=[^=])/g,
        (match: string, ident: string, prop: string) => {
          if (JS_SKIP_LOC_BASE_IDENTS.has(ident)) return match;
          return `window.__vela$topLoc(${ident},"${prop}").href`;
        }
      );
      out = out.replace(
        /(?<!\bdelete\s+)(?<![.$\w])([A-Za-z_$][\w$]*)\.(top|parent)\.location\b(?!\s*=[^=])/g,
        (match: string, ident: string, prop: string) => {
          if (JS_SKIP_LOC_BASE_IDENTS.has(ident)) return match;
          return `window.__vela$topLoc(${ident},"${prop}")`;
        }
      );
    }

    // 2c. Nested iframe contentWindow / contentDocument / frames[...] location accesses & assignments
    if (out.includes('.contentWindow') || out.includes('.contentDocument')) {
      out = out.replace(
        /(?<!\b(?:delete|new|class|function)\s+)(?<![.$\w])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.(contentWindow|contentDocument)\.location\b(?=\s*=[^=>])/g,
        'window.__vela$locTarget($1.$2).location'
      );
      out = out.replace(
        /(?<!\b(?:delete|new|class|function)\s+)(?<![.$\w])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.(contentWindow|contentDocument)(\??\.)location\b(?!\s*(?:[+\-*/%&|^]?=(?!=)|&&=|\|\|=|\?\?=|\+\+|--|\())/g,
        'window.__vela$W($1.$2$3location)'
      );
    }
    if (out.includes('frames[')) {
      out = out.replace(
        /(?<!\b(?:delete|new|class|function)\s+)(?<![.$\w])((?:(?:window|self|globalThis)\.)?frames\[[^\]\n;]+\])\.location\b(?=\s*=[^=>])/g,
        'window.__vela$locTarget($1).location'
      );
      out = out.replace(
        /(?<!\b(?:delete|new|class|function)\s+)(?<![.$\w])((?:(?:window|self|globalThis)\.)?frames\[[^\]\n;]+\])(\??\.)location\b(?!\s*(?:[+\-*/%&|^]?=(?!=)|&&=|\|\|=|\?\?=|\+\+|--|\())/g,
        'window.__vela$W($1$2location)'
      );
    }

    // 3a. Aliased window/document direct location assignment (e.g., frameWin.location = "https://...")
    out = out.replace(
      /(?<!\b(?:delete|new|class|function)\s+)(?<![.$\w])([A-Za-z_$][\w$]*)\.location\b(?=\s*=[^=>])/g,
      (match: string, ident: string) => {
        if (JS_SKIP_LOC_BASE_IDENTS.has(ident) || ident === 'super') return match;
        return `window.__vela$locTarget(${ident}).location`;
      }
    );

    // 3b. Aliased window/document location reads (e.g., nv.location.pathname, a.location.href = url)
    out = out.replace(
      /(?<!\b(?:delete|new|class|function)\s+)(?<![.$\w])([A-Za-z_$][\w$]*)(\??\.)location\b(?!\s*(?:[+\-*/%&|^]?=(?!=)|&&=|\|\|=|\?\?=|\+\+|--|\())/g,
      (match: string, ident: string, dot: string) => {
        if (JS_SKIP_LOC_BASE_IDENTS.has(ident)) return match;
        return `window.__vela$W(${ident}${dot}location)`;
      }
    );

    // 4a. Bare global location passed as function call argument (e.g., Vue Router `el(e, location)`)
    out = out.replace(
      /(?<=[(,]\s*)(?<!__vela\$W\()location(?=\s*\)(?!\s*(?:=>|\{)))/g,
      'window.__vela$W(location)'
    );

    // 4b. Bare global location property access (e.g., location.pathname, location.href = "/x")
    out = out.replace(
      /(?<!\bdelete\s+)(?<![.$\w])location\.(href|origin|protocol|host|hostname|port|pathname|search|hash|assign|replace|reload)\b/g,
      'window.__vela$W(location).$1'
    );

    // 5. Direct global origin reads (window.origin, self.origin, globalThis.origin)
    out = out.replace(
      /(?<![.$\w])(?:window|self|globalThis)\.origin\b(?!\s*=[^=])/g,
      'window.__vela$loc.origin'
    );
  }

  // 6. Confine window.top / window.parent reads inside the Vela proxy frame boundary
  // (preserves nested-iframe <-> proxied-page messaging while preventing leakage to Vela/AI Studio top frame)
  if (out.includes('.top') || out.includes('.parent')) {
    out = out.replace(
      /(?<!\bdelete\s+)(?<![.$\w])(?:window|self|globalThis)\.top\b(?!\s*=[^=])/g,
      'window.__vela$top()'
    );
    out = out.replace(
      /(?<!\bdelete\s+)(?<![.$\w])(?:window|self|globalThis)\.parent\b(?!\s*=[^=])/g,
      'window.__vela$parent()'
    );
  }

  return out;
}

function rewriteJs(js: string): string {
  if (
    !js ||
    (!js.includes('location') &&
      !js.includes('.origin') &&
      !js.includes('top') &&
      !js.includes('parent') &&
      !js.includes('import.meta'))
  ) {
    return js;
  }

  const len = js.length;
  const parts: string[] = [];
  let codeStart = 0;
  let i = 0;
  let prevToken: 'start' | 'punct' | 'keyword' | 'ident' | 'number' | 'string' | 'close' | 'incdec' = 'start';
  const templateBraceStack: number[] = [];

  const flushCode = (end: number) => {
    if (end > codeStart) {
      parts.push(rewriteJsCodeSegment(js.slice(codeStart, end)));
    }
  };

  while (i < len) {
    const ch = js.charCodeAt(i);

    // Whitespace
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12 || ch === 11) {
      i++;
      continue;
    }

    // Comments or regex literal or division
    if (ch === 47 /* '/' */) {
      const next = i + 1 < len ? js.charCodeAt(i + 1) : 0;
      if (next === 47 /* '//' */) {
        flushCode(i);
        const start = i;
        i += 2;
        while (i < len && js.charCodeAt(i) !== 10 && js.charCodeAt(i) !== 13) i++;
        parts.push(js.slice(start, i));
        codeStart = i;
        continue;
      }
      if (next === 42 /* '/*' */) {
        flushCode(i);
        const start = i;
        i += 2;
        while (i + 1 < len && !(js.charCodeAt(i) === 42 && js.charCodeAt(i + 1) === 47)) i++;
        i = Math.min(len, i + 2);
        parts.push(js.slice(start, i));
        codeStart = i;
        continue;
      }
      if (prevToken === 'start' || prevToken === 'punct' || prevToken === 'keyword') {
        // Regex literal
        flushCode(i);
        const start = i;
        i++;
        let inClass = false;
        while (i < len) {
          const c = js.charCodeAt(i);
          if (c === 92 /* '\\' */) {
            i += 2;
            continue;
          }
          if (c === 91 /* '[' */) {
            inClass = true;
          } else if (c === 93 /* ']' */) {
            inClass = false;
          } else if (c === 47 /* '/' */ && !inClass) {
            i++;
            while (i < len && ((js.charCodeAt(i) >= 97 && js.charCodeAt(i) <= 122) || (js.charCodeAt(i) >= 65 && js.charCodeAt(i) <= 90))) {
              i++;
            }
            break;
          } else if (c === 10 || c === 13) {
            break;
          }
          i++;
        }
        parts.push(js.slice(start, i));
        codeStart = i;
        prevToken = 'string';
        continue;
      }
      // Division operator
      prevToken = 'punct';
      i++;
      continue;
    }

    // String literals (' or ")
    if (ch === 39 /* '\'' */ || ch === 34 /* '"' */) {
      flushCode(i);
      const start = i;
      const quote = ch;
      i++;
      while (i < len) {
        const c = js.charCodeAt(i);
        if (c === 92 /* '\\' */) {
          i += 2;
          continue;
        }
        if (c === quote) {
          i++;
          break;
        }
        if (c === 10 || c === 13) {
          break;
        }
        i++;
      }
      parts.push(js.slice(start, i));
      codeStart = i;
      prevToken = 'string';
      continue;
    }

    // Template literal (`...`)
    if (ch === 96 /* '`' */) {
      flushCode(i);
      const start = i;
      i++;
      while (i < len) {
        const c = js.charCodeAt(i);
        if (c === 92 /* '\\' */) {
          i += 2;
          continue;
        }
        if (c === 36 /* '$' */ && i + 1 < len && js.charCodeAt(i + 1) === 123 /* '{' */) {
          i += 2;
          parts.push(js.slice(start, i));
          codeStart = i;
          templateBraceStack.push(0);
          prevToken = 'punct';
          break;
        }
        if (c === 96 /* '`' */) {
          i++;
          parts.push(js.slice(start, i));
          codeStart = i;
          prevToken = 'string';
          break;
        }
        i++;
      }
      if (i >= len && codeStart < start) {
        parts.push(js.slice(start, len));
        codeStart = len;
      }
      continue;
    }

    // Track braces inside template literal `${ ... }`
    if (ch === 123 /* '{' */) {
      if (templateBraceStack.length > 0) {
        templateBraceStack[templateBraceStack.length - 1]++;
      }
      prevToken = 'punct';
      i++;
      continue;
    }

    if (ch === 125 /* '}' */) {
      if (templateBraceStack.length > 0) {
        if (templateBraceStack[templateBraceStack.length - 1] === 0) {
          templateBraceStack.pop();
          flushCode(i);
          const start = i;
          i++; // consume '}' and resume template literal static chunk
          while (i < len) {
            const c = js.charCodeAt(i);
            if (c === 92 /* '\\' */) {
              i += 2;
              continue;
            }
            if (c === 36 /* '$' */ && i + 1 < len && js.charCodeAt(i + 1) === 123 /* '{' */) {
              i += 2;
              parts.push(js.slice(start, i));
              codeStart = i;
              templateBraceStack.push(0);
              prevToken = 'punct';
              break;
            }
            if (c === 96 /* '`' */) {
              i++;
              parts.push(js.slice(start, i));
              codeStart = i;
              prevToken = 'string';
              break;
            }
            i++;
          }
          continue;
        } else {
          templateBraceStack[templateBraceStack.length - 1]--;
        }
      }
      prevToken = 'punct';
      i++;
      continue;
    }

    // Identifiers / keywords
    if (
      (ch >= 65 && ch <= 90) ||
      (ch >= 97 && ch <= 122) ||
      ch === 95 ||
      ch === 36 ||
      ch >= 128
    ) {
      const start = i;
      i++;
      while (i < len) {
        const c = js.charCodeAt(i);
        if (
          (c >= 65 && c <= 90) ||
          (c >= 97 && c <= 122) ||
          (c >= 48 && c <= 57) ||
          c === 95 ||
          c === 36 ||
          c >= 128
        ) {
          i++;
        } else {
          break;
        }
      }
      const word = js.slice(start, i);
      prevToken = JS_REGEX_PREFIX_KEYWORDS.has(word) ? 'keyword' : 'ident';
      continue;
    }

    // Numbers
    if (ch >= 48 && ch <= 57) {
      i++;
      while (i < len) {
        const c = js.charCodeAt(i);
        if (
          (c >= 48 && c <= 57) ||
          (c >= 65 && c <= 90) ||
          (c >= 97 && c <= 122) ||
          c === 46 ||
          c === 95
        ) {
          i++;
        } else {
          break;
        }
      }
      prevToken = 'number';
      continue;
    }

    // Closing parens/brackets
    if (ch === 41 /* ')' */ || ch === 93 /* ']' */) {
      prevToken = 'close';
      i++;
      continue;
    }

    // ++ / --
    if ((ch === 43 || ch === 45) && i + 1 < len && js.charCodeAt(i + 1) === ch) {
      prevToken = 'incdec';
      i += 2;
      continue;
    }

    prevToken = 'punct';
    i++;
  }

  flushCode(len);
  return parts.join('');
}

const VELA_PROXY_RUNTIME_JS = `(function(){
  if (window.__VELA_RUNTIME__) return;
  window.__VELA_RUNTIME__ = true;
  var realLocation = window.location;
  var origPush = history.pushState;
  var origReplace = history.replaceState;
  var origFetch = window.fetch;
  var scriptEl = document.currentScript;
  var REAL_URL = (scriptEl && scriptEl.getAttribute('data-vela-url')) || '';
  var REAL_ORIGIN = (scriptEl && scriptEl.getAttribute('data-vela-origin')) || '';
  var REAL_BASE = (scriptEl && scriptEl.getAttribute('data-vela-base')) || '';
  var VELA_SID = (scriptEl && scriptEl.getAttribute('data-vela-sid')) || '';
  var INITIAL_COOKIES = (scriptEl && scriptEl.getAttribute('data-vela-cookies')) || '';

  if (VELA_SID) {
    try { sessionStorage.setItem('__vela_px_sid__', VELA_SID); } catch(e){}
  } else {
    try { VELA_SID = sessionStorage.getItem('__vela_px_sid__') || ''; } catch(e){}
  }

  function toB64Url(str){
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
  }

  function fromB64Url(b64){
    var s = b64.replace(/-/g,'+').replace(/_/g,'/');
    while (s.length % 4) s += '=';
    return atob(s);
  }

  function currentRealOrigin(){
    if (realLocation.pathname.indexOf('/p/') === 0) {
      try {
        var parts = realLocation.pathname.split('/');
        return fromB64Url(parts[2]);
      } catch(e){}
    }
    return REAL_ORIGIN;
  }

  function currentRealUrl(){
    if (realLocation.pathname.indexOf('/p/') === 0) {
      try {
        var parts = realLocation.pathname.split('/');
        var orig = fromB64Url(parts[2]);
        var rest = '/' + parts.slice(3).join('/');
        return orig + rest + realLocation.search + realLocation.hash;
      } catch(e){}
    }
    return REAL_URL;
  }

  function decodeProxiedUrl(uStr){
    if (!uStr || typeof uStr !== 'string') return uStr;
    try {
      var parsed = new URL(uStr, realLocation.href);
      if (parsed.origin === realLocation.origin) {
        if (parsed.pathname.indexOf('/p/') === 0) {
          var parts = parsed.pathname.split('/');
          var orig = fromB64Url(parts[2]);
          var rest = '/' + parts.slice(3).join('/');
          return orig + rest + parsed.search + parsed.hash;
        }
        if (parsed.pathname === '/api/bare') {
          var tParam = parsed.searchParams.get('t');
          if (tParam) {
            var decodedBare = fromB64Url(tParam);
            if (/^https?:\\/\\//i.test(decodedBare)) return decodedBare;
          }
        }
        if (parsed.pathname === '/api/proxy') {
          var uParam = parsed.searchParams.get('u');
          if (uParam) {
            var decodedProxy = fromB64Url(uParam);
            if (/^https?:\\/\\//i.test(decodedProxy)) return decodedProxy;
          }
        }
      }
    } catch(e){}
    return uStr;
  }

  function isVelaOwnApiPath(p){
    return /^\\/api\\/(bare|search|yt|chat|ws-chat|polls|support|helpdesk|staff|strikes|audio-kit|soundboard|troll|nuke|app-version|game-requests|access-check|access-register|proxy-session|proxy-cookie|proxy|ws-proxy|game-diag|game-html|game-cover|gn-asset|gh-asset|cdn-asset|unity-loader|tnmn-asset|tnmn-diag|gladihoppers|adofai)(?:$|[\\/?#])/i.test(p);
  }

  function proxyUrl(raw){
    if (!raw || typeof raw !== 'string') return raw;
    var t = raw.trim();
    if (!t || t[0] === '#' || /^(javascript:|mailto:|tel:|data:|blob:|about:|\\/p\\/|\\/\\_\\_vela\\_\\_\\/|\\/vs\\/)/i.test(t) || isVelaOwnApiPath(t)) return raw;
    try {
      var realOrig = currentRealOrigin() || REAL_ORIGIN;
      var base = t[0] === '?'
        ? (currentRealUrl() || REAL_URL || (realOrig + '/'))
        : (REAL_BASE || currentRealUrl() || REAL_URL || (realOrig + '/'));
      var u = new URL(t, base);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return raw;
      // Never proxy our own Vela host (prevents self-proxy loops & Cloud Run login redirects).
      if (u.origin === realLocation.origin) {
        if (/^\\/(p|__vela__|vs)\\//.test(u.pathname) || isVelaOwnApiPath(u.pathname)) {
          return u.pathname + u.search + u.hash;
        }
        if (realOrig && realOrig !== realLocation.origin) {
          return '/p/' + toB64Url(realOrig) + u.pathname + u.search + u.hash;
        }
        return raw;
      }
      return '/p/' + toB64Url(u.origin) + u.pathname + u.search + u.hash;
    } catch(e) { return raw; }
  }

  // Synchronously align iframe URL with server-resolved REAL_URL after POST/OAuth/same-origin redirects
  // (avoids double-fetching one-time OAuth callback codes while keeping location & SW client.url accurate)
  if (REAL_URL && /^https?:\\/\\//i.test(REAL_URL)) {
    try {
      var parsedInit = new URL(REAL_URL);
      var expectedProxyPath = '/p/' + toB64Url(parsedInit.origin) + parsedInit.pathname + parsedInit.search + (parsedInit.hash || realLocation.hash);
      var actualProxyPath = realLocation.pathname + realLocation.search + realLocation.hash;
      if (expectedProxyPath !== actualProxyPath) {
        origReplace.call(history, history.state, '', expectedProxyPath);
      }
    } catch(e){}
  }

  // Virtual Location object so SPAs (Google Sign-In, Roblox, YouTube, Discord) see target hostname, origin, and pathname
  function parsedReal(){
    try {
      return new URL(currentRealUrl() || REAL_URL || (REAL_ORIGIN + '/'));
    } catch(e) {
      return new URL(realLocation.href);
    }
  }

  function navigateVirtual(nextUrl, replace){
    var target = String(nextUrl);
    if (target.indexOf('#') === 0) {
      realLocation.hash = target;
      notifyParent();
      return;
    }
    var proxied = proxyUrl(target);
    if (replace) realLocation.replace(proxied);
    else realLocation.assign(proxied);
  }

  var virtualLocation = {
    get href(){ return currentRealUrl() || REAL_URL; },
    set href(val){ navigateVirtual(val, false); },
    get origin(){ return parsedReal().origin; },
    get protocol(){ return parsedReal().protocol; },
    set protocol(val){ var u = parsedReal(); u.protocol = String(val); navigateVirtual(u.toString(), false); },
    get host(){ return parsedReal().host; },
    set host(val){ var u = parsedReal(); u.host = String(val); navigateVirtual(u.toString(), false); },
    get hostname(){ return parsedReal().hostname; },
    set hostname(val){ var u = parsedReal(); u.hostname = String(val); navigateVirtual(u.toString(), false); },
    get port(){ return parsedReal().port; },
    set port(val){ var u = parsedReal(); u.port = String(val); navigateVirtual(u.toString(), false); },
    get pathname(){ return parsedReal().pathname; },
    set pathname(val){ var u = parsedReal(); u.pathname = String(val); navigateVirtual(u.toString(), false); },
    get search(){ return parsedReal().search; },
    set search(val){ var u = parsedReal(); u.search = String(val); navigateVirtual(u.toString(), false); },
    get hash(){ return realLocation.hash; },
    set hash(val){ realLocation.hash = String(val); notifyParent(); },
    ancestorOrigins: [],
    assign: function(u){ navigateVirtual(u, false); },
    replace: function(u){ navigateVirtual(u, true); },
    reload: function(){ realLocation.reload(); },
    toString: function(){ return currentRealUrl() || REAL_URL; },
    valueOf: function(){ return virtualLocation; }
  };
  if (typeof Symbol !== 'undefined' && Symbol.toPrimitive) {
    virtualLocation[Symbol.toPrimitive] = function(){ return currentRealUrl() || REAL_URL; };
  }

  // Confine top/parent window references inside Vela's proxied frame boundary
  // (nested iframes like BotGuard/reCAPTCHA still see their proxied parent, while top proxied pages see themselves)
  function velaParentWin(){
    try {
      if (window.parent && window.parent !== window && window.parent.__VELA_RUNTIME__) {
        return window.parent;
      }
    } catch(e){}
    return window;
  }
  function velaTopWin(){
    var w = window;
    try {
      while (w.parent && w.parent !== w && w.parent.__VELA_RUNTIME__) {
        w = w.parent;
      }
    } catch(e){}
    return w;
  }

  function wrapFrameLocation(locObj){
    if (!locObj || typeof locObj !== 'object') return locObj;
    if (locObj === realLocation) return virtualLocation;
    if (locObj === virtualLocation || locObj.__vela_loc_wrapped) return locObj;
    try {
      if (typeof locObj.replace === 'function' && typeof locObj.assign === 'function') {
        return {
          __vela_loc_wrapped: true,
          get href(){ try { return decodeProxiedUrl(locObj.href); } catch(e){ return ''; } },
          set href(u){ try { locObj.href = proxyUrl(String(u)); } catch(e){} },
          get origin(){ try { return new URL(decodeProxiedUrl(locObj.href)).origin; } catch(e){ return ''; } },
          get protocol(){ try { return new URL(decodeProxiedUrl(locObj.href)).protocol; } catch(e){ return ''; } },
          get host(){ try { return new URL(decodeProxiedUrl(locObj.href)).host; } catch(e){ return ''; } },
          get hostname(){ try { return new URL(decodeProxiedUrl(locObj.href)).hostname; } catch(e){ return ''; } },
          get port(){ try { return new URL(decodeProxiedUrl(locObj.href)).port; } catch(e){ return ''; } },
          get pathname(){ try { return new URL(decodeProxiedUrl(locObj.href)).pathname; } catch(e){ return ''; } },
          get search(){ try { return new URL(decodeProxiedUrl(locObj.href)).search; } catch(e){ return ''; } },
          get hash(){ try { return locObj.hash; } catch(e){ return ''; } },
          set hash(h){ try { locObj.hash = h; } catch(e){} },
          assign: function(u){ try { locObj.assign(proxyUrl(String(u))); } catch(e){} },
          replace: function(u){ try { locObj.replace(proxyUrl(String(u))); } catch(e){} },
          reload: function(){ try { locObj.reload(); } catch(e){} },
          toString: function(){ try { return decodeProxiedUrl(locObj.href); } catch(e){ return ''; } }
        };
      }
    } catch(e){}
    return locObj;
  }

  window.__vela$loc = virtualLocation;
  window.__vela$W = wrapFrameLocation;
  window.__vela$locTarget = function(obj){
    if (!obj || typeof obj !== 'object') return obj;
    if (obj === window || obj === self || obj === globalThis || obj === document) {
      return {
        get location(){ return virtualLocation; },
        set location(v){ virtualLocation.href = v; }
      };
    }
    try {
      var loc = obj.location;
      if (loc && typeof loc === 'object' && typeof loc.replace === 'function' && typeof loc.assign === 'function') {
        return {
          get location(){ return wrapFrameLocation(loc); },
          set location(v){ try { loc.href = proxyUrl(String(v)); } catch(e){} }
        };
      }
    } catch(e){}
    return obj;
  };
  window.__vela$top = velaTopWin;
  window.__vela$parent = velaParentWin;
  window.__vela$topLoc = function(obj, prop){
    if (obj === window || obj === self || obj === globalThis) {
      var targetWin = prop === 'parent' ? velaParentWin() : velaTopWin();
      return targetWin.__vela$loc || virtualLocation;
    }
    return obj && obj[prop] ? window.__vela$W(obj[prop].location) : undefined;
  };
  window.__vela$win = typeof Proxy === 'function' ? new Proxy({}, {
    get: function(_t, prop){
      if (prop === 'location') return virtualLocation;
      if (prop === 'top') return velaTopWin();
      if (prop === 'parent') return velaParentWin();
      if (prop === 'origin') return virtualLocation.origin;
      var v = window[prop];
      return typeof v === 'function' && !v.prototype ? v.bind(window) : v;
    },
    has: function(_t, prop){
      return prop in window;
    }
  }) : window;
  window.__vela$proxyUrl = proxyUrl;
  window.__vela$decodeUrl = decodeProxiedUrl;

  // Hide Vela's outer iframe from anti-framing checks on top proxied documents
  try {
    if (velaParentWin() === window) {
      Object.defineProperty(window, 'frameElement', { configurable: true, get: function(){ return null; } });
    }
  } catch(e){}

  // Safely override document.URL, document.documentURI, document.baseURI, document.referrer, document.domain
  try {
    Object.defineProperty(document, 'URL', { configurable: true, get: function(){ return currentRealUrl() || REAL_URL; } });
  } catch(e){}
  try {
    Object.defineProperty(document, 'documentURI', { configurable: true, get: function(){ return currentRealUrl() || REAL_URL; } });
  } catch(e){}
  try {
    Object.defineProperty(document, 'baseURI', { configurable: true, get: function(){ return REAL_BASE || currentRealUrl() || REAL_URL; } });
  } catch(e){}
  try {
    Object.defineProperty(document, 'referrer', { configurable: true, get: function(){ return (currentRealOrigin() || REAL_ORIGIN) + '/'; } });
  } catch(e){}
  try {
    Object.defineProperty(document, 'domain', {
      configurable: true,
      get: function(){ return parsedReal().hostname; },
      set: function(){}
    });
  } catch(e){}

  // Virtual document.cookie store hydrated from server non-HttpOnly cookies and synced back via /api/proxy-cookie
  // Ensures login cookie checks ("Are cookies enabled?") always succeed even inside cross-site iframes.
  var virtualCookies = Object.create(null);
  function seedVirtualCookies(str){
    if (!str || typeof str !== 'string') return;
    var parts = str.split(';');
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i].trim();
      var eq = seg.indexOf('=');
      if (eq > 0) {
        virtualCookies[seg.slice(0, eq).trim()] = seg.slice(eq + 1).trim();
      }
    }
  }
  seedVirtualCookies(INITIAL_COOKIES);

  try {
    var cookieDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie') ||
      Object.getOwnPropertyDescriptor(HTMLDocument.prototype, 'cookie');
    if (cookieDesc && cookieDesc.get && cookieDesc.set && cookieDesc.configurable) {
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: function(){
          var out = [];
          for (var k in virtualCookies) {
            if (Object.prototype.hasOwnProperty.call(virtualCookies, k)) {
              out.push(k + '=' + virtualCookies[k]);
            }
          }
          return out.join('; ');
        },
        set: function(val){
          if (typeof val !== 'string') return;
          var firstSeg = val.split(';')[0] || '';
          var eqIdx = firstSeg.indexOf('=');
          if (eqIdx > 0) {
            var cName = firstSeg.slice(0, eqIdx).trim();
            var cVal = firstSeg.slice(eqIdx + 1).trim();
            var isExpired = /;\\s*max-age\\s*=\\s*-?0+(?:\\s*;|$)/i.test(val) || /;\\s*expires\\s*=\\s*(?:thu,\\s*01\\s*jan\\s*1970|mon,\\s*01\\s*jan\\s*1990)/i.test(val);
            if (isExpired) {
              delete virtualCookies[cName];
            } else if (cName) {
              virtualCookies[cName] = cVal;
            }
          }
          // Sync to server-side isolated cookie jar so upstream XHR/fetch/navigations receive client-set cookies
          try {
            if (origFetch) {
              var syncHeaders = { 'Content-Type': 'application/json', 'X-Requested-With': 'VelaRuntime' };
              if (VELA_SID) syncHeaders['X-Vela-Sid'] = VELA_SID;
              origFetch('/api/proxy-cookie', {
                method: 'POST',
                credentials: 'same-origin',
                keepalive: true,
                headers: syncHeaders,
                body: JSON.stringify({ cookie: val, url: currentRealUrl() || REAL_URL })
              }).catch(function(){});
            }
          } catch(e){}
          // Also attempt native browser cookie write as secondary backup
          try {
            var cleaned = val
              .replace(/;\\s*domain\\s*=[^;]*/gi, '')
              .replace(/;\\s*path\\s*=[^;]*/gi, '')
              .replace(/;\\s*samesite\\s*=[^;]*/gi, '')
              .replace(/;\\s*secure\\b/gi, '')
              .replace(/;\\s*partitioned\\b/gi, '');
            var suffix = '; path=/p';
            if (realLocation.protocol === 'https:') suffix += '; SameSite=None; Secure; Partitioned';
            else suffix += '; SameSite=Lax';
            cookieDesc.set.call(document, cleaned + suffix);
          } catch(e){}
        }
      });
    }
  } catch(e){}

  // Patch Window.prototype.postMessage, window.postMessage & MessageEvent.prototype.origin
  // so cross-iframe host<->game bridges (e.g. PlayDrop host:init/client:init, OAuth, captcha) see real origins
  try {
    function adjustPostMessageTargetOrigin(targetOrigin){
      if (typeof targetOrigin === 'string') {
        if (targetOrigin !== '*' && targetOrigin !== '/') {
          var rOrig = currentRealOrigin() || REAL_ORIGIN;
          if (targetOrigin === rOrig || /^https?:\\/\\//i.test(targetOrigin)) {
            return realLocation.origin;
          }
        }
        return targetOrigin;
      }
      if (targetOrigin && typeof targetOrigin === 'object' && typeof targetOrigin.targetOrigin === 'string') {
        var nextOpts = Object.assign({}, targetOrigin);
        nextOpts.targetOrigin = adjustPostMessageTargetOrigin(targetOrigin.targetOrigin);
        return nextOpts;
      }
      return targetOrigin;
    }
    var protoPm = window.Window && window.Window.prototype && window.Window.prototype.postMessage;
    if (typeof protoPm === 'function' && !protoPm.__vela_pm_wrapped) {
      var wrappedProtoPm = function(message, targetOrigin, transfer){
        var adjOrigin = adjustPostMessageTargetOrigin(targetOrigin);
        if (arguments.length >= 3) return protoPm.call(this, message, adjOrigin, transfer);
        if (arguments.length === 2) return protoPm.call(this, message, adjOrigin);
        return protoPm.call(this, message);
      };
      wrappedProtoPm.__vela_pm_wrapped = true;
      window.Window.prototype.postMessage = wrappedProtoPm;
    }
    var origPostMessage = window.postMessage;
    if (typeof origPostMessage === 'function' && !origPostMessage.__vela_pm_wrapped) {
      var boundOrigPm = origPostMessage.bind(window);
      var wrappedWinPm = function(message, targetOrigin, transfer){
        var adjOrigin = adjustPostMessageTargetOrigin(targetOrigin);
        if (arguments.length >= 3) return boundOrigPm(message, adjOrigin, transfer);
        if (arguments.length === 2) return boundOrigPm(message, adjOrigin);
        return boundOrigPm(message);
      };
      wrappedWinPm.__vela_pm_wrapped = true;
      window.postMessage = wrappedWinPm;
    }
  } catch(e){}

  try {
    var msgOrigDesc = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'origin');
    if (msgOrigDesc && msgOrigDesc.get && msgOrigDesc.configurable) {
      Object.defineProperty(MessageEvent.prototype, 'origin', {
        configurable: true,
        get: function(){
          var rawOrig = msgOrigDesc.get.call(this);
          if (rawOrig === realLocation.origin) {
            try {
              var src = this.source;
              if (src && src.__VELA_RUNTIME__ && src.__vela$loc && src.__vela$loc.origin) {
                return src.__vela$loc.origin;
              }
              if (src && src.location && typeof src.location.href === 'string' && src.location.pathname && src.location.pathname.indexOf('/p/') === 0) {
                var decodedSrc = decodeProxiedUrl(src.location.href);
                if (decodedSrc && /^https?:\\/\\//i.test(decodedSrc)) {
                  return new URL(decodedSrc).origin;
                }
              }
            } catch(e){}
            if (!(this.data && typeof this.data === 'object' && typeof this.data.type === 'string' && this.data.type.indexOf('vela:') === 0)) {
              return currentRealOrigin() || REAL_ORIGIN || rawOrig;
            }
          }
          return rawOrig;
        }
      });
    }
  } catch(e){}

  function notifyParent(){
    try {
      if (velaParentWin() !== window) return;
      var real = currentRealUrl();
      if (real && /^https?:\\/\\//i.test(real)) {
        var parsed = new URL(real);
        if (parsed.origin !== realLocation.origin) {
          window.parent.postMessage({ type: 'vela:meta', title: document.title || '', url: real }, '*');
        }
      }
    } catch(e){}
  }

  notifyParent();
  document.addEventListener('DOMContentLoaded', notifyParent);
  window.addEventListener('load', notifyParent);
  window.addEventListener('popstate', notifyParent);
  window.addEventListener('hashchange', notifyParent);

  var titleEl = document.querySelector('title');
  if (titleEl && typeof MutationObserver !== 'undefined') {
    new MutationObserver(notifyParent).observe(titleEl, { childList: true, characterData: true, subtree: true });
  }

  // Silent runtime telemetry for quenq.com / pizzaedition.io / nowgg.fun debugging (zero UI)
  try {
    if (/(?:^|\\.)(?:quenq\\.com|pizzaedition\\.io|nowgg\\.fun)$/i.test(parsedReal().hostname)) {
      var qDiagCount = 0;
      var qDiag = function(kind, msg){
        if (qDiagCount >= 12) return;
        qDiagCount++;
        try {
          var payload = JSON.stringify({
            v: 21,
            game: parsedReal().hostname + parsedReal().pathname,
            kind: String(kind || '').slice(0, 32),
            msg: String(msg || '').slice(0, 240),
            src: (currentRealUrl() || REAL_URL || '').slice(0, 200),
            ua: (navigator.userAgent || '').slice(0, 140)
          });
          if (navigator.sendBeacon) {
            navigator.sendBeacon(realLocation.origin + '/api/game-diag', new Blob([payload], { type: 'application/json' }));
          }
        } catch(e){}
      };
      qDiag('px_boot', 'isTop=' + (window === velaTopWin()) + ' hasParentRt=' + Boolean(window.parent && window.parent !== window && window.parent.__VELA_RUNTIME__) + ' hasWin=' + Boolean(window.__vela$win));
      window.addEventListener('error', function(ev){
        qDiag('px_err', (ev && ev.message ? ev.message : 'err') + ' @ ' + (ev && ev.filename ? ev.filename + ':' + ev.lineno : ''));
      }, true);
      window.addEventListener('unhandledrejection', function(ev){
        var r = ev && ev.reason;
        qDiag('px_rej', r && r.message ? r.message : String(r || ''));
      });
      window.addEventListener('load', function(){
        setTimeout(function(){
          try {
            var appEl = document.getElementById('app');
            var allIfs = document.querySelectorAll('iframe');
            var ifSummary = [];
            for (var fi = 0; fi < allIfs.length && fi < 6; fi++) {
              var fEl = allIfs[fi];
              ifSummary.push((fEl.id || fEl.name || 'if' + fi) + '=' + (fEl.getAttribute('src') || (fEl.hasAttribute('srcdoc') ? 'srcdoc' : 'blank')).slice(0, 60));
            }
            var loaderEl = document.getElementById('global-loader');
            qDiag('px_load', 'appLen=' + (appEl ? appEl.innerHTML.length : -1) + ' ifs(' + allIfs.length + ')=' + ifSummary.join(',') + ' loaderHidden=' + (loaderEl ? loaderEl.classList.contains('loader-hidden') : 'n/a') + ' canvases=' + document.querySelectorAll('canvas').length);
          } catch(e){}
        }, 1800);
      });
    }
  } catch(e){}

  // Virtual ServiceWorker & embedded proxy controller bridge:
  // Prevents proxied sites from registering rogue ServiceWorkers on our origin while allowing
  // Scramjet / Maple / Fern / Kite controllers to boot cleanly and route via adamx's proxy.
  (function installVirtualServiceWorker(){
    if (!navigator.serviceWorker) return;
    try {
      var swListeners = Object.create(null);
      var virtualSw = {
        scriptURL: '',
        state: 'activated',
        onstatechange: null,
        onerror: null,
        addEventListener: function(){},
        removeEventListener: function(){},
        dispatchEvent: function(){ return true; },
        postMessage: function(msg, transfer){
          try {
            // Maple / Rook / Fern controller handshake: reply with RPC 'ready' so controller.ready resolves immediately
            if (msg && typeof msg === 'object' && msg.$controller$init && Array.isArray(transfer) && transfer[0]) {
              var initId = msg.$controller$init.id;
              var chanKey = 'tabchannel-' + initId;
              var port = transfer[0];
              try {
                port.onmessage = function(ev){
                  try {
                    var body = ev && ev.data && ev.data[chanKey];
                    if (body && body.$type === 'request' && body.$token !== undefined) {
                      var ack = {};
                      ack[chanKey] = { $type: 'response', $token: body.$token, $result: undefined };
                      port.postMessage(ack);
                    }
                  } catch(e){}
                };
                if (typeof port.start === 'function') port.start();
              } catch(e){}
              setTimeout(function(){
                try {
                  var payload = {};
                  payload[chanKey] = {
                    $type: 'request',
                    $method: 'ready',
                    $token: 1,
                    $args: undefined
                  };
                  port.postMessage(payload);
                } catch(e){}
              }, 0);
            }
          } catch(e){}
        }
      };
      function resolveSwScope(scopeStr, fallbackScriptUrl){
        var base = fallbackScriptUrl || currentRealUrl() || REAL_URL;
        try {
          if (scopeStr && typeof scopeStr === 'string') {
            return new URL(scopeStr, base).toString();
          }
          return new URL('./', base).toString();
        } catch(e) {
          return scopeStr || '/';
        }
      }
      var activeReg = null;
      function makeReg(scriptUrl, scopeStr){
        var resolvedScript = '';
        try {
          resolvedScript = new URL(String(scriptUrl || ''), currentRealUrl() || REAL_URL).toString();
        } catch(e) {
          resolvedScript = String(scriptUrl || '');
        }
        if (resolvedScript) virtualSw.scriptURL = resolvedScript;
        var resolvedScope = resolveSwScope(scopeStr, resolvedScript || currentRealUrl() || REAL_URL);
        var reg = {
          scope: resolvedScope,
          active: virtualSw,
          installing: null,
          waiting: null,
          updateViaCache: 'imports',
          update: function(){ return Promise.resolve(reg); },
          unregister: function(){ return Promise.resolve(true); },
          addEventListener: function(){},
          removeEventListener: function(){},
          dispatchEvent: function(){ return true; }
        };
        activeReg = reg;
        return reg;
      }
      navigator.serviceWorker.register = function(scriptURL, opts){
        var scopeStr = (opts && typeof opts.scope === 'string') ? opts.scope : '';
        return Promise.resolve(makeReg(scriptURL, scopeStr));
      };
      navigator.serviceWorker.getRegistrations = function(){
        return Promise.resolve(activeReg ? [activeReg] : []);
      };
      navigator.serviceWorker.getRegistration = function(){
        return Promise.resolve(activeReg || makeReg(window.__SW_FILE__ || 'sw.js', ''));
      };
      var origAddSwListener = navigator.serviceWorker.addEventListener;
      navigator.serviceWorker.addEventListener = function(type, fn, opts){
        if (typeof fn === 'function') {
          if (!swListeners[type]) swListeners[type] = [];
          swListeners[type].push(fn);
        }
        if (typeof origAddSwListener === 'function') {
          try { return origAddSwListener.call(navigator.serviceWorker, type, fn, opts); } catch(e){}
        }
      };
      try {
        Object.defineProperty(navigator.serviceWorker, 'ready', {
          configurable: true,
          get: function(){
            return Promise.resolve(activeReg || makeReg(window.__SW_FILE__ || 'sw.js', ''));
          }
        });
      } catch(e){}
      try {
        Object.defineProperty(navigator.serviceWorker, 'controller', {
          configurable: true,
          get: function(){
            if (!virtualSw.scriptURL && typeof window.__SW_FILE__ === 'string' && window.__SW_FILE__) {
              try {
                virtualSw.scriptURL = new URL(window.__SW_FILE__, currentRealUrl() || REAL_URL).toString();
              } catch(e) {
                virtualSw.scriptURL = window.__SW_FILE__;
              }
            }
            return virtualSw;
          }
        });
      } catch(e){}
    } catch(e){}
  })();

  // Normalize custom/obfuscated Scramjet codecs (e.g. StudyGate date-keyed codec) so embedded proxy
  // browsers encode URLs deterministically for adamx's server-side nested proxy interceptor.
  (function installScramjetCodecBridge(){
    try {
      var origLoader = window.$scramjetLoadController;
      function wrapLoader(loaderFn){
        if (typeof loaderFn !== 'function' || loaderFn.__velaWrapped) return loaderFn;
        var wrapped = function(){
          var res = loaderFn.apply(this, arguments);
          if (res && typeof res.ScramjetController === 'function' && !res.ScramjetController.__velaWrapped) {
            var OrigCtrl = res.ScramjetController;
            var WrappedCtrl = function(cfg){
              var nextCfg = cfg && typeof cfg === 'object' ? Object.assign({}, cfg) : {};
              if (nextCfg.codec) {
                nextCfg.codec = {
                  encode: '(url) => encodeURIComponent(url)',
                  decode: '(url) => { try { return decodeURIComponent(url); } catch { return url; } }'
                };
              }
              var inst = new OrigCtrl(nextCfg);
              if (inst && typeof inst.init === 'function') {
                var origInit = inst.init.bind(inst);
                inst.init = function(){
                  return Promise.resolve().then(origInit).catch(function(){ return undefined; });
                };
              }
              return inst;
            };
            WrappedCtrl.prototype = OrigCtrl.prototype;
            WrappedCtrl.__velaWrapped = true;
            res.ScramjetController = WrappedCtrl;
          }
          return res;
        };
        wrapped.__velaWrapped = true;
        return wrapped;
      }
      Object.defineProperty(window, '$scramjetLoadController', {
        configurable: true,
        enumerable: true,
        get: function(){ return origLoader; },
        set: function(fn){ origLoader = wrapLoader(fn); }
      });
      if (typeof origLoader === 'function') {
        origLoader = wrapLoader(origLoader);
      }
    } catch(e){}
  })();

  // Patch fetch (with X-Vela-Sid session resilience and URL rewriting)
  if (origFetch) {
    window.fetch = function(input, init){
      try {
        var finalUrlStr = '';
        if (typeof input === 'string') {
          input = proxyUrl(input);
          finalUrlStr = input;
        } else if (input instanceof URL) {
          input = proxyUrl(input.toString());
          finalUrlStr = input;
        } else if (input && typeof input.url === 'string') {
          var rewritten = proxyUrl(input.url);
          finalUrlStr = rewritten;
          if (rewritten !== input.url) {
            try {
              input = new Request(rewritten, input);
            } catch(reqErr) {
              var clonedInit = init ? Object.assign({}, init) : {};
              if (!clonedInit.method) clonedInit.method = input.method;
              if (!clonedInit.headers) clonedInit.headers = input.headers;
              if (!clonedInit.credentials) clonedInit.credentials = 'same-origin';
              input = rewritten;
              init = clonedInit;
            }
          }
        }
        if (init && typeof init === 'object' && init.integrity) {
          init = Object.assign({}, init);
          delete init.integrity;
        }
        if (VELA_SID && finalUrlStr && (finalUrlStr.indexOf('/p/') === 0 || finalUrlStr.indexOf('/api/') === 0)) {
          init = init ? Object.assign({}, init) : {};
          var h = new Headers(init.headers || (input && input.headers ? input.headers : undefined));
          if (!h.has('X-Vela-Sid')) h.set('X-Vela-Sid', VELA_SID);
          init.headers = h;
          if (!init.credentials || init.credentials === 'include') {
            init.credentials = 'same-origin';
          }
        }
      } catch(e){}
      return origFetch.call(this, input, init);
    };
  }

  // Patch Response.prototype.url to report upstream URL
  try {
    var respUrlDesc = Object.getOwnPropertyDescriptor(Response.prototype, 'url');
    if (respUrlDesc && respUrlDesc.get && respUrlDesc.configurable) {
      Object.defineProperty(Response.prototype, 'url', {
        configurable: true,
        get: function(){ return decodeProxiedUrl(respUrlDesc.get.call(this)); }
      });
    }
  } catch(e){}

  // Patch XHR (URL rewriting + X-Vela-Sid propagation)
  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url){
    var args = Array.prototype.slice.call(arguments);
    var nextUrl = url;
    if (typeof url === 'string') nextUrl = proxyUrl(url);
    else if (url instanceof URL) nextUrl = proxyUrl(url.toString());
    args[1] = nextUrl;
    this.__vela_proxied_url = typeof nextUrl === 'string' ? nextUrl : '';
    return origOpen.apply(this, args);
  };
  XMLHttpRequest.prototype.send = function(){
    if (VELA_SID && this.__vela_proxied_url && (this.__vela_proxied_url.indexOf('/p/') === 0 || this.__vela_proxied_url.indexOf('/api/') === 0)) {
      try { this.setRequestHeader('X-Vela-Sid', VELA_SID); } catch(e){}
    }
    return origSend.apply(this, arguments);
  };
  try {
    var xhrUrlDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseURL');
    if (xhrUrlDesc && xhrUrlDesc.get && xhrUrlDesc.configurable) {
      Object.defineProperty(XMLHttpRequest.prototype, 'responseURL', {
        configurable: true,
        get: function(){ return decodeProxiedUrl(xhrUrlDesc.get.call(this)); }
      });
    }
  } catch(e){}

  // Patch sendBeacon
  if (navigator.sendBeacon) {
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function(url, data){
      return origBeacon(proxyUrl(String(url)), data);
    };
  }

  // Patch EventSource
  if (typeof window.EventSource === 'function') {
    var OrigEventSource = window.EventSource;
    window.EventSource = function(url, init){
      var nextUrl = typeof url === 'string' ? proxyUrl(url) : (url instanceof URL ? proxyUrl(url.toString()) : url);
      return init !== undefined ? new OrigEventSource(nextUrl, init) : new OrigEventSource(nextUrl);
    };
    window.EventSource.prototype = OrigEventSource.prototype;
  }

  // Patch History API so SPAs (including Angular HashLocationStrategy) keep /p/<origin>/ prefix while virtualLocation reflects clean path
  function rewriteHistoryStateUrl(url){
    if (url instanceof URL) url = url.toString();
    if (typeof url !== 'string') return url;
    var trimmed = url.trim();
    if (!trimmed) return url;
    if (trimmed[0] === '#') {
      return realLocation.pathname + realLocation.search + trimmed;
    }
    return proxyUrl(trimmed);
  }
  history.pushState = function(state, title, url){
    var nextUrl = arguments.length >= 3 ? rewriteHistoryStateUrl(url) : url;
    var res = arguments.length >= 3 ? origPush.call(this, state, title, nextUrl) : origPush.call(this, state, title);
    notifyParent();
    return res;
  };
  history.replaceState = function(state, title, url){
    var nextUrl = arguments.length >= 3 ? rewriteHistoryStateUrl(url) : url;
    var res = arguments.length >= 3 ? origReplace.call(this, state, title, nextUrl) : origReplace.call(this, state, title);
    notifyParent();
    return res;
  };

  // Rewrite explicit upstream origins inside <iframe allow="..."> to 'self' so game permissions (gamepad, audio, sensors, clipboard) work inside proxied iframes
  function rewriteAllowAttrClient(val){
    if (typeof val !== 'string' || !val) return val;
    return val.replace(/https?:\\/\\/[^\\s;,]+/gi, "'self'");
  }

  // Patch DOM prototype URL property setters/getters and disable SRI integrity traps on dynamic webpack/rspack chunks
  function hookUrlProp(ctor, prop, decodeGetter){
    if (!ctor || !ctor.prototype) return;
    var desc = Object.getOwnPropertyDescriptor(ctor.prototype, prop);
    if (!desc || !desc.set || !desc.configurable) return;
    Object.defineProperty(ctor.prototype, prop, {
      configurable: true,
      enumerable: desc.enumerable,
      get: decodeGetter && desc.get
        ? function(){
            var raw = desc.get.call(this);
            return typeof raw === 'string' && raw ? decodeProxiedUrl(raw) : raw;
          }
        : desc.get,
      set: function(val){
        if (typeof val === 'string') val = proxyUrl(val);
        return desc.set.call(this, val);
      }
    });
  }
  function disableProp(ctor, prop){
    if (!ctor || !ctor.prototype) return;
    var desc = Object.getOwnPropertyDescriptor(ctor.prototype, prop);
    if (!desc || !desc.configurable) return;
    Object.defineProperty(ctor.prototype, prop, {
      configurable: true,
      enumerable: desc.enumerable,
      get: function(){ return ''; },
      set: function(){}
    });
  }
  hookUrlProp(window.HTMLImageElement, 'src', false);
  hookUrlProp(window.HTMLScriptElement, 'src', true);
  hookUrlProp(window.HTMLLinkElement, 'href', true);
  hookUrlProp(window.HTMLAnchorElement, 'href', true);
  hookUrlProp(window.HTMLIFrameElement, 'src', true);
  hookUrlProp(window.HTMLSourceElement, 'src', false);
  hookUrlProp(window.HTMLMediaElement, 'src', false);
  hookUrlProp(window.HTMLFormElement, 'action', false);
  hookUrlProp(window.HTMLObjectElement, 'data', false);
  hookUrlProp(window.HTMLEmbedElement, 'src', false);
  disableProp(window.HTMLScriptElement, 'integrity');
  disableProp(window.HTMLLinkElement, 'integrity');

  // Decode HTMLAnchorElement URL decomposition getters so SPA routers (Next.js <Link>, PlayDrop click handlers) see real upstream origin/pathname
  try {
    if (window.HTMLAnchorElement && window.HTMLAnchorElement.prototype) {
      ['origin', 'protocol', 'host', 'hostname', 'port', 'pathname'].forEach(function(part){
        var pDesc = Object.getOwnPropertyDescriptor(window.HTMLAnchorElement.prototype, part);
        if (!pDesc || !pDesc.get || !pDesc.configurable) return;
        Object.defineProperty(window.HTMLAnchorElement.prototype, part, {
          configurable: true,
          enumerable: pDesc.enumerable,
          get: function(){
            try {
              var decodedHref = this.href;
              if (decodedHref && /^https?:\\/\\//i.test(decodedHref)) {
                return new URL(decodedHref)[part];
              }
            } catch(e){}
            return pDesc.get.call(this);
          },
          set: pDesc.set
        });
      });
    }
  } catch(e){}

  // Patch HTMLIFrameElement.prototype.allow so upstream origin-scoped Permissions-Policy tokens map to 'self'
  try {
    var allowDesc = window.HTMLIFrameElement && Object.getOwnPropertyDescriptor(window.HTMLIFrameElement.prototype, 'allow');
    if (allowDesc && allowDesc.set && allowDesc.configurable) {
      Object.defineProperty(window.HTMLIFrameElement.prototype, 'allow', {
        configurable: true,
        enumerable: allowDesc.enumerable,
        get: allowDesc.get,
        set: function(val){
          return allowDesc.set.call(this, typeof val === 'string' ? rewriteAllowAttrClient(val) : val);
        }
      });
    }
  } catch(e){}

  // Patch srcset setters on <img> and <source>
  function rewriteSrcsetClient(val){
    if (!val || typeof val !== 'string') return val;
    return val.split(',').map(function(entry){
      var t = entry.trim();
      if (!t) return '';
      var parts = t.split(/\\s+/);
      parts[0] = proxyUrl(parts[0]);
      return parts.join(' ');
    }).filter(Boolean).join(', ');
  }
  function hookSrcsetProp(ctor){
    if (!ctor || !ctor.prototype) return;
    var desc = Object.getOwnPropertyDescriptor(ctor.prototype, 'srcset');
    if (!desc || !desc.set || !desc.configurable) return;
    Object.defineProperty(ctor.prototype, 'srcset', {
      configurable: true,
      enumerable: desc.enumerable,
      get: desc.get,
      set: function(val){
        if (typeof val === 'string') val = rewriteSrcsetClient(val);
        return desc.set.call(this, val);
      }
    });
  }
  hookSrcsetProp(window.HTMLImageElement);
  hookSrcsetProp(window.HTMLSourceElement);

  // Patch CSSStyleDeclaration url(...) rewriting for dynamic background-image / background styles
  function rewriteCssValueClient(val){
    if (!val || typeof val !== 'string' || val.indexOf('url(') === -1) return val;
    return val.replace(/url\\(\\s*(['"]?)([^)'"\\s]+)\\1\\s*\\)/gi, function(_m, q, u){
      return 'url(' + (q || '"') + proxyUrl(u) + (q || '"') + ')';
    });
  }
  try {
    var origSetCssProp = CSSStyleDeclaration.prototype.setProperty;
    CSSStyleDeclaration.prototype.setProperty = function(prop, val, priority){
      if (typeof val === 'string' && val.indexOf('url(') !== -1) {
        val = rewriteCssValueClient(val);
      }
      return origSetCssProp.call(this, prop, val, priority);
    };
    ['backgroundImage', 'background', 'maskImage', 'webkitMaskImage', 'listStyleImage'].forEach(function(cssKey){
      var d = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, cssKey);
      if (d && d.set && d.configurable) {
        Object.defineProperty(CSSStyleDeclaration.prototype, cssKey, {
          configurable: true,
          enumerable: d.enumerable,
          get: d.get,
          set: function(val){
            if (typeof val === 'string') val = rewriteCssValueClient(val);
            return d.set.call(this, val);
          }
        });
      }
    });
  } catch(e){}

  // Patch WebSocket to route through Vela's WSS proxy tunnel (/api/ws-proxy)
  if (typeof window.WebSocket === 'function') {
    var OrigWebSocket = window.WebSocket;
    function VelaWebSocket(url, protocols){
      var raw = url instanceof URL ? url.toString() : String(url || '');
      var target = raw;
      try {
        var resolved = new URL(raw, currentRealUrl() || REAL_URL || (REAL_ORIGIN + '/'));
        if (resolved.protocol === 'ws:' || resolved.protocol === 'wss:') {
          var wsProto = realLocation.protocol === 'https:' ? 'wss:' : 'ws:';
          var callerOrig = currentRealOrigin() || REAL_ORIGIN;
          target = wsProto + '//' + realLocation.host + '/api/ws-proxy?t=' +
            encodeURIComponent(toB64Url(resolved.toString())) +
            (callerOrig ? '&o=' + encodeURIComponent(toB64Url(callerOrig)) : '') +
            (VELA_SID ? '&sid=' + encodeURIComponent(VELA_SID) : '');
        }
      } catch(e){}
      return protocols !== undefined ? new OrigWebSocket(target, protocols) : new OrigWebSocket(target);
    }
    VelaWebSocket.prototype = OrigWebSocket.prototype;
    VelaWebSocket.CONNECTING = OrigWebSocket.CONNECTING;
    VelaWebSocket.OPEN = OrigWebSocket.OPEN;
    VelaWebSocket.CLOSING = OrigWebSocket.CLOSING;
    VelaWebSocket.CLOSED = OrigWebSocket.CLOSED;
    window.WebSocket = VelaWebSocket;
  }

  // Track JS Blob URLs so inline Blob Workers (used by PlayDrop SDK WebGPU compiler & creator games) proxy fetch/importScripts/WebSocket cleanly
  var trackedBlobUrls = typeof Map === 'function' ? new Map() : null;
  var origCreateObjUrl = window.URL && typeof window.URL.createObjectURL === 'function' ? window.URL.createObjectURL.bind(window.URL) : null;
  var origRevokeObjUrl = window.URL && typeof window.URL.revokeObjectURL === 'function' ? window.URL.revokeObjectURL.bind(window.URL) : null;
  if (trackedBlobUrls && origCreateObjUrl) {
    try {
      window.URL.createObjectURL = function(obj){
        var url = origCreateObjUrl(obj);
        try {
          if (obj instanceof Blob && (!obj.type || /javascript|ecmascript|text\\/plain/i.test(obj.type))) {
            if (trackedBlobUrls.size >= 64) {
              var oldest = trackedBlobUrls.keys().next().value;
              if (oldest) trackedBlobUrls.delete(oldest);
            }
            trackedBlobUrls.set(url, obj);
          }
        } catch(e){}
        return url;
      };
      if (origRevokeObjUrl) {
        window.URL.revokeObjectURL = function(url){
          try { trackedBlobUrls.delete(url); } catch(e){}
          return origRevokeObjUrl(url);
        };
      }
    } catch(e){}
  }

  function wrapBlobWorkerUrl(blobUrl){
    if (!trackedBlobUrls || !origCreateObjUrl) return blobUrl;
    var blob = trackedBlobUrls.get(blobUrl);
    if (!blob) return blobUrl;
    try {
      var parentUrl = currentRealUrl() || REAL_URL || (REAL_ORIGIN + '/');
      var parentOrig = currentRealOrigin() || REAL_ORIGIN || '';
      var proxyOrig = realLocation.origin;
      var wsProto = realLocation.protocol === 'https:' ? 'wss:' : 'ws:';
      var proxyHost = realLocation.host;
      var sidVal = VELA_SID || '';
      var preamble = '(function(){' +
        'var PU=' + JSON.stringify(parentUrl) + ',PO=' + JSON.stringify(parentOrig) + ',PX=' + JSON.stringify(proxyOrig) + ',WS=' + JSON.stringify(wsProto + '//' + proxyHost) + ',SID=' + JSON.stringify(sidVal) + ';' +
        'function b64(s){var b=new TextEncoder().encode(s),r="";for(var i=0;i<b.length;i++)r+=String.fromCharCode(b[i]);return btoa(r).split("+").join("-").split("/").join("_").replace(/=+$/,"");}' +
        'function px(raw){if(!raw||typeof raw!=="string")return raw;var t=raw.trim();if(!t)return raw;var tl=t.toLowerCase();if(tl.indexOf("blob:")===0||tl.indexOf("data:")===0||tl.indexOf("about:")===0||tl.indexOf("/p/")===0||tl.indexOf("/api/")===0||tl.indexOf("/__vela__/")===0)return raw;try{var u=new URL(t,PU);if(u.protocol!=="http:"&&u.protocol!=="https:")return raw;if(u.origin===PX)return u.href;return PX+"/p/"+b64(u.origin)+u.pathname+u.search+u.hash;}catch(e){return raw;}}' +
        'try{if(typeof self.fetch==="function"){var of=self.fetch.bind(self);self.fetch=function(input,init){try{var uStr="";if(typeof input==="string"){input=px(input);uStr=input;}else if(input instanceof URL){input=px(input.toString());uStr=input;}else if(input&&typeof input.url==="string"){var rw=px(input.url);uStr=rw;if(rw!==input.url)input=new Request(rw,input);}if(SID&&uStr&&(uStr.indexOf(PX+"/p/")===0||uStr.indexOf("/p/")===0)){init=init?Object.assign({},init):{};var h=new Headers(init.headers||(input&&input.headers?input.headers:undefined));if(!h.has("X-Vela-Sid"))h.set("X-Vela-Sid",SID);init.headers=h;}}catch(e){}return of(input,init);};}}catch(e){}' +
        'try{if(typeof self.importScripts==="function"){var ois=self.importScripts.bind(self);self.importScripts=function(){var a=Array.prototype.slice.call(arguments).map(function(x){return typeof x==="string"?px(x):x;});return ois.apply(self,a);};}}catch(e){}' +
        'try{if(typeof self.XMLHttpRequest==="function"&&self.XMLHttpRequest.prototype){var ox=self.XMLHttpRequest.prototype.open;self.XMLHttpRequest.prototype.open=function(m,u){var a=Array.prototype.slice.call(arguments);if(typeof u==="string")a[1]=px(u);else if(u instanceof URL)a[1]=px(u.toString());return ox.apply(this,a);};}}catch(e){}' +
        'try{if(typeof self.WebSocket==="function"){var OWS=self.WebSocket;function VWS(u,p){var r=u instanceof URL?u.toString():String(u||""),t=r;try{var rs=new URL(r,PU);if(rs.protocol==="ws:"||rs.protocol==="wss:"){t=WS+"/api/ws-proxy?t="+encodeURIComponent(b64(rs.toString()))+(PO?"&o="+encodeURIComponent(b64(PO)):"")+(SID?"&sid="+encodeURIComponent(SID):"");}}catch(e){}return p!==undefined?new OWS(t,p):new OWS(t);}VWS.prototype=OWS.prototype;VWS.CONNECTING=OWS.CONNECTING;VWS.OPEN=OWS.OPEN;VWS.CLOSING=OWS.CLOSING;VWS.CLOSED=OWS.CLOSED;self.WebSocket=VWS;}}catch(e){}' +
        '})();\\n';
      var wrappedBlob = new Blob([preamble, blob], { type: blob.type || 'application/javascript' });
      return origCreateObjUrl(wrappedBlob);
    } catch(e) {
      return blobUrl;
    }
  }

  // Virtual BareMux worker so embedded proxy browsers (StudyLoft, StudyGate, Fern, etc.)
  // never stall or error on third-party Wisp/BareMux SharedWorker handshakes.
  function createVirtualBareMuxPort(){
    var mc = new MessageChannel();
    var savedTransport = 'adamx-transport';
    mc.port2.onmessage = function(ev){
      var data = ev && ev.data;
      if (!data || typeof data !== 'object') return;
      var replyPort = data.port || (ev.ports && ev.ports[0]) || mc.port2;
      var msg = data.message && typeof data.message === 'object' ? data.message : data;
      var type = msg && msg.type;
      if (type === 'ping') {
        try { replyPort.postMessage({ type: 'pong' }); } catch(e){}
        return;
      }
      if (type === 'set') {
        if (msg.client && typeof msg.client.function === 'string') {
          savedTransport = 'adamx-transport';
        }
        try { replyPort.postMessage({ type: 'set' }); } catch(e){}
        return;
      }
      if (type === 'get') {
        try { replyPort.postMessage({ type: 'get', name: savedTransport }); } catch(e){}
        return;
      }
      if (type === 'fetch' && msg.fetch && msg.fetch.remote) {
        var reqUrl = proxyUrl(String(msg.fetch.remote));
        var reqInit = {
          method: msg.fetch.method || 'GET',
          headers: msg.fetch.headers || undefined,
          body: msg.fetch.body || undefined,
          credentials: 'same-origin'
        };
        origFetch.call(window, reqUrl, reqInit).then(function(resp){
          return resp.arrayBuffer().then(function(buf){
            var hdrs = {};
            try { resp.headers.forEach(function(v, k){ hdrs[k] = v; }); } catch(e){}
            replyPort.postMessage({
              type: 'fetch',
              fetch: {
                status: resp.status,
                statusText: resp.statusText,
                headers: hdrs,
                body: buf
              }
            }, [buf]);
          });
        }).catch(function(err){
          try { replyPort.postMessage({ type: 'error', error: err }); } catch(e){}
        });
        return;
      }
      try { replyPort.postMessage({ type: type || 'ok' }); } catch(e){}
    };
    mc.port2.start();
    mc.port1.start();
    return mc.port1;
  }

  function isBareMuxWorker(rawUrl, options){
    var s = String(rawUrl || '').toLowerCase();
    var optName = '';
    if (typeof options === 'string') optName = options.toLowerCase();
    else if (options && typeof options === 'object' && typeof options.name === 'string') optName = options.name.toLowerCase();
    return (
      s.indexOf('bare-mux') !== -1 ||
      s.indexOf('baremux') !== -1 ||
      s.indexOf('bare_mux') !== -1 ||
      s.indexOf('/mux/worker.js') !== -1 ||
      s.indexOf('/bmx/') !== -1 ||
      optName.indexOf('bare-mux') !== -1 ||
      optName.indexOf('baremux') !== -1 ||
      optName.indexOf('bare_mux') !== -1
    );
  }

  // Patch Web Worker & SharedWorker constructors so worker scripts (and JS Blob workers) load same-origin through Vela's proxy
  if (typeof window.Worker === 'function') {
    var OrigWorker = window.Worker;
    function VelaWorker(scriptURL, options){
      var raw = scriptURL instanceof URL ? scriptURL.toString() : String(scriptURL || '');
      if (isBareMuxWorker(raw, options)) {
        var port = createVirtualBareMuxPort();
        return {
          postMessage: function(m, t){ return port.postMessage(m, t); },
          terminate: function(){ try { port.close(); } catch(e){} },
          addEventListener: function(t, fn, o){ return port.addEventListener(t, fn, o); },
          removeEventListener: function(t, fn, o){ return port.removeEventListener(t, fn, o); },
          set onmessage(fn){ port.onmessage = fn; },
          get onmessage(){ return port.onmessage; },
          onerror: null
        };
      }
      var target = /^blob:/i.test(raw) ? wrapBlobWorkerUrl(raw) : (/^data:/i.test(raw) ? raw : proxyUrl(raw));
      return options !== undefined ? new OrigWorker(target, options) : new OrigWorker(target);
    }
    VelaWorker.prototype = OrigWorker.prototype;
    window.Worker = VelaWorker;
  }
  if (typeof window.SharedWorker === 'function') {
    var OrigSharedWorker = window.SharedWorker;
    function VelaSharedWorker(scriptURL, options){
      var raw = scriptURL instanceof URL ? scriptURL.toString() : String(scriptURL || '');
      if (isBareMuxWorker(raw, options)) {
        return {
          port: createVirtualBareMuxPort(),
          onerror: null,
          addEventListener: function(){},
          removeEventListener: function(){}
        };
      }
      var target = /^blob:/i.test(raw) ? wrapBlobWorkerUrl(raw) : (/^data:/i.test(raw) ? raw : proxyUrl(raw));
      return options !== undefined ? new OrigSharedWorker(target, options) : new OrigSharedWorker(target);
    }
    VelaSharedWorker.prototype = OrigSharedWorker.prototype;
    window.SharedWorker = VelaSharedWorker;
  }

  function makeRuntimeTagClient(){
    return '<script src="/__vela__/runtime.js?v=11" data-vela-url="' + (currentRealUrl() || REAL_URL).replace(/"/g, '&quot;') + '" data-vela-origin="' + (currentRealOrigin() || REAL_ORIGIN).replace(/"/g, '&quot;') + '"' + (VELA_SID ? ' data-vela-sid="' + VELA_SID.replace(/"/g, '&quot;') + '"' : '') + '><\\/script>';
  }

  function decodeHtmlAttrClient(s){
    return s.replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
  }

  function encodeHtmlAttrClient(s, quote){
    var out = s.replace(/&/g, '&amp;');
    return quote === "'" ? out.replace(/'/g, '&#39;') : out.replace(/"/g, '&quot;');
  }

  // Lightweight HTML fragment rewriter for dynamic innerHTML / outerHTML / insertAdjacentHTML / document.write / srcdoc / DOMParser / TrustedHTML
  function rewriteHtmlFragmentClient(html){
    if (typeof html !== 'string' || html.indexOf('<') === -1) return html;
    var out = html
      .replace(/\\s+(?:integrity|nonce|crossorigin)(?:\\s*=\\s*(?:(['"])[^'"]*\\1|[^\\s>]+))?/gi, '')
      .replace(/<iframe\\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, function(tag){
        var cleaned = tag
          .replace(/\\s+(?:sandbox|csp|credentialless)(?:\\s*=\\s*(?:(['"])[^'"]*\\1|[^\\s>]+))?/gi, '')
          .replace(/(\\ssrcdoc\\s*=\\s*)(['"])([\\s\\S]*?)\\2/gi, function(_m, pre, q, rawVal){
            var rw = rewriteSrcdocClient(decodeHtmlAttrClient(rawVal));
            return pre + q + encodeHtmlAttrClient(rw, q) + q;
          });
        return cleaned;
      })
      .replace(/<object\\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, function(tag){
        return tag
          .replace(/(\\sdata\\s*=\\s*)(['"])([^'"]+)\\2/gi, function(_m, pre, q, val){ return pre + q + proxyUrl(val) + q; })
          .replace(/(\\sdata\\s*=\\s*)([^"'\\s>]+)/gi, function(_m, pre, val){ return pre + '"' + proxyUrl(val) + '"'; });
      })
      .replace(/(\\s(?:href|src|action|poster)\\s*=\\s*)(['"])([^'"]+)\\2/gi, function(_m, pre, q, val){
        return pre + q + proxyUrl(val) + q;
      })
      .replace(/(\\s(?:href|src|action|poster)\\s*=\\s*)([^"'\\s>]+)/gi, function(_m, pre, val){
        return pre + '"' + proxyUrl(val) + '"';
      })
      .replace(/(\\ssrcset\\s*=\\s*)(['"])([^'"]+)\\2/gi, function(_m, pre, q, val){
        return pre + q + rewriteSrcsetClient(val) + q;
      });
    return out;
  }

  function rewriteSrcdocClient(val){
    if (typeof val !== 'string') return val;
    var rw = rewriteHtmlFragmentClient(val);
    if (rw.indexOf('/__vela__/runtime.js') === -1) {
      var rtTag = makeRuntimeTagClient();
      rw = /<head\\b[^>]*>/i.test(rw) ? rw.replace(/<head\\b[^>]*>/i, function(m){ return m + rtTag; }) : (rtTag + rw);
    }
    return rw;
  }

  var origCWDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  var origCDDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentDocument');

  function patchBlankIframe(iframe){
    if (!iframe || iframe.tagName !== 'IFRAME') return;
    try {
      var rawSrc = iframe.getAttribute('src') || '';
      if (rawSrc && rawSrc !== 'about:blank' && rawSrc.indexOf('javascript:') !== 0) return;
      var cw = origCWDesc && origCWDesc.get ? origCWDesc.get.call(iframe) : iframe.contentWindow;
      var cd = origCDDesc && origCDDesc.get ? origCDDesc.get.call(iframe) : iframe.contentDocument;
      if (!cw || !cd || cw.__VELA_RUNTIME__ || cw.__VELA_BLANK_PATCHED__) return;
      cw.__VELA_BLANK_PATCHED__ = true;
      var patchWinUrlProp = function(ctor, prop){
        try {
          if (!ctor || !ctor.prototype) return;
          var d = Object.getOwnPropertyDescriptor(ctor.prototype, prop);
          if (!d || !d.set || !d.configurable) return;
          Object.defineProperty(ctor.prototype, prop, {
            configurable: true,
            enumerable: d.enumerable,
            get: d.get,
            set: function(v){ return d.set.call(this, typeof v === 'string' ? proxyUrl(v) : v); }
          });
        } catch(e){}
      };
      patchWinUrlProp(cw.HTMLIFrameElement, 'src');
      patchWinUrlProp(cw.HTMLScriptElement, 'src');
      patchWinUrlProp(cw.HTMLImageElement, 'src');
      patchWinUrlProp(cw.HTMLLinkElement, 'href');
      patchWinUrlProp(cw.HTMLAnchorElement, 'href');
      patchWinUrlProp(cw.HTMLFormElement, 'action');
      patchWinUrlProp(cw.HTMLObjectElement, 'data');
      patchWinUrlProp(cw.HTMLEmbedElement, 'src');
      try {
        var childSrcdocDesc = cw.HTMLIFrameElement && Object.getOwnPropertyDescriptor(cw.HTMLIFrameElement.prototype, 'srcdoc');
        if (childSrcdocDesc && childSrcdocDesc.set && childSrcdocDesc.configurable) {
          Object.defineProperty(cw.HTMLIFrameElement.prototype, 'srcdoc', {
            configurable: true,
            enumerable: childSrcdocDesc.enumerable,
            get: childSrcdocDesc.get,
            set: function(v){ return childSrcdocDesc.set.call(this, typeof v === 'string' ? rewriteSrcdocClient(v) : v); }
          });
        }
      } catch(e){}
      try {
        var childSetAttr = cw.Element && cw.Element.prototype && cw.Element.prototype.setAttribute;
        if (childSetAttr) {
          cw.Element.prototype.setAttribute = function(n, v){
            if (typeof n === 'string') {
              var nl = n.toLowerCase();
              if (nl === 'integrity' || nl === 'nonce' || nl === 'crossorigin') return;
              if (this.tagName === 'IFRAME' && (nl === 'sandbox' || nl === 'csp' || nl === 'credentialless')) return;
              if (typeof v === 'string') {
                if (nl === 'src' || nl === 'href' || nl === 'action' || nl === 'poster' || (nl === 'data' && this.tagName === 'OBJECT')) v = proxyUrl(v);
                else if (nl === 'srcdoc') v = rewriteSrcdocClient(v);
                else if (nl === 'srcset') v = rewriteSrcsetClient(v);
              }
            }
            return childSetAttr.call(this, n, v);
          };
        }
        var childSetAttrNS = cw.Element && cw.Element.prototype && cw.Element.prototype.setAttributeNS;
        if (childSetAttrNS) {
          cw.Element.prototype.setAttributeNS = function(ns, n, v){
            if (typeof n === 'string') {
              var nl = n.toLowerCase();
              if (nl === 'integrity' || nl === 'nonce' || nl === 'crossorigin') return;
              if (this.tagName === 'IFRAME' && (nl === 'sandbox' || nl === 'csp' || nl === 'credentialless')) return;
              if (typeof v === 'string') {
                if (nl === 'src' || nl === 'href' || nl === 'action' || nl === 'poster' || (nl === 'data' && this.tagName === 'OBJECT')) v = proxyUrl(v);
                else if (nl === 'srcdoc') v = rewriteSrcdocClient(v);
                else if (nl === 'srcset') v = rewriteSrcsetClient(v);
              }
            }
            return childSetAttrNS.call(this, ns, n, v);
          };
        }
      } catch(e){}
      try {
        ['innerHTML', 'outerHTML'].forEach(function(prop){
          var d = cw.Element && Object.getOwnPropertyDescriptor(cw.Element.prototype, prop);
          if (d && d.set && d.configurable) {
            Object.defineProperty(cw.Element.prototype, prop, {
              configurable: true,
              enumerable: d.enumerable,
              get: d.get,
              set: function(v){ return d.set.call(this, typeof v === 'string' ? rewriteHtmlFragmentClient(v) : v); }
            });
          }
        });
        if (cw.Element && cw.Element.prototype && typeof cw.Element.prototype.insertAdjacentHTML === 'function') {
          var childInsAdj = cw.Element.prototype.insertAdjacentHTML;
          cw.Element.prototype.insertAdjacentHTML = function(pos, text){
            if (typeof text === 'string') text = rewriteHtmlFragmentClient(text);
            return childInsAdj.call(this, pos, text);
          };
        }
      } catch(e){}
      try {
        if (cw.Node && cw.Node.prototype) {
          ['appendChild', 'insertBefore', 'replaceChild'].forEach(function(fnName){
            var origNodeFn = cw.Node.prototype[fnName];
            if (typeof origNodeFn !== 'function') return;
            cw.Node.prototype[fnName] = function(newNode){
              rewriteNode(newNode);
              var res = origNodeFn.apply(this, arguments);
              patchBlankIframesInSubtree(newNode);
              return res;
            };
          });
        }
      } catch(e){}
      try {
        if (typeof cw.fetch === 'function') {
          var childFetch = cw.fetch.bind(cw);
          cw.fetch = function(input, init){
            if (typeof input === 'string') input = proxyUrl(input);
            else if (input instanceof cw.URL || input instanceof URL) input = proxyUrl(input.toString());
            return childFetch(input, init);
          };
        }
        if (cw.XMLHttpRequest && cw.XMLHttpRequest.prototype && cw.XMLHttpRequest.prototype.open) {
          var childXhrOpen = cw.XMLHttpRequest.prototype.open;
          cw.XMLHttpRequest.prototype.open = function(m, u){
            var args = Array.prototype.slice.call(arguments);
            if (typeof u === 'string') args[1] = proxyUrl(u);
            return childXhrOpen.apply(this, args);
          };
        }
        cw.open = function(url){
          if (typeof url === 'string' && url.trim()) realLocation.href = proxyUrl(url);
          return cw;
        };
      } catch(e){}
      var attachDocWrites = function(targetDoc){
        var wrapWrite = function(fnName){
          try {
            var origFn = targetDoc[fnName];
            if (typeof origFn !== 'function' || origFn.__vela_wrapped) return;
            var wrappedFn = function(){
              var args = Array.prototype.slice.call(arguments).map(function(a){
                if (typeof a !== 'string') return a;
                var rw = rewriteHtmlFragmentClient(a);
                if (/<head\\b[^>]*>/i.test(rw) && rw.indexOf('/__vela__/runtime.js') === -1) {
                  rw = rw.replace(/<head\\b[^>]*>/i, function(m){ return m + makeRuntimeTagClient(); });
                }
                return rw;
              });
              return origFn.apply(this, args);
            };
            wrappedFn.__vela_wrapped = true;
            targetDoc[fnName] = wrappedFn;
          } catch(e){}
        };
        wrapWrite('write');
        wrapWrite('writeln');
        try {
          var origOpenDoc = targetDoc.open;
          if (typeof origOpenDoc === 'function' && !origOpenDoc.__vela_wrapped) {
            var wrappedOpenDoc = function(){
              var res = origOpenDoc.apply(this, arguments);
              attachDocWrites(this);
              return res;
            };
            wrappedOpenDoc.__vela_wrapped = true;
            targetDoc.open = wrappedOpenDoc;
          }
        } catch(e){}
      };
      attachDocWrites(cd);
    } catch(e){}
  }

  // Synchronously patch about:blank iframes the instant any script reads .contentWindow or .contentDocument
  try {
    if (origCWDesc && origCWDesc.get && origCWDesc.configurable) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
        configurable: true,
        enumerable: origCWDesc.enumerable,
        get: function(){
          patchBlankIframe(this);
          return origCWDesc.get.call(this);
        }
      });
    }
    if (origCDDesc && origCDDesc.get && origCDDesc.configurable) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentDocument', {
        configurable: true,
        enumerable: origCDDesc.enumerable,
        get: function(){
          patchBlankIframe(this);
          return origCDDesc.get.call(this);
        }
      });
    }
  } catch(e){}

  // Patch Trusted Types (Google Sign-In / YouTube) so rewritten /p/... script URLs and HTML pass policies cleanly
  try {
    if (window.trustedTypes && typeof window.trustedTypes.createPolicy === 'function') {
      var origCreatePolicy = window.trustedTypes.createPolicy.bind(window.trustedTypes);
      window.trustedTypes.createPolicy = function(name, rules){
        var wrapped = rules ? Object.assign({}, rules) : {};
        if (typeof wrapped.createScriptURL === 'function') {
          var origScriptUrl = wrapped.createScriptURL;
          wrapped.createScriptURL = function(input){
            var args = Array.prototype.slice.call(arguments);
            if (typeof args[0] === 'string' && args[0].indexOf('/p/') === 0) {
              args[0] = decodeProxiedUrl(args[0]);
            }
            var out = origScriptUrl.apply(this, args);
            return typeof out === 'string' ? proxyUrl(out) : out;
          };
        }
        if (typeof wrapped.createHTML === 'function') {
          var origHtmlFn = wrapped.createHTML;
          wrapped.createHTML = function(input){
            var args = Array.prototype.slice.call(arguments);
            var out = origHtmlFn.apply(this, args);
            return typeof out === 'string' ? rewriteHtmlFragmentClient(out) : out;
          };
        }
        return origCreatePolicy(name, wrapped);
      };
    }
  } catch(e){}

  // Patch HTMLIFrameElement.srcdoc to rewrite URLs and propagate Vela runtime into nested srcdoc iframes
  try {
    var srcdocDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
    if (srcdocDesc && srcdocDesc.set && srcdocDesc.configurable) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
        configurable: true,
        enumerable: srcdocDesc.enumerable,
        get: srcdocDesc.get,
        set: function(val){
          if (typeof val === 'string') val = rewriteSrcdocClient(val);
          return srcdocDesc.set.call(this, val);
        }
      });
    }
  } catch(e){}

  try {
    var innerDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    if (innerDesc && innerDesc.set && innerDesc.configurable) {
      Object.defineProperty(Element.prototype, 'innerHTML', {
        configurable: true,
        enumerable: innerDesc.enumerable,
        get: innerDesc.get,
        set: function(val){
          if (typeof val === 'string') val = rewriteHtmlFragmentClient(val);
          return innerDesc.set.call(this, val);
        }
      });
    }
    var outerDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'outerHTML');
    if (outerDesc && outerDesc.set && outerDesc.configurable) {
      Object.defineProperty(Element.prototype, 'outerHTML', {
        configurable: true,
        enumerable: outerDesc.enumerable,
        get: outerDesc.get,
        set: function(val){
          if (typeof val === 'string') val = rewriteHtmlFragmentClient(val);
          return outerDesc.set.call(this, val);
        }
      });
    }
    var origInsertAdj = Element.prototype.insertAdjacentHTML;
    if (origInsertAdj) {
      Element.prototype.insertAdjacentHTML = function(pos, text){
        if (typeof text === 'string') text = rewriteHtmlFragmentClient(text);
        return origInsertAdj.call(this, pos, text);
      };
    }
    if (typeof DOMParser !== 'undefined' && DOMParser.prototype && typeof DOMParser.prototype.parseFromString === 'function') {
      var origParseFromString = DOMParser.prototype.parseFromString;
      DOMParser.prototype.parseFromString = function(str, type){
        if (typeof str === 'string' && typeof type === 'string' && type.toLowerCase().indexOf('html') !== -1) {
          str = rewriteHtmlFragmentClient(str);
        }
        return origParseFromString.call(this, str, type);
      };
    }
    var origDocWrite = document.write;
    if (origDocWrite) {
      document.write = function(){
        var args = Array.prototype.slice.call(arguments).map(function(a){
          return typeof a === 'string' ? rewriteHtmlFragmentClient(a) : a;
        });
        return origDocWrite.apply(this, args);
      };
    }
    var origDocWriteln = document.writeln;
    if (origDocWriteln) {
      document.writeln = function(){
        var args = Array.prototype.slice.call(arguments).map(function(a){
          return typeof a === 'string' ? rewriteHtmlFragmentClient(a) : a;
        });
        return origDocWriteln.apply(this, args);
      };
    }
    if (typeof Range !== 'undefined' && Range.prototype && typeof Range.prototype.createContextualFragment === 'function') {
      var origCreateFrag = Range.prototype.createContextualFragment;
      Range.prototype.createContextualFragment = function(html){
        if (typeof html === 'string') html = rewriteHtmlFragmentClient(html);
        return origCreateFrag.call(this, html);
      };
    }
  } catch(e){}

  // Patch Element.setAttribute & setAttributeNS for dynamic SPA links/images/scripts/iframes & strip integrity/crossorigin/sandbox traps
  var origSetAttr = Element.prototype.setAttribute;
  var origSetAttrNS = Element.prototype.setAttributeNS;
  var URL_ATTRS = { href:1, src:1, action:1, poster:1 };
  Element.prototype.setAttribute = function(name, value){
    if (typeof name === 'string') {
      var lower = name.toLowerCase();
      if (lower === 'integrity' || lower === 'nonce' || lower === 'crossorigin') return;
      if (this.tagName === 'IFRAME' && (lower === 'sandbox' || lower === 'csp' || lower === 'credentialless')) return;
      if (this.tagName === 'IFRAME' && lower === 'allow' && typeof value === 'string') {
        value = rewriteAllowAttrClient(value);
      } else if (lower === 'srcset' && typeof value === 'string') {
        value = rewriteSrcsetClient(value);
      } else if (lower === 'srcdoc' && typeof value === 'string') {
        value = rewriteSrcdocClient(value);
      } else if (this.tagName !== 'BASE' && (URL_ATTRS[lower] || (lower === 'data' && this.tagName === 'OBJECT')) && typeof value === 'string') {
        value = proxyUrl(value);
      }
    }
    return origSetAttr.call(this, name, value);
  };
  if (typeof origSetAttrNS === 'function') {
    Element.prototype.setAttributeNS = function(ns, name, value){
      if (typeof name === 'string') {
        var lower = name.toLowerCase();
        if (lower === 'integrity' || lower === 'nonce' || lower === 'crossorigin') return;
        if (this.tagName === 'IFRAME' && (lower === 'sandbox' || lower === 'csp' || lower === 'credentialless')) return;
        if (this.tagName === 'IFRAME' && lower === 'allow' && typeof value === 'string') {
          value = rewriteAllowAttrClient(value);
        } else if (lower === 'srcset' && typeof value === 'string') {
          value = rewriteSrcsetClient(value);
        } else if (lower === 'srcdoc' && typeof value === 'string') {
          value = rewriteSrcdocClient(value);
        } else if (this.tagName !== 'BASE' && (URL_ATTRS[lower] || (lower === 'data' && this.tagName === 'OBJECT')) && typeof value === 'string') {
          value = proxyUrl(value);
        }
      }
      return origSetAttrNS.call(this, ns, name, value);
    };
  }

  // Patch window.open so popunder ads are blocked and about:blank / game popups open inline cleanly
  var POPUNDER_AD_RE = /(?:^|\\.)(?:hai8g\\.com|abscloud\\.org|popads\\.net|monetag\\.com|adsterra\\.com|propellerads\\.com|exoclick\\.com|juicyads\\.com|clickadu\\.com|profitablecpmrate\\.com|highperformanceformat\\.com)(?:\\/|$|:)/i;
  window.open = function(url){
    var rawUrl = url instanceof URL ? url.toString() : (typeof url === 'string' ? url.trim() : '');
    if (rawUrl && POPUNDER_AD_RE.test(rawUrl)) {
      return null;
    }
    // Delegate to parent Proxy Iframes overlay host whenever available so games & about:blank embeds
    // open in a full-bleed child layer with "Back to Launcher" instead of navigating away.
    var hasParentHost = false;
    try {
      hasParentHost = Boolean(window.parent && window.parent !== window && window.parent.__pfInstalled);
    } catch(e) {
      hasParentHost = false;
    }
    if (!rawUrl || /^about:blank$/i.test(rawUrl)) {
      if (hasParentHost) {
        try {
          return window.parent.open('about:blank');
        } catch(e){}
      }
      // Standalone fallback: mount a fullscreen child about:blank iframe overlay with a close button
      try {
        var wrap = document.createElement('div');
        wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000;';
        var closeBtn = document.createElement('button');
        closeBtn.textContent = 'Close';
        closeBtn.style.cssText = 'position:fixed;top:10px;right:12px;z-index:2147483647;padding:6px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(12,15,22,0.88);color:#fff;font:600 12px/1 system-ui,sans-serif;cursor:pointer;';
        var childIf = document.createElement('iframe');
        childIf.src = 'about:blank';
        childIf.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;display:block;background:#000;';
        childIf.setAttribute('allow', 'fullscreen; autoplay; clipboard-read; clipboard-write; gamepad; pointer-lock');
        childIf.setAttribute('allowfullscreen', 'true');
        closeBtn.onclick = function(){ try { wrap.remove(); } catch(e){} };
        wrap.appendChild(childIf);
        wrap.appendChild(closeBtn);
        (document.body || document.documentElement).appendChild(wrap);
        var cw = childIf.contentWindow;
        if (cw) {
          try {
            var cProto = cw.HTMLIFrameElement && cw.HTMLIFrameElement.prototype;
            var cDesc = cProto && Object.getOwnPropertyDescriptor(cProto, 'src');
            if (cDesc && cDesc.set) {
              Object.defineProperty(cProto, 'src', {
                configurable: true,
                get: function(){ return cDesc.get ? cDesc.get.call(this) : ''; },
                set: function(v){ cDesc.set.call(this, proxyUrl(String(v || ''))); }
              });
            }
          } catch(e){}
          try { cw.close = function(){ try { wrap.remove(); } catch(e){} }; } catch(e){}
          return cw;
        }
      } catch(e){}
      return window;
    }
    var proxiedDest = proxyUrl(rawUrl);
    if (hasParentHost) {
      try {
        return window.parent.open(proxiedDest);
      } catch(e){}
    }
    realLocation.href = proxiedDest;
    return window;
  };

  // Patch programmatic HTMLFormElement.prototype.submit / requestSubmit (critical for OAuth/SSO POST forms!)
  function prepareFormForProxy(form){
    if (!form || form.tagName !== 'FORM') return;
    var rawAction = form.getAttribute('action') || '';
    if (rawAction.indexOf('/api/search') === 0) return;
    if (rawAction.indexOf('/p/') !== 0) {
      origSetAttr.call(form, 'action', proxyUrl(rawAction || currentRealUrl()));
    }
    origSetAttr.call(form, 'target', '_self');
  }
  try {
    var origFormSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function(){
      prepareFormForProxy(this);
      return origFormSubmit.call(this);
    };
    if (typeof HTMLFormElement.prototype.requestSubmit === 'function') {
      var origReqSubmit = HTMLFormElement.prototype.requestSubmit;
      HTMLFormElement.prototype.requestSubmit = function(submitter){
        prepareFormForProxy(this);
        return submitter !== undefined ? origReqSubmit.call(this, submitter) : origReqSubmit.call(this);
      };
    }
  } catch(e){}

  // Intercept clicks & forms
  document.addEventListener('click', function(e){
    var el = e.target;
    while (el && el.tagName !== 'A') el = el.parentElement;
    if (!el || !el.getAttribute) return;
    var href = el.getAttribute('href');
    if (!href || href[0] === '#' || /^(javascript:|mailto:|tel:)/i.test(href)) return;
    if (el.getAttribute('target') === '_blank' || el.getAttribute('target') === '_top' || el.getAttribute('target') === '_parent') {
      origSetAttr.call(el, 'target', '_self');
    }
    if (href.indexOf('/p/') !== 0 && !isVelaOwnApiPath(href)) {
      e.preventDefault();
      realLocation.href = proxyUrl(href);
    }
  }, true);

  document.addEventListener('submit', function(e){
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    var method = (form.getAttribute('method') || 'GET').toUpperCase();
    var rawAction = form.getAttribute('action') || '';
    if (rawAction.indexOf('/api/search') === 0) return;
    if (method === 'GET') {
      e.preventDefault();
      try {
        var targetBase = rawAction.indexOf('/p/') === 0
          ? decodeProxiedUrl(rawAction)
          : new URL(rawAction || currentRealUrl(), currentRealUrl()).toString();
        var resolved = new URL(targetBase);
        resolved.search = '';
        var fd = new FormData(form);
        fd.forEach(function(val, key){
          if (typeof val === 'string') resolved.searchParams.append(key, val);
        });
        realLocation.href = proxyUrl(resolved.toString());
      } catch(err){}
    } else {
      prepareFormForProxy(form);
    }
  }, true);

  // Synchronous element/subtree URL + iframe proxy enforcement (before DOM insertion & on MutationObserver)
  function rewriteSingleEl(node){
    if (!node || node.nodeType !== 1) return;
    try {
      if (node.removeAttribute) {
        if (node.hasAttribute('integrity')) node.removeAttribute('integrity');
        if (node.hasAttribute('crossorigin')) node.removeAttribute('crossorigin');
        if (node.tagName === 'IFRAME') {
          if (node.hasAttribute('sandbox')) node.removeAttribute('sandbox');
          if (node.hasAttribute('csp')) node.removeAttribute('csp');
          if (node.hasAttribute('credentialless')) node.removeAttribute('credentialless');
        }
      }
      if (node.tagName !== 'BASE') {
        var attrs = node.tagName === 'OBJECT' ? ['href','src','action','poster','data'] : ['href','src','action','poster'];
        for (var i = 0; i < attrs.length; i++) {
          var val = node.getAttribute && node.getAttribute(attrs[i]);
          if (val && val.indexOf('/p/') !== 0 && !isVelaOwnApiPath(val) && !/^(#|javascript:|mailto:|tel:|data:|blob:|about:|\\/\\_\\_vela\\_\\_\\/)/i.test(val)) {
            var proxied = proxyUrl(val);
            if (proxied !== val) origSetAttr.call(node, attrs[i], proxied);
          }
        }
      }
      var ss = node.getAttribute && node.getAttribute('srcset');
      if (ss && ss.indexOf('/p/') === -1) {
        var rwSs = rewriteSrcsetClient(ss);
        if (rwSs !== ss) origSetAttr.call(node, 'srcset', rwSs);
      }
      if (node.tagName === 'IFRAME') {
        var al = node.getAttribute && node.getAttribute('allow');
        if (al && /https?:\\/\\//i.test(al)) {
          origSetAttr.call(node, 'allow', rewriteAllowAttrClient(al));
        }
        var sd = node.getAttribute && node.getAttribute('srcdoc');
        if (sd && sd.indexOf('/__vela__/runtime.js') === -1) {
          origSetAttr.call(node, 'srcdoc', rewriteSrcdocClient(sd));
        }
        patchBlankIframe(node);
      }
    } catch(e){}
  }

  function rewriteNode(node){
    if (!node || (node.nodeType !== 1 && node.nodeType !== 11)) return;
    if (node.nodeType === 1) rewriteSingleEl(node);
    if (node.querySelectorAll) {
      var kids = node.querySelectorAll('iframe,script,img,a,link,form,source,video,audio,embed,object');
      for (var k = 0; k < kids.length; k++) rewriteSingleEl(kids[k]);
    }
  }

  function patchBlankIframesInSubtree(node){
    if (!node || (node.nodeType !== 1 && node.nodeType !== 11)) return;
    if (node.nodeType === 1 && node.tagName === 'IFRAME') patchBlankIframe(node);
    if (node.querySelectorAll) {
      var frames = node.querySelectorAll('iframe');
      for (var i = 0; i < frames.length; i++) patchBlankIframe(frames[i]);
    }
  }

  // Synchronously rewrite elements BEFORE DOM insertion so nested iframes never fire an unproxied navigation
  try {
    ['appendChild', 'insertBefore', 'replaceChild'].forEach(function(fnName){
      var origFn = Node.prototype[fnName];
      if (typeof origFn !== 'function') return;
      Node.prototype[fnName] = function(newNode){
        if (newNode && (newNode.nodeType === 1 || newNode.nodeType === 11)) {
          rewriteNode(newNode);
        }
        var res = origFn.apply(this, arguments);
        if (newNode && (newNode.nodeType === 1 || newNode.nodeType === 11)) {
          patchBlankIframesInSubtree(newNode);
        }
        return res;
      };
    });
    ['append', 'prepend', 'after', 'before', 'replaceWith'].forEach(function(fnName){
      var origFn = Element.prototype[fnName];
      if (typeof origFn !== 'function') return;
      Element.prototype[fnName] = function(){
        for (var i = 0; i < arguments.length; i++) {
          var arg = arguments[i];
          if (arg && typeof arg === 'object' && (arg.nodeType === 1 || arg.nodeType === 11)) {
            rewriteNode(arg);
          }
        }
        var res = origFn.apply(this, arguments);
        for (var j = 0; j < arguments.length; j++) {
          var arg2 = arguments[j];
          if (arg2 && typeof arg2 === 'object' && (arg2.nodeType === 1 || arg2.nodeType === 11)) {
            patchBlankIframesInSubtree(arg2);
          }
        }
        return res;
      };
    });
  } catch(e){}

  // Observe dynamically injected elements and late attribute mutations (including nested subtrees & about:blank iframes)
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(function(muts){
      for (var i = 0; i < muts.length; i++) {
        var mut = muts[i];
        if (mut.type === 'attributes') {
          rewriteSingleEl(mut.target);
        } else {
          var added = mut.addedNodes;
          for (var j = 0; j < added.length; j++) {
            rewriteNode(added[j]);
          }
        }
      }
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src', 'srcdoc', 'href', 'action', 'data', 'sandbox', 'csp', 'credentialless', 'allow']
    });
  }
})();
`;

const VELA_SW_JS = `/* Vela Service Worker Proxy Engine v11 (Ultraviolet/Interstellar-style network interception) */
var swEnabled = true;
var velaSid = '';

function toB64Url(str){
  var bytes = new TextEncoder().encode(str);
  var bin = '';
  for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
}

function fromB64Url(b64){
  var s = b64.replace(/-/g,'+').replace(/_/g,'/');
  while (s.length % 4) s += '=';
  return atob(s);
}

function extractProxyInfoFromUrl(urlStr){
  if (!urlStr) return null;
  try {
    var u = new URL(urlStr, self.location.origin);
    if (u.origin !== self.location.origin || u.pathname.indexOf('/p/') !== 0) return null;
    var parts = u.pathname.split('/');
    if (!parts[2]) return null;
    var orig = fromB64Url(parts[2]);
    var parsed = new URL(orig);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.origin === self.location.origin) return null;
    var restPath = '/' + parts.slice(3).join('/');
    return { origin: parsed.origin, fullUrl: parsed.origin + restPath + u.search };
  } catch(e) {
    return null;
  }
}

function isVelaInternalPath(pathname){
  return (
    pathname === '/' ||
    pathname === '/index.html' ||
    pathname === '/favicon.ico' ||
    pathname === '/vela-sw.js' ||
    pathname.indexOf('/__/auth/') === 0 ||
    pathname.indexOf('/__vela__/') === 0 ||
    pathname.indexOf('/_aistudio') === 0 ||
    pathname.indexOf('/src/') === 0 ||
    pathname.indexOf('/@vite/') === 0 ||
    pathname === '/@react-refresh' ||
    pathname.indexOf('/@fs/') === 0 ||
    pathname.indexOf('/@id/') === 0 ||
    pathname.indexOf('/node_modules/') === 0 ||
    pathname.indexOf('/assets/') === 0 ||
    pathname.indexOf('/vs/') === 0 ||
    pathname.indexOf('/api/bare') === 0 ||
    pathname.indexOf('/api/search') === 0 ||
    pathname.indexOf('/api/yt') === 0 ||
    pathname.indexOf('/api/chat') === 0 ||
    pathname.indexOf('/api/ws-chat') === 0 ||
    pathname.indexOf('/api/polls') === 0 ||
    pathname.indexOf('/api/support') === 0 ||
    pathname.indexOf('/api/helpdesk') === 0 ||
    pathname.indexOf('/api/staff') === 0 ||
    pathname.indexOf('/api/strikes') === 0 ||
    pathname.indexOf('/api/audio-kit') === 0 ||
    pathname.indexOf('/api/soundboard') === 0 ||
    pathname.indexOf('/api/troll') === 0 ||
    pathname.indexOf('/api/nuke') === 0 ||
    pathname.indexOf('/api/access-check') === 0 ||
    pathname.indexOf('/api/access-register') === 0 ||
    pathname.indexOf('/api/site-status') === 0 ||
    pathname.indexOf('/api/app-version') === 0 ||
    pathname.indexOf('/api/game-requests') === 0 ||
    pathname === '/api/games' ||
    pathname.indexOf('/api/game-html') === 0 ||
    pathname.indexOf('/api/game-cover') === 0 ||
    pathname.indexOf('/api/gn-asset/') === 0 ||
    pathname.indexOf('/api/gh-asset/') === 0 ||
    pathname.indexOf('/api/cdn-asset/') === 0 ||
    pathname.indexOf('/api/unity-loader') === 0 ||
    pathname.indexOf('/api/tnmn-asset/') === 0 ||
    pathname.indexOf('/api/tnmn-diag') === 0 ||
    pathname.indexOf('/api/gladihoppers/') === 0 ||
    pathname.indexOf('/api/adofai/') === 0 ||
    pathname.indexOf('/api/game-diag') === 0 ||
    pathname.indexOf('/api/proxy-session/') === 0 ||
    pathname.indexOf('/api/proxy-cookie') === 0 ||
    pathname.indexOf('/api/proxy') === 0 ||
    pathname.indexOf('/api/ws-proxy') === 0
  );
}

function isFirebaseOrGoogleAuthUrl(u){
  var h = (u.hostname || '').toLowerCase();
  if (u.pathname && u.pathname.indexOf('/__/auth/') === 0) return true;
  return (
    h === 'accounts.google.com' ||
    h === 'apis.google.com' ||
    h.endsWith('.firebaseapp.com') ||
    h.endsWith('.googleapis.com') ||
    h.endsWith('.gstatic.com') ||
    h.endsWith('.googleusercontent.com') ||
    h.endsWith('.firebaseio.com')
  );
}

var SW_BLOCKED_HEADERS = {
  host:1, connection:1, 'keep-alive':1, 'proxy-authenticate':1, 'proxy-authorization':1,
  te:1, trailers:1, 'transfer-encoding':1, upgrade:1, cookie:1, 'content-length':1,
  origin:1, referer:1, 'accept-encoding':1, via:1, forwarded:1, 'user-agent':1
};

self.addEventListener('install', function(event){
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', function(event){
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', function(event){
  var data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'VELA_SW_CONFIG') {
    swEnabled = data.enabled !== false;
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true, enabled: swEnabled });
    }
  } else if (data.type === 'VELA_SW_RESET') {
    velaSid = '';
    event.waitUntil(
      caches.keys().then(function(keys){
        return Promise.all(keys.map(function(k){ return caches.delete(k); }));
      }).then(function(){
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ ok: true });
        }
      })
    );
  } else if (data.type === 'VELA_SW_PING') {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true, enabled: swEnabled });
    }
  }
});

self.addEventListener('fetch', function(event){
  if (!swEnabled) return;
  var req = event.request;
  var reqUrl;
  try {
    reqUrl = new URL(req.url);
  } catch(e) {
    return;
  }
  if (reqUrl.protocol !== 'http:' && reqUrl.protocol !== 'https:') return;

  // Never intercept Firebase/Google Auth requests (keeps signInWithPopup & Firestore clean)
  if (isFirebaseOrGoogleAuthUrl(reqUrl)) {
    return;
  }

  // Never intercept Vela's own internal endpoints or app bundle files
  if (reqUrl.origin === self.location.origin && isVelaInternalPath(reqUrl.pathname)) {
    return;
  }

  event.respondWith((async function(){
    var clientInfo = null;
    if (event.clientId) {
      try {
        var client = await self.clients.get(event.clientId);
        if (client && client.url) {
          clientInfo = extractProxyInfoFromUrl(client.url);
        }
      } catch(e){}
    }
    if (!clientInfo && req.referrer) {
      clientInfo = extractProxyInfoFromUrl(req.referrer);
    }
    var clientOrigin = clientInfo ? clientInfo.origin : null;
    var clientFullUrl = clientInfo ? clientInfo.fullUrl : null;

    var targetUrl = null;

    if (reqUrl.origin === self.location.origin && reqUrl.pathname.indexOf('/p/') === 0) {
      var segs = reqUrl.pathname.split('/');
      if (!segs[2]) return fetch(req);
      try {
        var decodedOrig = fromB64Url(segs[2]);
        var parsedOrig = new URL(decodedOrig);
        var restPath = '/' + segs.slice(3).join('/');
        if (parsedOrig.origin === self.location.origin) {
          if (clientOrigin && !/^\\/(p|api|__vela__|vs)\\//.test(restPath)) {
            targetUrl = clientOrigin + restPath + reqUrl.search;
          } else {
            return new Response('Redirect loop prevented', { status: 400 });
          }
        } else {
          targetUrl = parsedOrig.origin + restPath + reqUrl.search;
        }
      } catch(e) {
        return fetch(req);
      }
    } else if (reqUrl.origin === self.location.origin) {
      // Leaked root-relative request from a controlled /p/ document (e.g. Discord /assets/*, YouTube /s/desktop/*, Google /v3/signin/*)
      if (!clientOrigin) {
        return fetch(req);
      }
      if (req.method === 'GET' && (req.mode === 'navigate' || req.destination === 'iframe' || req.destination === 'document')) {
        return Response.redirect('/p/' + toB64Url(clientOrigin) + reqUrl.pathname + reqUrl.search, 302);
      }
      targetUrl = clientOrigin + reqUrl.pathname + reqUrl.search;
    } else {
      // Only proxy external requests initiated by a proxied /p/ document.
      // Never intercept Vela UI assets or /api/game-html arcade games (which have no clientOrigin).
      if (!clientOrigin) {
        return fetch(req);
      }
      // Direct external request that bypassed DOM patches (dynamic ES import(), Shadow DOM fonts, Worker fetches, media streams)
      targetUrl = reqUrl.href;
    }

    // Bypass YouTube datacenter bot-checks & malformed SPA errors by routing YouTube page navigations to /api/yt
    if (req.method === 'GET' && (req.mode === 'navigate' || req.destination === 'document' || req.destination === 'iframe')) {
      try {
        var ytParsed = new URL(targetUrl);
        var ytHost = ytParsed.hostname.toLowerCase();
        var ytTarget = ytParsed;
        if ((ytHost === 'www.google.com' || ytHost === 'google.com') && ytParsed.pathname.indexOf('/sorry') === 0) {
          var contParam = ytParsed.searchParams.get('continue') || '';
          if (contParam) {
            ytTarget = new URL(contParam);
            ytHost = ytTarget.hostname.toLowerCase();
          }
        }
        if ((ytHost === 'youtube.com' || ytHost === 'www.youtube.com' || ytHost === 'm.youtube.com' || ytHost === 'youtu.be') && ytTarget.searchParams.get('raw_proxy') !== '1') {
          var ytPath = ytTarget.pathname.toLowerCase();
          if (ytPath.indexOf('/youtubei/') !== 0 && ytPath.indexOf('/s/') !== 0 && ytPath.indexOf('/yts/') !== 0 && ytPath.indexOf('/api/') !== 0) {
            var ytDest = '/api/yt';
            var ytVid = ytHost === 'youtu.be'
              ? (ytTarget.pathname.replace(/^\\/+/, '').split('/')[0] || '')
              : (ytTarget.searchParams.get('v') || (ytTarget.pathname.match(/^\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})(?:[\\/?#]|$)/) || [])[1] || '');
            if (/^[a-zA-Z0-9_-]{11}$/.test(ytVid)) {
              ytDest = '/api/yt?v=' + encodeURIComponent(ytVid);
            } else if (ytPath === '/results') {
              var ytQ = (ytTarget.searchParams.get('search_query') || ytTarget.searchParams.get('q') || '').trim();
              if (ytQ) ytDest = '/api/yt?q=' + encodeURIComponent(ytQ);
            } else if (/^\\/@[^/?#]+/.test(ytTarget.pathname)) {
              ytDest = '/api/yt?q=' + encodeURIComponent(decodeURIComponent(ytTarget.pathname.slice(2).split('/')[0]));
            }
            return Response.redirect(ytDest, 302);
          }
        }
        // Route Google/DuckDuckGo/Brave/Startpage web searches & Google verification walls through CAPTCHA-free /api/search
        if (ytTarget.searchParams.get('raw_proxy') !== '1') {
          var sHost = ytParsed.hostname.toLowerCase();
          var sPath = ytParsed.pathname.toLowerCase();
          var searchQ = '';
          if ((sHost === 'www.google.com' || sHost === 'google.com' || /^www\.google\.[a-z.]{2,6}$/.test(sHost)) && (sPath === '/search' || sPath.indexOf('/sorry') === 0 || sPath.indexOf('/httpservice/retry') === 0)) {
            searchQ = (ytParsed.searchParams.get('q') || '').trim();
            if (!searchQ) {
              var cUrl = ytParsed.searchParams.get('continue') || '';
              if (cUrl) {
                try {
                  var cp = new URL(cUrl);
                  searchQ = (cp.searchParams.get('q') || '').trim();
                } catch(e){}
              }
            }
          } else if ((sHost === 'duckduckgo.com' || sHost === 'www.duckduckgo.com' || sHost === 'html.duckduckgo.com' || sHost === 'lite.duckduckgo.com') && sPath.indexOf('/ac/') !== 0 && (sPath === '/' || sPath === '/html/' || sPath === '/html' || sPath === '/lite/' || sPath === '/lite')) {
            searchQ = (ytParsed.searchParams.get('q') || '').trim();
          } else if (sHost === 'search.brave.com' && sPath === '/search') {
            searchQ = (ytParsed.searchParams.get('q') || '').trim();
          } else if ((sHost === 'www.startpage.com' || sHost === 'startpage.com') && (sPath === '/sp/search' || sPath === '/do/search' || sPath === '/do/dsearch')) {
            searchQ = (ytParsed.searchParams.get('query') || ytParsed.searchParams.get('q') || '').trim();
          }
          if (searchQ) {
            return Response.redirect('/api/search?q=' + encodeURIComponent(searchQ), 302);
          }
        }
      } catch(e){}
    }

    var bareUrl = '/api/bare?rv=11&t=' + encodeURIComponent(toB64Url(targetUrl));
    if (clientOrigin) {
      bareUrl += '&o=' + encodeURIComponent(toB64Url(clientOrigin));
    }
    if (req.destination) {
      bareUrl += '&d=' + encodeURIComponent(req.destination);
    }
    if (req.mode) {
      bareUrl += '&m=' + encodeURIComponent(req.mode);
    }

    var outHeaders = new Headers();
    req.headers.forEach(function(val, key){
      var lower = key.toLowerCase();
      if (SW_BLOCKED_HEADERS[lower]) return;
      if (lower.indexOf('sec-') === 0 || lower.indexOf('cf-') === 0 || lower.indexOf('x-forwarded-') === 0 || lower.indexOf('x-vela-') === 0) {
        return;
      }
      outHeaders.set(key, val);
    });
    if (clientFullUrl && clientFullUrl.length <= 4096) {
      outHeaders.set('X-Vela-Referer', clientFullUrl);
    }
    var incomingSid = req.headers.get('x-vela-sid');
    if (incomingSid) {
      velaSid = incomingSid;
    }
    if (velaSid) {
      outHeaders.set('X-Vela-Sid', velaSid);
    }

    var isDocNav = req.destination === 'document' || req.destination === 'iframe' || req.mode === 'navigate';
    var init = {
      method: req.method,
      headers: outHeaders,
      credentials: 'same-origin',
      redirect: 'follow',
      cache: isDocNav ? 'no-store' : 'default'
    };

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      try {
        var ab = await req.arrayBuffer();
        if (ab && ab.byteLength > 0) {
          init.body = ab;
        }
      } catch(e){}
    }

    var upstreamResp = await fetch(bareUrl, init);
    var respSid = upstreamResp.headers.get('x-vela-sid');
    if (respSid) {
      velaSid = respSid;
    }

    // If /api/bare redirected a navigation to internal CAPTCHA-free /api/search or /api/yt,
    // sync the iframe URL directly to that internal route.
    if (req.mode === 'navigate' && req.method === 'GET' && upstreamResp.redirected && upstreamResp.url) {
      try {
        var redirParsed = new URL(upstreamResp.url);
        if (redirParsed.origin === self.location.origin && (redirParsed.pathname === '/api/search' || redirParsed.pathname === '/api/yt')) {
          return Response.redirect(redirParsed.pathname + redirParsed.search, 302);
        }
      } catch(e){}
    }

    // For normal non-OAuth cross-origin GET navigations (e.g. roblox.com -> www.roblox.com),
    // sync the iframe URL via a 302. Skip one-time OAuth callback URLs so codes are never double-consumed;
    // Vela's runtime synchronously aligns the URL via history.replaceState on those.
    if (req.mode === 'navigate' && req.method === 'GET' && upstreamResp.ok && !/[?&](?:code|token|ticket|state)=|oauth|callback/i.test(targetUrl)) {
      var finalHeader = upstreamResp.headers.get('x-vela-final-url');
      if (finalHeader) {
        try {
          var finalParsed = new URL(finalHeader);
          if (finalParsed.protocol === 'http:' || finalParsed.protocol === 'https:') {
            var expectedPath = '/p/' + toB64Url(finalParsed.origin) + finalParsed.pathname + finalParsed.search;
            var currentPath = reqUrl.pathname + reqUrl.search;
            var currentInfo = extractProxyInfoFromUrl(reqUrl.href);
            var isCrossOriginRedirect = currentInfo && currentInfo.origin !== finalParsed.origin;
            var isTrailingSlashRedirect =
              currentInfo &&
              currentInfo.origin === finalParsed.origin &&
              reqUrl.pathname + '/' === '/p/' + toB64Url(finalParsed.origin) + finalParsed.pathname;
            if ((isCrossOriginRedirect || isTrailingSlashRedirect) && expectedPath !== currentPath) {
              return Response.redirect(expectedPath, 302);
            }
          }
        } catch(e){}
      }
    }

    // Return a synthetic streaming Response so Chromium preserves event.request.url (/p/<origin>/...)
    // for import.meta.url, relative ESM imports, CSS url() resolution, Response.url, and XHR.responseURL
    // instead of leaking /api/bare?rv=...&t=...
    if (upstreamResp.status >= 200 && upstreamResp.status <= 599) {
      var nullBodyStatus = upstreamResp.status === 204 || upstreamResp.status === 205 || upstreamResp.status === 304;
      return new Response(nullBodyStatus ? null : upstreamResp.body, {
        status: upstreamResp.status,
        statusText: upstreamResp.statusText,
        headers: upstreamResp.headers
      });
    }
    return upstreamResp;
  })());
});
`;

function rewriteHtmlTagAttributes(
  tag: string,
  effectiveBase: string,
  runtimeContext?: { sid?: string; clientCookies?: string },
  srcdocDepth = 0
): string {
  if (/^<base\b/i.test(tag)) {
    const hrefMatch = tag.match(/\bhref\s*=\s*(?:(['"])(.*?)\1|([^\s>]+))/i);
    const rawHref = (hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim();
    if (!rawHref) return '';
    // Preserve hash-only base tags (e.g. Angular HashLocationStrategy `<base href="#" target="_blank">` on GeForce NOW)
    // so both native relative URL resolution and Angular getBaseHrefFromDOM() stay strictly inside /p/<origin>/
    if (rawHref.startsWith('#')) {
      return `<base href="${escapeHtml(rawHref)}">`;
    }
    try {
      const resolvedBase = new URL(decodeBasicHtmlEntities(rawHref), effectiveBase);
      if (resolvedBase.protocol === 'http:' || resolvedBase.protocol === 'https:') {
        return `<base href="${escapeHtml(buildPathProxyUrl(resolvedBase.origin + resolvedBase.pathname))}">`;
      }
    } catch {
      // Strip invalid base tags
    }
    return '';
  }
  if (/^<meta\b[^>]*http-equiv\s*=\s*['"]?Content-Security-Policy['"]?/i.test(tag)) return '';

  let out = tag;

  // Rewrite meta refresh
  if (/^<meta\b[^>]*http-equiv\s*=\s*['"]?refresh['"]?/i.test(out)) {
    out = out.replace(
      /(content\s*=\s*['"][^'"]*url\s*=\s*)([^'";\s]+)(['"])/gi,
      (_m, pre: string, urlPart: string, post: string) =>
        `${pre}${resolveAndProxyUrl(urlPart, effectiveBase, true)}${post}`
    );
  }

  // Strip SRI integrity, nonce, and crossorigin traps
  out = out.replace(/\s+integrity\s*=\s*(['"])[^'"]*\1/gi, '');
  out = out.replace(/\s+nonce\s*=\s*(['"])[^'"]*\1/gi, '');
  out = out.replace(/\s+crossorigin(?:\s*=\s*(['"])[^'"]*\1)?/gi, '');

  // Ensure nested <iframe> elements run cleanly inside Vela's iframe proxy (strip restrictive sandbox/csp/credentialless, normalize allow origins, & rewrite srcdoc)
  if (/^<iframe\b/i.test(out)) {
    out = out.replace(/\s+(?:sandbox|csp|credentialless)(?:\s*=\s*(?:(['"])[^'"]*\1|[^\s>]+))?/gi, '');
    out = out.replace(
      /(\sallow\s*=\s*)(['"])([\s\S]*?)\2/gi,
      (_m, prefix: string, quote: string, rawAllow: string) =>
        `${prefix}${quote}${rawAllow.replace(/https?:\/\/[^\s;,]+/gi, "'self'")}${quote}`
    );
    if (srcdocDepth < 2) {
      out = out.replace(
        /(\ssrcdoc\s*=\s*)(['"])([\s\S]*?)\2/gi,
        (_m, prefix: string, quote: string, rawVal: string) => {
          const decoded = decodeBasicHtmlEntities(rawVal);
          const rewrittenDoc = rewriteHtml(decoded, effectiveBase, runtimeContext, srcdocDepth + 1);
          const escaped =
            quote === "'"
              ? rewrittenDoc.replace(/&/g, '&amp;').replace(/'/g, '&#39;')
              : rewrittenDoc.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
          return `${prefix}${quote}${escaped}${quote}`;
        }
      );
    }
  }

  // Rewrite <object data="...">
  if (/^<object\b/i.test(out)) {
    out = out.replace(
      /(\sdata\s*=\s*)(['"])(.*?)\2/gi,
      (_m, prefix: string, quote: string, val: string) =>
        `${prefix}${quote}${resolveAndProxyUrl(val, effectiveBase, true)}${quote}`
    );
    out = out.replace(
      /(\sdata\s*=\s*)([^"'\s>]+)/gi,
      (_m, prefix: string, val: string) =>
        `${prefix}"${resolveAndProxyUrl(val, effectiveBase, true)}"`
    );
  }

  // Rewrite quoted URL attributes
  out = out.replace(
    /(\s(?:href|src|action|poster|data-src|data-href)\s*=\s*)(['"])(.*?)\2/gi,
    (_m, prefix: string, quote: string, val: string) =>
      `${prefix}${quote}${resolveAndProxyUrl(val, effectiveBase, true)}${quote}`
  );

  // Rewrite unquoted URL attributes (e.g. href=/search?q=hi)
  out = out.replace(
    /(\s(?:href|src|action|poster)\s*=\s*)([^"'\s>]+)/gi,
    (_m, prefix: string, val: string) =>
      `${prefix}"${resolveAndProxyUrl(val, effectiveBase, true)}"`
  );

  // Rewrite srcset
  out = out.replace(
    /(\ssrcset\s*=\s*)(['"])(.*?)\2/gi,
    (_m, prefix: string, quote: string, val: string) =>
      `${prefix}${quote}${rewriteSrcset(val, effectiveBase)}${quote}`
  );

  // Keep links inside proxy frame
  out = out.replace(/\starget\s*=\s*(['"])(_blank|_top|_parent)\1/gi, ' target="_self"');

  // Rewrite inline styles with url(...)
  out = out.replace(
    /(\sstyle\s*=\s*)(['"])([\s\S]*?)\2/gi,
    (_m, prefix: string, quote: string, cssBody: string) => {
      if (!cssBody.includes('url(')) return `${prefix}${quote}${cssBody}${quote}`;
      return `${prefix}${quote}${rewriteCssUrls(cssBody, effectiveBase)}${quote}`;
    }
  );

  // Rewrite inline event handlers (e.g. onclick="window.location.href='/math.html';") so navigations stay inside Vela
  out = out.replace(
    /(\son[a-z]+\s*=\s*)(['"])([\s\S]*?)\2/gi,
    (_m, prefix: string, quote: string, handlerBody: string) => {
      if (
        !handlerBody.includes('location') &&
        !handlerBody.includes('.origin') &&
        !handlerBody.includes('top') &&
        !handlerBody.includes('parent')
      ) {
        return `${prefix}${quote}${handlerBody}${quote}`;
      }
      const decoded = decodeBasicHtmlEntities(handlerBody);
      const rewrittenJs = rewriteJs(decoded);
      const escaped =
        quote === "'"
          ? rewrittenJs.replace(/&/g, '&amp;').replace(/'/g, '&#39;')
          : rewrittenJs.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      return `${prefix}${quote}${escaped}${quote}`;
    }
  );

  return out;
}

function isExecutableInlineScriptTag(openTag: string): boolean {
  if (/\bsrc\s*=/i.test(openTag)) return false;
  const typeMatch = openTag.match(/\btype\s*=\s*(?:(['"])(.*?)\1|([^\s>]+))/i);
  if (!typeMatch) return true;
  const typeVal = (typeMatch[2] ?? typeMatch[3] ?? '').trim().toLowerCase();
  if (!typeVal) return true;
  return (
    typeVal === 'module' ||
    typeVal.includes('javascript') ||
    typeVal.includes('ecmascript')
  );
}

function rewriteHtml(
  html: string,
  finalUrl: string,
  runtimeContext?: { sid?: string; clientCookies?: string },
  srcdocDepth = 0
): string {
  let effectiveBase = finalUrl;
  const baseMatch = html.match(/<base\b[^>]*\bhref\s*=\s*(['"])(.*?)\1[^>]*>/i);
  if (baseMatch && baseMatch[2]) {
    try {
      effectiveBase = new URL(decodeBasicHtmlEntities(baseMatch[2]), finalUrl).toString();
    } catch {
      effectiveBase = finalUrl;
    }
  }

  const parsedFinal = new URL(finalUrl);

  // Quote-safe, tag-scoped single-pass HTML rewriter: handles '>' inside srcdoc="..." cleanly and never mangles text/JSON-LD/inline JS
  let out = html.replace(
    /(<script\b(?:[^>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)(<\/script>)|(<style\b(?:[^>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)(<\/style>)|(<!--[\s\S]*?-->)|(<\/?[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*>)/gi,
    (
      match: string,
      scriptOpen?: string,
      scriptBody?: string,
      scriptClose?: string,
      styleOpen?: string,
      styleBody?: string,
      styleClose?: string,
      comment?: string,
      otherTag?: string
    ) => {
      if (comment !== undefined) return comment;
      if (scriptOpen !== undefined && scriptClose !== undefined) {
        const body = scriptBody || '';
        // Strip known click-hijacking popunder ad scripts (e.g. Rook's hai8g.com / abscloud.org)
        if (
          /(?:hai8g\.com|abscloud\.org|popads\.net|profitablecpmrate\.com)/i.test(scriptOpen) ||
          /(?:hai8g\.com|abscloud\.org)/i.test(body)
        ) {
          return '';
        }
        const cleanOpen = rewriteHtmlTagAttributes(scriptOpen, effectiveBase, runtimeContext, srcdocDepth);
        const cleanBody =
          body.trim().length > 0 && isExecutableInlineScriptTag(cleanOpen)
            ? rewriteJs(body)
            : body;
        return `${cleanOpen}${cleanBody}${scriptClose}`;
      }
      if (styleOpen !== undefined && styleClose !== undefined) {
        const cleanOpen = rewriteHtmlTagAttributes(styleOpen, effectiveBase, runtimeContext, srcdocDepth);
        const cleanCss = rewriteCssUrls(styleBody || '', effectiveBase);
        return `${cleanOpen}${cleanCss}${styleClose}`;
      }
      if (otherTag !== undefined) {
        if (otherTag.startsWith('</')) return otherTag;
        return rewriteHtmlTagAttributes(otherTag, effectiveBase, runtimeContext, srcdocDepth);
      }
      return match;
    }
  );

  // Site-specific resilience & turbo optimization for nowgg.fun:
  // 1) On nowgg.fun launcher pages (if explicitly opened via ?launcher=1), fall back to /ip when WebRTC STUN is blocked
  // 2) On *.ip.nowgg.fun cloud gaming pages, strip 17.6MB loading video, trackers, CPU-thrashing polling loops & uncaught TypeErrors
  if (parsedFinal.hostname === 'nowgg.fun' && out.includes('getFirstOctet().then(') && out.includes('openscreen(1)')) {
    out = out.replace(
      /else\s*\{\s*closescreen\(0\)\s*;?\s*openscreen\(1\)\s*;?\s*\}/,
      `else { fetch('/ip').then(function(r){ return r.text(); }).then(function(t){ var oct = (t || '').trim(); if (!/^\\d{1,3}$/.test(oct)) oct = '73'; sessionStorage.setItem('prefix', oct); closescreen(0); launch(); }).catch(function(){ sessionStorage.setItem('prefix', '73'); closescreen(0); launch(); }); }`
    );
  } else if (/\.ip\.nowgg\.fun$/i.test(parsedFinal.hostname)) {
    out = optimizeNowggGameHtml(out, parsedFinal);
  }

  const sidAttr = runtimeContext?.sid ? ` data-vela-sid="${escapeHtml(runtimeContext.sid)}"` : '';
  const cookiesAttr = runtimeContext?.clientCookies
    ? ` data-vela-cookies="${escapeHtml(runtimeContext.clientCookies)}"`
    : '';
  const baseAttr = baseMatch && baseMatch[2]
    ? ` data-vela-base="${escapeHtml(effectiveBase)}"`
    : '';
  const runtimeTag = `<script src="/__vela__/runtime.js?v=11" data-vela-url="${escapeHtml(finalUrl)}" data-vela-origin="${escapeHtml(parsedFinal.origin)}"${baseAttr}${sidAttr}${cookiesAttr}></script>`;
  if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, (match) => `${match}\n${runtimeTag}`);
  } else if (/<html\b[^>]*>/i.test(out)) {
    out = out.replace(/<html\b[^>]*>/i, (match) => `${match}\n<head>${runtimeTag}</head>`);
  } else {
    out = `${runtimeTag}\n${out}`;
  }

  return out;
}

function getSelfHostnames(req: Request): Set<string> {
  const hosts = new Set<string>();
  const addRaw = (raw: string | undefined) => {
    if (!raw) return;
    for (const part of raw.split(',')) {
      const cleaned = part.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
      if (cleaned) hosts.add(cleaned);
    }
  };
  addRaw(req.hostname);
  addRaw(typeof req.headers.host === 'string' ? req.headers.host : undefined);
  addRaw(
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host']
      : undefined
  );
  if (process.env.APP_URL) {
    try {
      hosts.add(new URL(process.env.APP_URL).hostname.toLowerCase());
    } catch {
      // Ignore malformed env var
    }
  }
  return hosts;
}

function extractRefererTargetInfo(
  req: Request,
  selfHosts: Set<string>
): { origin: string; fullUrl: string } | null {
  const referer = req.headers.referer;
  if (!referer) return null;
  try {
    const parsedRef = new URL(referer);
    if (!parsedRef.pathname.startsWith('/p/')) return null;
    const parts = parsedRef.pathname.split('/');
    if (!parts[2]) return null;
    const decoded = decodeBase64Url(parts[2]);
    const parsedOrig = new URL(decoded);
    if (parsedOrig.protocol !== 'http:' && parsedOrig.protocol !== 'https:') return null;
    if (selfHosts.has(parsedOrig.hostname.toLowerCase())) return null;
    const restPath = '/' + parts.slice(3).join('/');
    return {
      origin: parsedOrig.origin,
      fullUrl: `${parsedOrig.origin}${restPath}${parsedRef.search}`,
    };
  } catch {
    return null;
  }
}

function extractRefererTargetOrigin(req: Request, selfHosts: Set<string>): string | null {
  return extractRefererTargetInfo(req, selfHosts)?.origin ?? null;
}

const BLOCKED_UPSTREAM_REQ_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'cookie',
  'content-length',
  'origin',
  'referer',
  'accept-encoding',
  'via',
  'forwarded',
  'true-client-ip',
  'user-agent',
  'x-real-ip',
  'x-vela-sid',
  'x-vela-referer',
  'if-none-match',
  'if-modified-since',
]);

const BLOCKED_RESPONSE_HEADERS = new Set([
  'set-cookie',
  'content-security-policy',
  'content-security-policy-report-only',
  'x-frame-options',
  'strict-transport-security',
  'cross-origin-embedder-policy',
  'cross-origin-opener-policy',
  'cross-origin-opener-policy-report-only',
  'cross-origin-resource-policy',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'public-key-pins',
  'report-to',
  'reporting-endpoints',
  'nel',
  'clear-site-data',
  'alt-svc',
  'access-control-allow-origin',
  'access-control-allow-credentials',
  'access-control-allow-headers',
  'access-control-allow-methods',
  'access-control-expose-headers',
  'x-content-type-options',
  'x-powered-by',
  'x-xss-protection',
]);

function isSafeCustomHeaderName(lowerName: string): boolean {
  if (!/^[a-z0-9-]+$/.test(lowerName) || lowerName.length > 64) return false;
  if (BLOCKED_UPSTREAM_REQ_HEADERS.has(lowerName)) return false;
  if (
    lowerName.startsWith('sec-') ||
    lowerName.startsWith('cf-') ||
    lowerName.startsWith('proxy-') ||
    lowerName.startsWith('x-forwarded-') ||
    lowerName.startsWith('x-cloud-') ||
    lowerName.startsWith('x-vela-')
  ) {
    return false;
  }
  // Forward legitimate application headers including Google-Accounts-XSRF, X-Same-Domain, X-Goog-*, X-CSRF-Token, Roblox-*, Authorization, etc.
  return true;
}

interface ProxyRequestOptions {
  refererOriginOverride?: string | null;
  refererUrlOverride?: string | null;
  destOverride?: string;
  modeOverride?: string;
  isBare?: boolean;
}

function buildBotWallRecoveryBanner(targetUrl: string, status: number): string {
  let host = targetUrl;
  try {
    host = new URL(targetUrl).hostname;
  } catch {
    // Keep raw target
  }
  const searchHref = `/api/search?q=${encodeURIComponent(host)}`;
  return `<div id="__vela_wall_notice__" style="position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#11141B;color:#f4f4f5;border-bottom:1px solid rgba(16,185,129,0.4);padding:10px 16px;font-family:system-ui,-apple-system,sans-serif;font-size:13px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;box-shadow:0 4px 16px rgba(0,0,0,0.45)"><div style="display:flex;align-items:center;gap:8px"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#f59e0b"></span><span><strong>${escapeHtml(host)}</strong> returned a security check (HTTP ${status}). Cloud proxy IPs are occasionally rate-limited by site firewalls.</span></div><div style="display:flex;align-items:center;gap:8px"><button type="button" onclick="(function(btn){btn.disabled=true;btn.textContent='Resetting...';fetch('/api/proxy-session/reset',{method:'POST',credentials:'same-origin'}).finally(function(){window.location.reload();});})(this)" style="background:#10b981;color:#fff;border:none;border-radius:6px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer">Retry Fresh Session</button><a href="${escapeHtml(searchHref)}" style="background:#1e293b;color:#e4e4e7;text-decoration:none;border:1px solid rgba(255,255,255,0.12);border-radius:6px;padding:5px 10px;font-size:12px;font-weight:500">Search in Vela</a><button type="button" onclick="var el=document.getElementById('__vela_wall_notice__');if(el)el.remove();" style="background:transparent;color:#a1a1aa;border:none;font-size:16px;cursor:pointer;padding:2px 6px" aria-label="Dismiss">&times;</button></div></div>`;
}

function buildAuthRecoveryBanner(targetUrl: string): string {
  const robloxLoginProxy = buildPathProxyUrl('https://www.roblox.com/login');
  return `<div id="__vela_wall_notice__" style="position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#11141B;color:#f4f4f5;border-bottom:1px solid rgba(16,185,129,0.45);padding:10px 16px;font-family:system-ui,-apple-system,sans-serif;font-size:13px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;box-shadow:0 4px 16px rgba(0,0,0,0.45)"><div style="display:flex;align-items:center;gap:8px"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981"></span><span>Google sometimes restricts third-party OAuth sign-in from shared cloud proxy IPs. Try retrying with a fresh session or signing in directly with your site username &amp; password.</span></div><div style="display:flex;align-items:center;gap:8px"><button type="button" onclick="(function(btn){btn.disabled=true;btn.textContent='Resetting...';fetch('/api/proxy-session/reset',{method:'POST',credentials:'same-origin'}).finally(function(){window.location.reload();});})(this)" style="background:#10b981;color:#fff;border:none;border-radius:6px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer">Retry Fresh Session</button>${/roblox/i.test(targetUrl) ? `<a href="${escapeHtml(robloxLoginProxy)}" style="background:#1e293b;color:#e4e4e7;text-decoration:none;border:1px solid rgba(255,255,255,0.12);border-radius:6px;padding:5px 10px;font-size:12px;font-weight:500">Roblox Direct Login</a>` : ''}<button type="button" onclick="var el=document.getElementById('__vela_wall_notice__');if(el)el.remove();" style="background:transparent;color:#a1a1aa;border:none;font-size:16px;cursor:pointer;padding:2px 6px" aria-label="Dismiss">&times;</button></div></div>`;
}

const RESTRICTED_LINK_SUBSTRINGS = ['porn'];

function containsRestrictedLinkWord(raw: string): boolean {
  let decoded = raw;
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  const lowerRaw = raw.toLowerCase();
  const lowerDecoded = decoded.toLowerCase();
  return RESTRICTED_LINK_SUBSTRINGS.some(
    (term) => lowerRaw.includes(term) || lowerDecoded.includes(term)
  );
}

function renderRestrictedLinkHtml(): string {
  return '<!doctype html><html><head><meta charset="utf-8"><title>Restricted Link — adamx</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0A0C10;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif;padding:24px"><div style="max-width:440px;width:100%;background:#11141B;border:1px solid rgba(244,63,94,0.35);border-radius:16px;padding:28px;box-sizing:border-box"><div style="display:inline-flex;align-items:center;gap:8px;color:#fb7185;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:10px">Restricted Content</div><h2 style="margin:0 0 10px;font-size:19px;font-weight:700;color:#fafafa">This link is blocked in adamx</h2><p style="margin:0;font-size:14px;color:#a1a1aa;line-height:1.55">Links or searches containing restricted terms cannot be opened through the adamx proxy.</p></div></body></html>';
}

async function handleProxyRequest(
  req: Request,
  res: Response,
  rawTarget: string,
  options: ProxyRequestOptions = {}
): Promise<void> {
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(req.method)) {
    res.status(405).json({ error: 'Method not supported by proxy' });
    return;
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (containsRestrictedLinkWord(rawTarget)) {
    res
      .status(403)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .setHeader('Cache-Control', 'no-store')
      .send(renderRestrictedLinkHtml());
    return;
  }

  const selfHosts = getSelfHostnames(req);
  const refererInfo = extractRefererTargetInfo(req, selfHosts);
  const refererTargetOrigin =
    options.refererOriginOverride !== undefined
      ? options.refererOriginOverride
      : (refererInfo?.origin ?? null);
  const refererTargetUrl =
    options.refererUrlOverride !== undefined
      ? options.refererUrlOverride
      : (refererInfo?.fullUrl ?? null);

  // Prevent self-proxy loops & Cloud Run login redirects:
  // If target points back to our own app host, remap using Referer's real origin or reject cleanly.
  let effectiveTarget = rawTarget;
  try {
    const parsedInitial = new URL(rawTarget);
    if (selfHosts.has(parsedInitial.hostname.toLowerCase())) {
      if (refererTargetOrigin && !/^\/(p|api|__vela__|vs)\//.test(parsedInitial.pathname)) {
        effectiveTarget = `${refererTargetOrigin}${parsedInitial.pathname}${parsedInitial.search}`;
      } else {
        res
          .status(400)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .send(
            '<!doctype html><html><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0A0C10;color:#e4e4e7;font-family:system-ui,sans-serif;padding:24px"><div style="max-width:420px;background:#11141B;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:24px"><h2 style="margin:0 0 8px;font-size:17px">Redirect loop prevented</h2><p style="margin:0;font-size:14px;color:#a1a1aa;line-height:1.5">This page tried to redirect back to the Vela proxy host. Use the back button or open another site from the address bar.</p></div></body></html>'
          );
        return;
      }
    }
  } catch {
    // Let validateExternalUrl report invalid URL cleanly
  }

  if (containsRestrictedLinkWord(effectiveTarget)) {
    res
      .status(403)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .setHeader('Cache-Control', 'no-store')
      .send(renderRestrictedLinkHtml());
    return;
  }

  // Intercept nested proxy prefixes from embedded proxy browsers (Rook /m/, StudyLoft /cdn/,
  // StudyGate /studygate/k/, Fern /lcxkv7/, generic Scramjet/UV) and route silently via adamx /p/.
  const tryDecodeEmbeddedTarget = (rawTail: string, allowBase64Url = false): string | null => {
    const cleaned = rawTail.trim().replace(/^\/+/, '');
    if (!cleaned) return null;
    const candidates: string[] = [];
    try {
      candidates.push(decodeURIComponent(cleaned));
    } catch {
      candidates.push(cleaned);
    }
    try {
      const dbl = decodeURIComponent(candidates[0]);
      if (dbl !== candidates[0]) candidates.push(dbl);
    } catch {
      // Ignore
    }
    // Ultraviolet XOR-2 decode fallback
    try {
      const base = candidates[0];
      let xored = '';
      for (let i = 0; i < base.length; i++) {
        xored += i % 2 === 1 ? String.fromCharCode(base.charCodeAt(i) ^ 2) : base[i];
      }
      if (/^https?:\/\//i.test(xored)) candidates.push(xored);
    } catch {
      // Ignore
    }
    // Base64URL decode fallback (used by Fern lcxkv7/)
    if (allowBase64Url) {
      const b64Part = cleaned.split(/[?#]/)[0];
      try {
        const norm = b64Part.replace(/-/g, '+').replace(/_/g, '/');
        const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
        const dec = Buffer.from(norm + pad, 'base64').toString('utf-8').trim();
        if (/^https?:\/\//i.test(dec)) candidates.push(dec);
      } catch {
        // Ignore
      }
    }
    for (const cand of candidates) {
      const trimmed = cand.trim();
      if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) continue;
      try {
        const parsed = new URL(trimmed);
        if (
          (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
          parsed.hostname.includes('.') &&
          !selfHosts.has(parsed.hostname.toLowerCase())
        ) {
          return parsed.toString();
        }
      } catch {
        // Try next candidate
      }
    }
    return null;
  };

  let nestedProxyTarget: string | null = null;
  try {
    const parsedEff = new URL(effectiveTarget);
    const effHost = parsedEff.hostname.toLowerCase();
    const effPath = parsedEff.pathname;
    const effTailWithQuery = `${effPath}${parsedEff.search}`;

    // 1) Fern (ilybull.s3) SW bootstrapper index.svg -> redirect straight to the live Fern app HTML
    if (
      req.method === 'GET' &&
      effHost === 'ilybull.s3.dualstack.us-east-1.amazonaws.com' &&
      /^\/index\.svg$/i.test(effPath)
    ) {
      res.redirect(302, buildPathProxyUrl('https://cdn.jsdelivr.net/gh/frnlol/frn@main/b/index.html'));
      return;
    }

    // 2) Rook / Maple (/m/<ctrl>/<frame>/<encoded>, /m/<id>/<encoded>, or /m/<encoded>)
    const rookMatch = effTailWithQuery.match(/^\/m\/(?:[A-Za-z0-9_-]{2,64}\/){0,3}(.+)$/);
    if (rookMatch && (effHost === 'rook.us-lax-4.linodeobjects.com' || /^https?(?::\/\/|%3a%2f%2f)/i.test(rookMatch[1]))) {
      nestedProxyTarget = tryDecodeEmbeddedTarget(rookMatch[1], true);
    }

    // 3) StudyLoft / Kite (/cdn/<encoded> or /cdn/<id>/<encoded>)
    if (!nestedProxyTarget) {
      const kiteMatch = effTailWithQuery.match(/^\/cdn\/(?:[A-Za-z0-9_-]{2,64}\/){0,2}(.+)$/);
      if (kiteMatch && (effHost === 'studyloft.us-lax-4.linodeobjects.com' || /^https?(?::\/\/|%3a%2f%2f)/i.test(kiteMatch[1]))) {
        nestedProxyTarget = tryDecodeEmbeddedTarget(kiteMatch[1], true);
      }
    }

    // 4) StudyGate (/studygate/k/<encoded> or /k/<encoded>)
    if (!nestedProxyTarget) {
      const sgMatch = effTailWithQuery.match(/^\/(?:studygate\/)?k\/(?:[A-Za-z0-9_-]{2,64}\/){0,2}(.+)$/);
      if (sgMatch && (effPath.startsWith('/studygate/k/') || effHost === 'us-lax-4.linodeobjects.com')) {
        nestedProxyTarget = tryDecodeEmbeddedTarget(sgMatch[1], true);
      }
    }

    // 5) Fern (/<any-prefix>/lcxkv7/<ctrl>/<frame>/<b64> or /lcxkv7/<encoded>)
    if (!nestedProxyTarget) {
      const fernMatch = effTailWithQuery.match(/^(?:\/[^?#]*?)?\/lcxkv7\/(?:[A-Za-z0-9_-]{2,64}\/){0,3}(.+)$/);
      if (fernMatch) {
        nestedProxyTarget = tryDecodeEmbeddedTarget(fernMatch[1], true);
      }
    }

    // 6) Generic Scramjet / UV embedded proxy paths
    if (!nestedProxyTarget) {
      const genericMatch = effTailWithQuery.match(/^\/(?:scramjet|uv\/service|service)\/(?:[A-Za-z0-9_-]{2,64}\/){0,2}(.+)$/);
      if (genericMatch) {
        nestedProxyTarget = tryDecodeEmbeddedTarget(genericMatch[1], true);
      }
    }
  } catch {
    // Ignore URL parse errors
  }

  // Helper: intercept CAPTCHA-gated search engines (Google Search / Google Verification /sorry/ / DuckDuckGo / Brave / Startpage)
  // and route them through the built-in CAPTCHA-free search results page.
  const resolveSearchInterceptRedirect = (targetUrl: string, refUrl?: string | null): string | null => {
    try {
      const u = new URL(targetUrl);
      if (u.searchParams.get('raw_proxy') === '1') return null;
      const host = u.hostname.toLowerCase();
      const pathname = u.pathname.toLowerCase();
      let q = '';
      if (
        (host === 'www.google.com' || host === 'google.com' || /^www\.google\.[a-z.]{2,6}$/.test(host)) &&
        (pathname === '/search' || pathname.startsWith('/sorry') || pathname.startsWith('/httpservice/retry'))
      ) {
        q = (u.searchParams.get('q') || '').trim();
        if (!q) {
          const cont = u.searchParams.get('continue') || '';
          if (cont) {
            try {
              const cp = new URL(cont);
              q = (cp.searchParams.get('q') || '').trim();
            } catch {
              // Ignore invalid continue param
            }
          }
        }
        if (!q && refUrl) {
          try {
            const rp = new URL(refUrl);
            q = (rp.searchParams.get('q') || '').trim();
          } catch {
            // Ignore invalid referer
          }
        }
      } else if (
        (host === 'duckduckgo.com' ||
          host === 'www.duckduckgo.com' ||
          host === 'html.duckduckgo.com' ||
          host === 'lite.duckduckgo.com') &&
        !pathname.startsWith('/ac/') &&
        (pathname === '/' || pathname === '/html/' || pathname === '/html' || pathname === '/lite/' || pathname === '/lite')
      ) {
        q = (u.searchParams.get('q') || '').trim();
      } else if (host === 'search.brave.com' && pathname === '/search') {
        q = (u.searchParams.get('q') || '').trim();
      } else if (
        (host === 'www.startpage.com' || host === 'startpage.com') &&
        (pathname === '/sp/search' || pathname === '/do/search' || pathname === '/do/dsearch')
      ) {
        q = (u.searchParams.get('query') || u.searchParams.get('q') || '').trim();
      }
      if (!q) return null;
      if (containsRestrictedLinkWord(q)) return null;
      return `/api/search?q=${encodeURIComponent(q.slice(0, 200))}`;
    } catch {
      return null;
    }
  };

  if (nestedProxyTarget) {
    if (containsRestrictedLinkWord(nestedProxyTarget)) {
      res
        .status(403)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send(renderRestrictedLinkHtml());
      return;
    }
    const destHintNested = (options.destOverride || String(req.headers['sec-fetch-dest'] || '')).toLowerCase();
    const modeHintNested = (options.modeOverride || String(req.headers['sec-fetch-mode'] || '')).toLowerCase();
    const acceptNested = String(req.headers.accept || '').toLowerCase();
    const isNestedPageNav =
      req.method === 'GET' &&
      (modeHintNested === 'navigate' ||
        destHintNested === 'document' ||
        destHintNested === 'iframe' ||
        (!destHintNested && (acceptNested.includes('text/html') || acceptNested === '*/*' || !acceptNested)));
    if (isNestedPageNav) {
      const nestedYt = resolveYoutubeInterceptRedirect(nestedProxyTarget);
      if (nestedYt) {
        res.redirect(302, nestedYt);
        return;
      }
      const nestedSearch = resolveSearchInterceptRedirect(nestedProxyTarget, refererTargetUrl);
      if (nestedSearch) {
        res.redirect(302, nestedSearch);
        return;
      }
      if (!options.isBare) {
        res.redirect(302, buildPathProxyUrl(nestedProxyTarget));
        return;
      }
    }
    effectiveTarget = nestedProxyTarget;
  }

  // Intercept YouTube & CAPTCHA-gated Search page navigations to prevent Google Verification, DDG bot walls & malformed SPA errors
  if (req.method === 'GET') {
    const destHint = (options.destOverride || String(req.headers['sec-fetch-dest'] || '')).toLowerCase();
    const modeHint = (options.modeOverride || String(req.headers['sec-fetch-mode'] || '')).toLowerCase();
    const acceptHdr = String(req.headers.accept || '').toLowerCase();
    const isPageNav =
      modeHint === 'navigate' ||
      destHint === 'document' ||
      destHint === 'iframe' ||
      (!destHint && (acceptHdr.includes('text/html') || acceptHdr === '*/*' || !acceptHdr));
    if (isPageNav) {
      const ytRedirect = resolveYoutubeInterceptRedirect(effectiveTarget);
      if (ytRedirect) {
        res.redirect(302, ytRedirect);
        return;
      }
      const searchRedirect = resolveSearchInterceptRedirect(effectiveTarget, refererTargetUrl);
      if (searchRedirect) {
        res.redirect(302, searchRedirect);
        return;
      }
      const nowggJump = await resolveNowggDirectJump(req, effectiveTarget);
      if (nowggJump) {
        if (req.path === '/api/bare') {
          // Single-hop SW navigation jump: vela-sw.js sees X-Vela-Final-Url and immediately 302s the iframe without double-fetching HTML
          res.status(200);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('X-Vela-Final-Url', nowggJump.targetUrl);
          res.setHeader('Cache-Control', 'no-store');
          res.send('');
          return;
        }
        res.redirect(302, nowggJump.proxyPath);
        return;
      }
    }
    const bloatShortCircuit = shouldShortCircuitNowggBloat(effectiveTarget, refererTargetOrigin);
    if (bloatShortCircuit) {
      res.status(bloatShortCircuit.status);
      if (bloatShortCircuit.contentType) {
        res.setHeader('Content-Type', bloatShortCircuit.contentType);
      }
      res.setHeader('Cache-Control', 'public, max-age=86400');
      if (bloatShortCircuit.body !== undefined) res.send(bloatShortCircuit.body);
      else res.end();
      return;
    }
    if (isCacheableNowggStaticAsset(effectiveTarget)) {
      const cachedAsset = getCachedNowggAsset(effectiveTarget);
      if (cachedAsset) {
        res.status(cachedAsset.status);
        res.setHeader('Content-Type', cachedAsset.contentType);
        res.setHeader('X-Vela-Final-Url', cachedAsset.finalUrl);
        res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
        res.send(cachedAsset.body);
        return;
      }
    }

    // Fallback synthesis for data.jsdelivr.net GitHub package file listings (which can return 502 via some upstream routes)
    const jsdGhMatch = effectiveTarget.match(
      /^https:\/\/data\.jsdelivr\.net\/v1\/packages\/gh\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)(?:@([A-Za-z0-9._/-]+))?(?:\?.*)?$/
    );
    if (jsdGhMatch) {
      const ghOwner = jsdGhMatch[1];
      const ghRepo = jsdGhMatch[2];
      const ghRef = jsdGhMatch[3] || 'main';
      try {
        const ghTreeResp = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(ghOwner)}/${encodeURIComponent(ghRepo)}/git/trees/${encodeURIComponent(ghRef)}?recursive=1`,
          {
            headers: {
              Accept: 'application/vnd.github+json',
              'User-Agent': 'Vela-Workspace/1.0',
            },
            signal: AbortSignal.timeout(10000),
          }
        );
        if (ghTreeResp.ok) {
          const treeData = (await ghTreeResp.json()) as {
            tree?: Array<{ path?: string; type?: string; size?: number }>;
          };
          const files = (treeData.tree || [])
            .filter((item) => item && item.type === 'blob' && typeof item.path === 'string')
            .map((item) => ({
              name: `/${item.path}`,
              size: typeof item.size === 'number' ? item.size : 0,
            }));
          res
            .status(200)
            .setHeader('Content-Type', 'application/json; charset=utf-8')
            .setHeader('Cache-Control', 'public, max-age=300')
            .setHeader('X-Vela-Final-Url', effectiveTarget)
            .json({
              type: 'gh',
              name: `${ghOwner}/${ghRepo}`,
              version: ghRef,
              default: '/index.html',
              files,
            });
          return;
        }
      } catch {
        // Fall through to normal upstream fetch
      }
    }
  }

  try {
    const session = getOrCreateProxySession(req, res);

    // Preserve the user's real browser User-Agent & Sec-CH-UA* headers so client JS fingerprints (e.g. Google BotGuard / Roblox Arkose) match HTTP headers
    const incomingUa =
      typeof req.headers['user-agent'] === 'string' &&
      req.headers['user-agent'].length <= 512 &&
      !/[\r\n]/.test(req.headers['user-agent'])
        ? req.headers['user-agent']
        : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

    const forwardHeaders: Record<string, string> = {
      'User-Agent': incomingUa,
      Accept:
        typeof req.headers.accept === 'string'
          ? req.headers.accept
          : 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language':
        typeof req.headers['accept-language'] === 'string'
          ? req.headers['accept-language']
          : 'en-US,en;q=0.9',
    };

    // Forward real client-hint headers if provided by the user's browser, otherwise match fallback UA
    const chHeaders = ['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'sec-ch-ua-full-version-list', 'sec-ch-ua-arch', 'sec-ch-ua-bitness', 'sec-ch-ua-model', 'sec-ch-ua-platform-version'];
    let hasClientHints = false;
    for (const chKey of chHeaders) {
      const chVal = req.headers[chKey];
      if (typeof chVal === 'string' && chVal.length <= 512 && !/[\r\n]/.test(chVal)) {
        forwardHeaders[chKey] = chVal;
        hasClientHints = true;
      }
    }
    if (!hasClientHints && incomingUa.includes('Chrome/134')) {
      forwardHeaders['Sec-CH-UA'] = '"Chromium";v="134", "Not:A-Brand";v="24", "Google Chrome";v="134"';
      forwardHeaders['Sec-CH-UA-Mobile'] = '?0';
      forwardHeaders['Sec-CH-UA-Platform'] = '"Windows"';
    }

    // Forward safe application headers (Google-Accounts-XSRF, X-Same-Domain, X-Goog-*, X-CSRF-Token, Roblox-*, range, content-type, authorization, etc.)
    for (const [rawKey, rawVal] of Object.entries(req.headers)) {
      const lower = rawKey.toLowerCase();
      if (!isSafeCustomHeaderName(lower)) continue;
      if (lower === 'content-type' && (req.method === 'GET' || req.method === 'HEAD')) continue;
      const val = Array.isArray(rawVal) ? rawVal.join(', ') : rawVal;
      if (typeof val === 'string' && val.length <= 8192 && !/[\r\n]/.test(val)) {
        if (lower === 'next-url' && val.startsWith('/p/')) {
          const segs = val.split('/');
          const cleanPath = '/' + segs.slice(3).join('/');
          forwardHeaders[rawKey] = cleanPath || '/';
        } else {
          forwardHeaders[rawKey] = val;
        }
      }
    }

    const bodyBuffer =
      req.method !== 'GET' && req.method !== 'HEAD' && Buffer.isBuffer(req.body) && req.body.length > 0
        ? req.body
        : undefined;

    const reqDest =
      options.destOverride ||
      (typeof req.headers['sec-fetch-dest'] === 'string' ? req.headers['sec-fetch-dest'] : undefined);
    const reqMode =
      options.modeOverride ||
      (typeof req.headers['sec-fetch-mode'] === 'string' ? req.headers['sec-fetch-mode'] : undefined);

    let isCrossOriginSubresource = false;
    if (refererTargetOrigin && reqDest !== 'document' && reqDest !== 'iframe') {
      try {
        isCrossOriginSubresource = new URL(effectiveTarget).origin !== refererTargetOrigin;
      } catch {
        isCrossOriginSubresource = false;
      }
    }

    const { response: upstream, finalUrl } = await safeFetch(effectiveTarget, {
      method: req.method,
      headers: forwardHeaders,
      body: bodyBuffer,
      session,
      blockedHosts: selfHosts,
      refererOrigin: refererTargetOrigin,
      refererUrl: refererTargetUrl,
      sendOrigin: Boolean(req.headers.origin) || isCrossOriginSubresource,
      fetchDest: reqDest,
      fetchMode: reqMode,
    });

    if (containsRestrictedLinkWord(finalUrl)) {
      upstream.body?.cancel?.().catch(() => {});
      res
        .status(403)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send(renderRestrictedLinkHtml());
      return;
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const contentTypeLower = contentType.toLowerCase();
    let finalPathnameLower = '';
    try {
      finalPathnameLower = new URL(finalUrl).pathname.toLowerCase();
    } catch {
      finalPathnameLower = '';
    }
    const isPlainTextCdnFile = contentTypeLower.startsWith('text/plain');
    const isSvgDocumentNav =
      contentTypeLower.includes('image/svg+xml') &&
      (reqDest === 'document' || reqDest === 'iframe' || reqMode === 'navigate' || !reqDest) &&
      Number(upstream.headers.get('content-length') || 0) <= 512 * 1024;
    const isHtml =
      contentTypeLower.includes('text/html') ||
      contentTypeLower.includes('application/xhtml+xml') ||
      (isPlainTextCdnFile && /\.(?:html?|xhtml)$/.test(finalPathnameLower));
    const isCss =
      contentTypeLower.includes('text/css') ||
      (isPlainTextCdnFile && /\.css$/.test(finalPathnameLower));
    const isJs =
      contentTypeLower.includes('javascript') ||
      contentTypeLower.includes('ecmascript') ||
      (isPlainTextCdnFile && /\.(?:m?js|cjs)$/.test(finalPathnameLower));
    const needsTextRewrite = isHtml || isCss || isJs || isSvgDocumentNav;

    // On direct /p/ GET HTML navigation for non-OAuth pages, if upstream redirected to a different origin (e.g. roblox.com -> www.roblox.com),
    // send a 302 redirect so the iframe's /p/<origin>/ URL matches the redirected host immediately.
    // Skip OAuth callback URLs so one-time authorization codes are never re-requested; runtime history.replaceState syncs the URL cleanly.
    if (
      !options.isBare &&
      isHtml &&
      req.method === 'GET' &&
      upstream.ok &&
      (reqDest === 'document' || reqDest === 'iframe' || !reqDest) &&
      !/[?&](?:code|token|ticket|state)=|oauth|callback/i.test(effectiveTarget)
    ) {
      try {
        const startParsed = new URL(effectiveTarget);
        const endParsed = new URL(finalUrl);
        const isDirSlashRedirect =
          startParsed.origin === endParsed.origin &&
          startParsed.pathname + '/' === endParsed.pathname;
        if (startParsed.origin !== endParsed.origin || isDirSlashRedirect) {
          const nextProxyPath = buildPathProxyUrl(finalUrl);
          if (nextProxyPath !== req.originalUrl) {
            res.redirect(302, nextProxyPath);
            return;
          }
        }
      } catch {
        // Continue serving HTML directly
      }
    }

    res.status(upstream.status);
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('X-Vela-Final-Url', finalUrl);

    const cacheableNowggStatic =
      req.method === 'GET' && upstream.ok && isCacheableNowggStaticAsset(finalUrl);

    // Pass through safe upstream headers; allow immutable caching for hashed NowGG static bundles
    upstream.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (BLOCKED_RESPONSE_HEADERS.has(lower) || lower === 'content-type') return;
      if (
        needsTextRewrite &&
        (lower === 'cache-control' || lower === 'etag' || lower === 'last-modified' || lower === 'expires')
      ) {
        return;
      }
      if (!/[\r\n]/.test(value)) {
        try {
          res.setHeader(key, value);
        } catch {
          // Skip invalid header
        }
      }
    });
    if (cacheableNowggStatic) {
      res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    } else if (needsTextRewrite) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }

    if (upstream.status === 204 || upstream.status === 304 || req.method === 'HEAD') {
      res.end();
      return;
    }

    // Zero-buffer streaming for video, audio, images, fonts, protobuf, JSON, WASM, and binary assets
    if (!needsTextRewrite) {
      res.setHeader('Content-Type', contentType);
      const rawLen = upstream.headers.get('content-length');
      const hasEncoding = Boolean(upstream.headers.get('content-encoding'));
      if (rawLen && !hasEncoding) {
        res.setHeader('Content-Length', rawLen);
      }
      if (upstream.body) {
        const nodeStream = Readable.fromWeb(
          upstream.body as Parameters<typeof Readable.fromWeb>[0]
        );
        req.on('close', () => {
          if (!res.writableEnded) {
            nodeStream.destroy();
          }
        });
        nodeStream.on('error', () => {
          if (!res.headersSent) {
            res.status(502).end();
          } else {
            res.end();
          }
        });
        nodeStream.pipe(res);
        return;
      }
      const fallbackBuf = Buffer.from(await upstream.arrayBuffer());
      res.send(fallbackBuf);
      return;
    }

    const contentLengthHeader = upstream.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_PROXY_BYTES) {
      res.status(413).send('Upstream resource exceeds maximum size limit');
      return;
    }

    const rawBuffer = Buffer.from(await upstream.arrayBuffer());
    if (rawBuffer.length > MAX_PROXY_BYTES) {
      res.status(413).send('Upstream resource exceeds maximum size limit');
      return;
    }

    if (isSvgDocumentNav) {
      const svgText = rawBuffer.toString('utf-8');
      // If this SVG is a Fern/Cherri SW bootstrapper, jump straight to its live HTML bundle
      if (svgText.includes('frnlol/frn@main') && svgText.includes('serviceWorker')) {
        res.redirect(302, buildPathProxyUrl('https://cdn.jsdelivr.net/gh/frnlol/frn@main/b/index.html'));
        return;
      }
      // If this SVG wraps an HTML page inside <foreignObject> (e.g. Rook index.svg), unwrap & rewrite as HTML
      const foreignMatch = svgText.match(/<foreignObject\b[^>]*>([\s\S]*?)<\/foreignObject>/i);
      if (foreignMatch && /<(?:html|body|iframe|script)\b/i.test(foreignMatch[1])) {
        const innerHtml = foreignMatch[1];
        const extractedHtml = /<html\b/i.test(innerHtml)
          ? innerHtml
          : `<!doctype html><html><head><meta charset="utf-8" /><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000;}</style></head><body>${innerHtml}</body></html>`;
        let clientCookies = '';
        try {
          clientCookies = buildCookieHeaderForTarget(session, new URL(finalUrl), true);
        } catch {
          // Leave empty
        }
        const rewrittenSvgHtml = rewriteHtml(extractedHtml, finalUrl, {
          sid: session.sid,
          clientCookies: clientCookies.slice(0, 4096),
        });
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(rewrittenSvgHtml);
        return;
      }
      // Regular standalone SVG image
      res.setHeader('Content-Type', contentType);
      res.send(rawBuffer);
      return;
    }

    if (isHtml) {
      const htmlText = rawBuffer.toString('utf-8');
      const isDocumentNav = reqDest === 'document' || reqDest === 'iframe' || reqMode === 'navigate' || !reqDest;
      const looksLikeHtmlMarkup = /<(?:!doctype\s+html|html|head|body|script|iframe|div|form|a|link|meta|style)\b/i.test(
        htmlText
      );
      if (!isDocumentNav && !looksLikeHtmlMarkup) {
        res.setHeader('Content-Type', contentType);
        res.send(rawBuffer);
        return;
      }
      let clientCookies = '';
      try {
        clientCookies = buildCookieHeaderForTarget(session, new URL(finalUrl), true);
      } catch {
        // Leave empty
      }
      let rewritten = rewriteHtml(htmlText, finalUrl, {
        sid: session.sid,
        clientCookies: clientCookies.slice(0, 4096),
      });
      if (
        (upstream.status === 403 || upstream.status === 429 || upstream.status === 503) &&
        isDocumentNav
      ) {
        const banner = buildBotWallRecoveryBanner(finalUrl, upstream.status);
        if (/<body\b[^>]*>/i.test(rewritten)) {
          rewritten = rewritten.replace(/<body\b[^>]*>/i, (m) => `${m}\n${banner}`);
        } else {
          rewritten = `${banner}\n${rewritten}`;
        }
      } else if (
        isDocumentNav &&
        /accounts\.google\.com\/.*\/signin\/rejected/i.test(finalUrl)
      ) {
        const authBanner = buildAuthRecoveryBanner(finalUrl);
        if (/<body\b[^>]*>/i.test(rewritten)) {
          rewritten = rewritten.replace(/<body\b[^>]*>/i, (m) => `${m}\n${authBanner}`);
        } else {
          rewritten = `${authBanner}\n${rewritten}`;
        }
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(rewritten);
      return;
    }

    if (isCss) {
      const cssText = rawBuffer.toString('utf-8');
      const rewrittenCss = rewriteCssUrls(cssText, finalUrl);
      const outBuf = Buffer.from(rewrittenCss, 'utf-8');
      if (cacheableNowggStatic && upstream.status === 200) {
        setCachedNowggAsset(effectiveTarget, {
          body: outBuf,
          contentType: 'text/css; charset=utf-8',
          status: 200,
          finalUrl,
        });
      }
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.send(outBuf);
      return;
    }

    if (isJs) {
      const jsText = rawBuffer.toString('utf-8');
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      const isWorkerScript =
        reqDest === 'worker' || reqDest === 'sharedworker' || reqDest === 'serviceworker';
      const outJs = isWorkerScript ? jsText : rewriteJs(jsText);
      const outBuf = Buffer.from(outJs, 'utf-8');
      if (cacheableNowggStatic && upstream.status === 200 && !isWorkerScript) {
        setCachedNowggAsset(effectiveTarget, {
          body: outBuf,
          contentType: 'application/javascript; charset=utf-8',
          status: 200,
          finalUrl,
        });
      }
      res.send(outBuf);
      return;
    }

    if (cacheableNowggStatic && upstream.status === 200 && rawBuffer.length <= 2 * 1024 * 1024) {
      setCachedNowggAsset(effectiveTarget, {
        body: rawBuffer,
        contentType,
        status: 200,
        finalUrl,
      });
    }
    res.setHeader('Content-Type', contentType);
    res.send(rawBuffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach destination';
    const escapedMsg = escapeHtml(message);
    const escapedUrl = escapeHtml(rawTarget);

    res.status(502).setHeader('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Connection Notice</title>
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; background:#0A0C10; color:#f4f4f5; font-family:system-ui,-apple-system,sans-serif; padding:24px; }
  .card { max-width:460px; width:100%; background:#11141B; border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:28px; }
  h1 { margin:0 0 8px; font-size:18px; font-weight:600; }
  p { margin:0 0 14px; font-size:14px; line-height:1.6; color:#a1a1aa; }
  code { display:block; font-size:12px; padding:10px 12px; background:#0A0C10; border:1px solid rgba(255,255,255,0.06); border-radius:8px; color:#34d399; word-break:break-all; }
</style>
</head>
<body>
  <div class="card">
    <h1>Could not load page</h1>
    <p>${escapedMsg}</p>
    <code>${escapedUrl}</code>
  </div>
</body>
</html>`);
  }
}

// --- Built-in CAPTCHA-Free Vela Web Search (/api/search) ---

interface SearchResultEntry {
  title: string;
  url: string;
  snippet: string;
}

function stripTags(html: string): string {
  return decodeBasicHtmlEntities(
    html
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function unwrapBingRedirectUrl(href: string): string {
  const clean = decodeBasicHtmlEntities(href);
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.endsWith('bing.com') && parsed.pathname.startsWith('/ck/a')) {
      const uParam = parsed.searchParams.get('u');
      if (uParam && uParam.startsWith('a1')) {
        const decoded = Buffer.from(uParam.slice(2), 'base64url').toString('utf-8');
        if (/^https?:\/\//i.test(decoded)) return decoded;
      }
    }
    return clean;
  } catch {
    return clean;
  }
}

async function fetchCleanSearchResults(query: string): Promise<SearchResultEntry[]> {
  const results: SearchResultEntry[] = [];
  const seen = new Set<string>();

  // 1. Live Bing Web Search results (verified 200 OK, zero CAPTCHA)
  try {
    const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=15&setlang=en`;
    const resp = await fetch(bingUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (resp.ok) {
      const html = await resp.text();
      const blocks = html.match(/<li[^>]*class="[^"]*b_algo[^"]*"[^>]*>[\s\S]*?<\/li>/gi) || [];
      for (const block of blocks) {
        const linkMatch = block.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!linkMatch) continue;
        const targetUrl = unwrapBingRedirectUrl(linkMatch[1]);
        if (!/^https?:\/\//i.test(targetUrl) || seen.has(targetUrl)) continue;
        const title = stripTags(linkMatch[2]);
        const snippetMatch =
          block.match(/<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/i) ||
          block.match(/<div[^>]*class="[^"]*b_caption[^"]*"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i);
        const snippet = snippetMatch ? stripTags(snippetMatch[1]) : '';
        if (title) {
          seen.add(targetUrl);
          results.push({ title, url: targetUrl, snippet });
        }
      }
    }
  } catch {
    // Fall back to Wikipedia OpenSearch below
  }

  // 2. Supplement with Wikipedia API if fewer than 3 results came back
  if (results.length < 3) {
    try {
      const wikiResp = await fetch(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=8&namespace=0&format=json`,
        {
          headers: { 'User-Agent': 'Vela-Workspace/1.0' },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (wikiResp.ok) {
        const data = (await wikiResp.json()) as [string, string[], string[], string[]];
        const titles = data[1] || [];
        const descs = data[2] || [];
        const urls = data[3] || [];
        for (let i = 0; i < titles.length; i++) {
          const u = urls[i];
          if (u && !seen.has(u)) {
            seen.add(u);
            results.push({
              title: titles[i],
              url: u,
              snippet: descs[i] || 'Wikipedia encyclopedia article',
            });
          }
        }
      }
    } catch {
      // Ignore fallback failure
    }
  }

  return results;
}

function renderSearchResultsHtml(query: string, results: SearchResultEntry[]): string {
  const safeQuery = escapeHtml(query);
  const directBingProxy = buildPathProxyUrl(`https://www.bing.com/search?q=${encodeURIComponent(query)}`);
  const directWikiProxy = buildPathProxyUrl(`https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(query)}`);

  const itemsHtml = results.length
    ? results
        .map((item) => {
          const proxied = buildPathProxyUrl(item.url);
          let domain = item.url;
          try {
            domain = new URL(item.url).hostname.replace(/^www\./, '');
          } catch {
            // Keep full string
          }
          return `<article class="res">
            <div class="dom">${escapeHtml(domain)}</div>
            <a class="title" href="${escapeHtml(proxied)}">${escapeHtml(item.title)}</a>
            ${item.snippet ? `<p class="snip">${escapeHtml(item.snippet)}</p>` : ''}
            <div class="url">${escapeHtml(item.url)}</div>
          </article>`;
        })
        .join('')
    : `<div class="empty">No instant results found for &ldquo;${safeQuery}&rdquo;. Try searching directly on <a href="${escapeHtml(directBingProxy)}">Bing</a> or <a href="${escapeHtml(directWikiProxy)}">Wikipedia</a>.</div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeQuery} — Web Search</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin:0; background:#0A0C10; color:#f4f4f5; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  header { position:sticky; top:0; background:#0D1017; border-bottom:1px solid rgba(255,255,255,0.08); padding:14px 24px; display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
  .brand { font-weight:700; font-size:15px; color:#10b981; text-decoration:none; }
  form { flex:1; max-width:640px; display:flex; gap:8px; }
  input { flex:1; height:38px; padding:0 14px; border-radius:9px; border:1px solid rgba(255,255,255,0.12); background:#11141B; color:#fff; font-size:14px; outline:none; }
  input:focus { border-color:#10b981; }
  button { height:38px; padding:0 16px; border-radius:9px; border:0; background:#059669; color:#fff; font-weight:600; font-size:13px; cursor:pointer; }
  button:hover { background:#10b981; }
  .alt { font-size:12px; color:#a1a1aa; display:flex; gap:12px; }
  .alt a { color:#34d399; text-decoration:none; }
  .alt a:hover { text-decoration:underline; }
  main { max-width:760px; margin:0 auto; padding:24px 24px 64px; }
  .meta { font-size:12px; color:#71717a; margin-bottom:18px; }
  .res { padding:16px 0; border-bottom:1px solid rgba(255,255,255,0.06); }
  .dom { font-size:12px; color:#34d399; margin-bottom:4px; }
  .title { display:inline-block; font-size:18px; font-weight:600; color:#f4f4f5; text-decoration:none; line-height:1.35; }
  .title:hover { color:#34d399; text-decoration:underline; }
  .snip { margin:6px 0 6px; font-size:14px; color:#a1a1aa; line-height:1.55; }
  .url { font-size:12px; color:#52525b; word-break:break-all; font-family:ui-monospace, monospace; }
  .empty { padding:32px; background:#11141B; border:1px solid rgba(255,255,255,0.08); border-radius:12px; color:#a1a1aa; font-size:14px; }
  .empty a { color:#34d399; }
</style>
</head>
<body>
  <header>
    <span class="brand">Web Search</span>
    <form method="GET" action="/api/search">
      <input type="text" name="q" value="${safeQuery}" placeholder="Search the web..." />
      <button type="submit">Search</button>
    </form>
    <div class="alt">
      <a href="${escapeHtml(directBingProxy)}">Open on Bing</a>
      <a href="${escapeHtml(directWikiProxy)}">Wikipedia</a>
    </div>
  </header>
  <main>
    <div class="meta">${results.length} results for &ldquo;${safeQuery}&rdquo;</div>
    ${itemsHtml}
  </main>
  <script>
    try { window.parent.postMessage({ type: 'vela:meta', title: ${JSON.stringify(`${query} — Web Search`)}, url: ${JSON.stringify(`/api/search?q=${encodeURIComponent(query)}`)} }, '*'); } catch(e){}
  </script>
</body>
</html>`;
}

// --- gn-math/html Universal Game Compatibility & SDK Shim ---

const CRAZYGAMES_SDK_SHIM_JS = `(function(){
  var storagePrefix = 'vela_cg_data_';
  var safeStore = {
    getItem: function(k){ try { return localStorage.getItem(storagePrefix + k); } catch(e){ return null; } },
    setItem: function(k, v){ try { localStorage.setItem(storagePrefix + k, String(v)); } catch(e){} },
    removeItem: function(k){ try { localStorage.removeItem(storagePrefix + k); } catch(e){} },
    clear: function(){
      try {
        for (var i = localStorage.length - 1; i >= 0; i--) {
          var key = localStorage.key(i);
          if (key && key.indexOf(storagePrefix) === 0) localStorage.removeItem(key);
        }
      } catch(e){}
    }
  };
  var initObj = {
    environment: 'crazygames',
    userInfo: { countryCode: 'US', device: { type: 'desktop' }, os: { name: 'Windows', version: '10' }, browser: { name: 'Chrome', version: '134' } },
    settings: { disableChat: false, muteAudio: false }
  };
  var sdk = {
    environment: 'crazygames',
    isQaTool: false,
    init: function(){ return Promise.resolve(); },
    addInitCallback: function(cb){ if (typeof cb === 'function') setTimeout(function(){ cb(initObj); }, 0); },
    ad: {
      requestAd: function(type, callbacks){
        var cbs = callbacks || {};
        setTimeout(function(){
          try { if (typeof cbs.adStarted === 'function') cbs.adStarted(); } catch(e){}
          setTimeout(function(){
            try { if (typeof cbs.adFinished === 'function') cbs.adFinished(); } catch(e){}
          }, 30);
        }, 10);
      },
      hasAdblock: function(cb){
        if (typeof cb === 'function') {
          setTimeout(function(){ cb(null, false); }, 0);
        }
        return Promise.resolve(false);
      }
    },
    banner: {
      requestBanner: function(){ return Promise.resolve(); },
      requestResponsiveBanner: function(){ return Promise.resolve(); },
      requestOverlayBanners: function(banners, cb){
        if (typeof cb === 'function' && Array.isArray(banners)) {
          banners.forEach(function(b){ setTimeout(function(){ cb(b.id || '', 'bannerRendered', null); }, 0); });
        }
      },
      clearBanner: function(){},
      clearAllBanners: function(){}
    },
    game: {
      gameplayStart: function(){},
      gameplayStop: function(){},
      happytime: function(){},
      loadingStart: function(){},
      loadingStop: function(){},
      sdkGameLoadingStart: function(){},
      sdkGameLoadingStop: function(){},
      inviteLink: function(){ return location.href; },
      showInviteButton: function(){},
      hideInviteButton: function(){},
      getInviteParam: function(){ return null; },
      addSettingsChangeListener: function(){},
      removeSettingsChangeListener: function(){},
      settings: { muteAudio: false, disableChat: false },
      isInstantMultiplayer: false
    },
    user: {
      isUserAccountAvailable: false,
      getUser: function(cb){
        if (typeof cb === 'function') setTimeout(function(){ cb(null, null); }, 0);
        return Promise.resolve(null);
      },
      getUserToken: function(cb){
        if (typeof cb === 'function') setTimeout(function(){ cb(null, ''); }, 0);
        return Promise.resolve('');
      },
      getXsollaUserToken: function(cb){
        if (typeof cb === 'function') setTimeout(function(){ cb(null, ''); }, 0);
        return Promise.resolve('');
      },
      showAuthPrompt: function(cb){
        if (typeof cb === 'function') setTimeout(function(){ cb(null, null); }, 0);
        return Promise.resolve(null);
      },
      showAccountLinkPrompt: function(cb){
        if (typeof cb === 'function') setTimeout(function(){ cb(null, { response: 'no' }); }, 0);
        return Promise.resolve({ response: 'no' });
      },
      addAuthListener: function(){},
      removeAuthListener: function(){},
      addScore: function(){},
      submitScore: function(){},
      listFriends: function(){ return Promise.resolve({ friends: [], page: 0, size: 0, hasMore: false, total: 0 }); },
      systemInfo: initObj.userInfo
    },
    data: safeStore
  };

  window.CrazyGames = window.CrazyGames || {};
  window.CrazyGames.SDK = sdk;
  window.Crazygames = window.Crazygames || {
    SDK: sdk,
    init: function(){},
    requestAd: function(type){ sdk.ad.requestAd(type, {}); },
    requestInviteUrl: function(){ return location.href; },
    addEventListener: function(){},
    removeEventListener: function(){}
  };
  if (window.UnitySDK && !window.UnitySDK.isSdkLoaded && typeof window.UnitySDK.onSdkScriptLoaded === 'function') {
    window.UnitySDK.onSdkScriptLoaded();
  }
})();
`;

const BLOCKED_JSDELIVR_OWNERS = new Set(['gn-math', 'genizy']);

// Clean, unobfuscated Unity WebGL loader (replaces obfuscated anti-debugger / domain-locked *.loader.js files
// such as R.E.P.O. and People Playground while preserving the game's original clean *.framework.js & data/wasm).
const CLEAN_UNITY_LOADER_JS = `
(function(){
  if (typeof window.createUnityInstance === 'function' && window.createUnityInstance.__velaClean) return;

  function detectSystemInfo() {
    var ua = navigator.userAgent || '';
    var browser = 'Unknown', browserVersion = '';
    var m;
    if ((m = ua.match(/Edg\\/([\\d.]+)/))) { browser = 'Edge'; browserVersion = m[1]; }
    else if ((m = ua.match(/Chrome\\/([\\d.]+)/))) { browser = 'Chrome'; browserVersion = m[1]; }
    else if ((m = ua.match(/Firefox\\/([\\d.]+)/))) { browser = 'Firefox'; browserVersion = m[1]; }
    else if ((m = ua.match(/Version\\/([\\d.]+).*Safari/))) { browser = 'Safari'; browserVersion = m[1]; }

    var os = 'Unknown', osVersion = '';
    if (/Windows NT ([\\d.]+)/.test(ua)) { os = 'Windows'; osVersion = RegExp.$1; }
    else if (/Mac OS X ([\\d_]+)/.test(ua)) { os = 'MacOS'; osVersion = RegExp.$1.replace(/_/g, '.'); }
    else if (/Android ([\\d.]+)/.test(ua)) { os = 'Android'; osVersion = RegExp.$1; }
    else if (/iPhone|iPad|iPod/.test(ua)) { os = 'iOS'; }
    else if (/Linux/.test(ua)) { os = 'Linux'; }

    var mobile = /Mobile|Android|iPhone|iPad|iPod/i.test(ua);
    var hasWebGL = 0;
    var gpu = 'WebGL Renderer';
    try {
      var c = document.createElement('canvas');
      var gl2 = c.getContext('webgl2');
      var gl = gl2 || c.getContext('webgl') || c.getContext('experimental-webgl');
      if (gl) {
        hasWebGL = gl2 ? 2 : 1;
        var dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) gpu = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || gpu;
      }
    } catch(e){}

    return {
      width: screen ? screen.width : window.innerWidth,
      height: screen ? screen.height : window.innerHeight,
      userAgent: ua.trim(),
      browser: browser,
      browserVersion: browserVersion,
      mobile: mobile,
      os: os,
      osVersion: osVersion,
      gpu: gpu,
      language: navigator.userLanguage || navigator.language || 'en-US',
      hasWebGL: hasWebGL,
      hasCursorLock: Boolean(document.body && document.body.requestPointerLock),
      hasFullscreen: Boolean(document.body && (document.body.requestFullscreen || document.body.webkitRequestFullscreen)),
      hasThreads: typeof SharedArrayBuffer !== 'undefined',
      hasWasm: typeof WebAssembly === 'object',
      hasWasmThreads: false
    };
  }

  async function maybeDecompressGzip(bytes) {
    if (bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b && typeof DecompressionStream === 'function') {
      try {
        var ds = new DecompressionStream('gzip');
        var writer = ds.writable.getWriter();
        writer.write(bytes);
        writer.close();
        var buf = await new Response(ds.readable).arrayBuffer();
        return new Uint8Array(buf);
      } catch(e) {
        return bytes;
      }
    }
    return bytes;
  }

  function fetchBytesWithProgress(url, onProg) {
    return window.fetch(url).then(function(res){
      if (!res.ok) throw new Error('HTTP ' + res.status + ' loading ' + url);
      var total = Number(res.headers.get('content-length') || 0);
      if (!res.body || !res.body.getReader) {
        return res.arrayBuffer().then(function(buf){
          if (onProg) onProg(buf.byteLength, buf.byteLength);
          return new Uint8Array(buf);
        });
      }
      var reader = res.body.getReader();
      var chunks = [];
      var loaded = 0;
      function pump() {
        return reader.read().then(function(step){
          if (step.done) {
            var out = new Uint8Array(loaded);
            var offset = 0;
            for (var i = 0; i < chunks.length; i++) {
              out.set(chunks[i], offset);
              offset += chunks[i].byteLength;
            }
            chunks = null;
            if (onProg) onProg(loaded, total || loaded);
            return out;
          }
          chunks.push(step.value);
          loaded += step.value.byteLength;
          if (onProg) onProg(loaded, total || loaded);
          return pump();
        });
      }
      return pump();
    }).then(maybeDecompressGzip);
  }

  function unpackUnityWebData(Module, bytes) {
    var magic = 'UnityWebData1.0\\0';
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var headerStr = '';
    for (var i = 0; i < magic.length; i++) headerStr += String.fromCharCode(bytes[i]);
    if (headerStr !== magic) {
      throw new Error('Unexpected UnityWebData header: ' + headerStr.slice(0, 15));
    }
    var pos = magic.length;
    var headerEnd = view.getUint32(pos, true);
    pos += 4;
    var decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
    while (pos < headerEnd) {
      var dataOffset = view.getUint32(pos, true); pos += 4;
      var dataSize = view.getUint32(pos, true); pos += 4;
      var pathLen = view.getUint32(pos, true); pos += 4;
      var pathBytes = bytes.subarray(pos, pos + pathLen);
      pos += pathLen;
      var fullPath = decoder ? decoder.decode(pathBytes) : String.fromCharCode.apply(null, pathBytes);
      var dir = '/';
      var parts = fullPath.split('/');
      var fileName = parts.pop();
      for (var d = 0; d < parts.length; d++) {
        if (!parts[d]) continue;
        try { Module.FS_createPath(dir, parts[d], true, true); } catch(e){}
        dir = (dir === '/' ? '/' : dir + '/') + parts[d];
      }
      if (fileName) {
        var slice = bytes.subarray(dataOffset, dataOffset + dataSize);
        try {
          Module.FS_createDataFile(dir, fileName, slice, true, true, true);
        } catch(e){}
      }
    }
  }

  function loadScriptTag(url) {
    return new Promise(function(resolve, reject){
      var s = document.createElement('script');
      s.src = url;
      s.onload = function(){ resolve(); };
      s.onerror = function(){ reject(new Error('Failed to load framework script: ' + url)); };
      document.body.appendChild(s);
    });
  }

  function createUnityInstance(canvas, config, onProgress) {
    onProgress = onProgress || function(){};
    config = config || {};

    var baseRef = document.baseURI || document.URL;
    var streamingUrl = config.streamingAssetsUrl || 'StreamingAssets';
    try { streamingUrl = new URL(streamingUrl, baseRef).href; } catch(e){}

    var Module = {
      canvas: canvas,
      webglContextAttributes: config.webglContextAttributes || { preserveDrawingBuffer: false, powerPreference: 2 },
      cacheControl: config.cacheControl || function(u){ return (u === config.dataUrl || /\\.bundle/.test(u)) ? 'must-revalidate' : 'no-store'; },
      streamingAssetsUrl: streamingUrl,
      companyName: config.companyName || 'Unity',
      productName: config.productName || 'WebGL Player',
      productVersion: config.productVersion || '1.0',
      downloadProgress: {},
      deinitializers: [],
      intervals: {},
      setInterval: function(fn, ms){ var id = window.setInterval(fn, ms); this.intervals[id] = true; return id; },
      clearInterval: function(id){ delete this.intervals[id]; window.clearInterval(id); },
      preRun: [],
      postRun: [],
      print: function(t){ console.log(t); },
      printErr: function(t){ console.error(t); },
      locateFile: function(p){ return p === 'build.wasm' ? config.codeUrl : p; },
      disabledCanvasEvents: ['contextmenu', 'dragstart'],
      SystemInfo: detectSystemInfo(),
      disableAccessToMediaDevices: function(){},
      fetchWithProgress: function(url, init){ return window.fetch(url, init); },
      cachedFetch: function(url, init){ return window.fetch(url, init); }
    };

    for (var k in config) {
      if (Object.prototype.hasOwnProperty.call(config, k) && k !== 'streamingAssetsUrl') {
        Module[k] = config[k];
      }
    }

    var blockEvent = function(ev){ ev.preventDefault(); };
    if (canvas && canvas.addEventListener) {
      Module.disabledCanvasEvents.forEach(function(ev){ canvas.addEventListener(ev, blockEvent); });
    }
    Module.deinitializers.push(function(){
      if (canvas && canvas.removeEventListener) {
        Module.disabledCanvasEvents.forEach(function(ev){ canvas.removeEventListener(ev, blockEvent); });
      }
      for (var id in Module.intervals) window.clearInterval(Number(id));
      Module.intervals = {};
    });
    Module.QuitCleanup = function(){
      for (var i = 0; i < Module.deinitializers.length; i++) {
        try { Module.deinitializers[i](); } catch(e){}
      }
      Module.deinitializers = [];
      if (typeof Module.onQuit === 'function') Module.onQuit();
    };

    var prog = { data: 0, code: 0, fw: 0 };
    function reportProg() {
      var total = 0.05 + prog.data * 0.55 + prog.code * 0.25 + prog.fw * 0.05;
      try { onProgress(Math.min(0.9, total)); } catch(e){}
    }

    var fwUrl = config.frameworkUrl;
    var dataPromise = fetchBytesWithProgress(config.dataUrl, function(l, t){
      prog.data = t > 0 ? Math.min(1, l / t) : 0.5;
      reportProg();
    });
    var codePromise = fetchBytesWithProgress(config.codeUrl, function(l, t){
      prog.code = t > 0 ? Math.min(1, l / t) : 0.5;
      reportProg();
    });
    var fwPromise = loadScriptTag(fwUrl).then(function(){
      prog.fw = 1;
      reportProg();
    });

    return Promise.all([dataPromise, codePromise, fwPromise]).then(function(results){
      var dataBytes = results[0];
      var codeBytes = results[1];
      if (typeof window.unityFramework !== 'function') {
        throw new Error('unityFramework not found after loading ' + fwUrl);
      }

      Module.wasmBinary = codeBytes;
      Module.preRun.push(function(){
        Module.addRunDependency('dataUrl');
        try {
          unpackUnityWebData(Module, dataBytes);
        } finally {
          dataBytes = null;
          Module.removeRunDependency('dataUrl');
        }
      });

      var unityInstance = {
        Module: Module,
        SetFullscreen: function(fs){
          if (typeof Module.SetFullscreen === 'function') return Module.SetFullscreen(fs);
          if (fs && canvas && canvas.requestFullscreen) canvas.requestFullscreen().catch(function(){});
          else if (!fs && document.exitFullscreen) document.exitFullscreen().catch(function(){});
        },
        SendMessage: function(){
          if (typeof Module.SendMessage === 'function') return Module.SendMessage.apply(Module, arguments);
        },
        Quit: function(){
          return new Promise(function(res){
            Module.shouldQuit = true;
            Module.onQuit = res;
          });
        }
      };

      return new Promise(function(resolve, reject){
        Module.onRuntimeInitialized = function(){
          try { onProgress(1); } catch(e){}
          if (window.__velaHideMergeOverlay) window.__velaHideMergeOverlay();
          resolve(unityInstance);
        };
        Module.onAbort = function(what){
          reject(new Error('Unity abort: ' + String(what || 'unknown')));
        };
        try {
          var maybePromise = window.unityFramework(Module);
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(reject);
          }
        } catch(err) {
          reject(err);
        }
      });
    });
  }

  createUnityInstance.__velaClean = true;
  window.createUnityInstance = createUnityInstance;
})();
`;

function buildGameCompatShimScript(useMirror: boolean): string {
  const mirrorFlag = useMirror ? 'true' : 'false';
  return `<script data-vela-game-shim="1">
(function(){
  var APP_ORIGIN = window.location.origin;
  var USE_MIRROR = ${mirrorFlag};
  var blockedOwners = { 'gn-math': 1, 'genizy': 1 };

  // 1. Safe storage guards so games never crash in storage-restricted iframes
  function ensureStorage(propName){
    try {
      var st = window[propName];
      var testKey = '__vela_st_test__';
      st.setItem(testKey, '1');
      st.removeItem(testKey);
    } catch(e) {
      try {
        var mem = Object.create(null);
        var shim = {
          getItem: function(k){ return Object.prototype.hasOwnProperty.call(mem, String(k)) ? mem[String(k)] : null; },
          setItem: function(k, v){ mem[String(k)] = String(v); },
          removeItem: function(k){ delete mem[String(k)]; },
          clear: function(){ mem = Object.create(null); },
          key: function(i){ var ks = Object.keys(mem); return i >= 0 && i < ks.length ? ks[i] : null; },
          get length(){ return Object.keys(mem).length; }
        };
        Object.defineProperty(window, propName, { configurable: true, enumerable: true, get: function(){ return shim; } });
      } catch(err){}
    }
  }
  ensureStorage('localStorage');
  ensureStorage('sessionStorage');

  // Guard indexedDB.open so Unity/Construct/Godot games never hang forever if indexedDB is blocked
  try {
    if (window.indexedDB && typeof window.indexedDB.open === 'function') {
      var origIdbOpen = window.indexedDB.open.bind(window.indexedDB);
      window.indexedDB.open = function(){
        var req = origIdbOpen.apply(window.indexedDB, arguments);
        var settled = false;
        var markDone = function(){ settled = true; };
        try {
          req.addEventListener('success', markDone);
          req.addEventListener('error', markDone);
          req.addEventListener('upgradeneeded', markDone);
          req.addEventListener('blocked', function(){
            if (!settled) {
              settled = true;
              try { req.dispatchEvent(new Event('error')); } catch(e){}
            }
          });
          setTimeout(function(){
            if (!settled && req.readyState !== 'done') {
              settled = true;
              try {
                if (typeof req.onerror === 'function') req.onerror(new Event('error'));
                else req.dispatchEvent(new Event('error'));
              } catch(e){}
            }
          }, 8000);
        } catch(e){}
        return req;
      };
    }
  } catch(e){}

  // 2. Pre-boot CrazyGames SDK v2/v3
  ${CRAZYGAMES_SDK_SHIM_JS}

  // 3. Surgical CDN URL rewriter:
  //    - Always routes blocked GitHub orgs (gn-math, genizy, any 403-blocked org) & dead githack hosts to Vela mirror.
  //    - Routes Unity *.loader.js scripts through Vela's obfuscation inspector so trapped loaders are cleanly replaced.
  //    - Keeps healthy cdn.jsdelivr.net assets 100% direct for full edge Brotli speed unless Mirror mode is enabled.
  function toMirrorUrlIfJsDelivr(val){
    if (typeof val !== 'string') return null;
    var m = val.match(/^https?:\\/\\/cdn\\.jsdelivr\\.net\\/gh\\/([a-zA-Z0-9._-]+)\\/([a-zA-Z0-9._-]+)(?:@([a-zA-Z0-9._-]+))?\\/(.*)$/i);
    if (!m) return null;
    return {
      owner: m[1].toLowerCase(),
      url: APP_ORIGIN + '/api/gh-asset/' + m[1] + '/' + m[2] + '/' + (m[3] || 'latest') + '/' + m[4]
    };
  }

  function rewriteGameAssetUrl(val, isScript){
    if (typeof val !== 'string' || !val) return val;
    if (/crazygames-sdk|\\/vs\\/crazygames/i.test(val)) {
      return APP_ORIGIN + '/vs/crazygames-sdk-v2.js';
    }
    if (/poki-sdk\\.js/i.test(val)) {
      return APP_ORIGIN + '/vs/crazygames-sdk-v2.js';
    }

    // Route Unity *.loader.js scripts through Vela's obfuscated-loader inspector
    if (isScript && /\\.loader\\.js(?:[?#]|$)/i.test(val) && val.indexOf('/api/unity-loader') === -1) {
      try {
        var resolvedLoader = new URL(val, document.baseURI).href;
        if (/^https?:\\/\\/(?:cdn\\.jsdelivr\\.net|raw\\.githubusercontent\\.com|cdn\\.statically\\.io)\\//i.test(resolvedLoader)) {
          return APP_ORIGIN + '/api/unity-loader?url=' + encodeURIComponent(resolvedLoader);
        }
      } catch(e){}
    }

    if (val.indexOf('http://') !== 0 && val.indexOf('https://') !== 0) {
      return val;
    }
    if (/giorgirick2-gif\\/game-webports-onawebsite/i.test(val)) {
      return val;
    }

    var jsd = toMirrorUrlIfJsDelivr(val);
    if (jsd) {
      if (USE_MIRROR || blockedOwners[jsd.owner]) {
        return jsd.url;
      }
      return val;
    }

    var m = val.match(/^https?:\\/\\/(?:rawcdn\\.githack\\.com|raw\\.githack\\.com)\\/([a-zA-Z0-9._-]+)\\/([a-zA-Z0-9._-]+)\\/([a-zA-Z0-9._-]+)\\/(.*)$/i);
    if (m) {
      return APP_ORIGIN + '/api/gh-asset/' + m[1] + '/' + m[2] + '/' + m[3] + '/' + m[4];
    }

    if (USE_MIRROR) {
      m = val.match(/^https?:\\/\\/(?:raw\\.githubusercontent\\.com|cdn\\.statically\\.io\\/gh)\\/([a-zA-Z0-9._-]+)\\/([a-zA-Z0-9._-]+)\\/([a-zA-Z0-9._-]+)\\/(.*)$/i);
      if (m) {
        return APP_ORIGIN + '/api/gh-asset/' + m[1] + '/' + m[2] + '/' + m[3] + '/' + m[4];
      }
    }
    return val;
  }

  window.__velaRewriteUrl = rewriteGameAssetUrl;
  window.__velaToMirrorUrl = function(u){
    var jsd = toMirrorUrlIfJsDelivr(u);
    return jsd ? jsd.url : u;
  };

  // Script src interception (blocked orgs, ad SDKs, obfuscated Unity loaders)
  try {
    var scriptSrcDesc = typeof HTMLScriptElement !== 'undefined' && Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
    if (scriptSrcDesc && scriptSrcDesc.set && scriptSrcDesc.configurable) {
      Object.defineProperty(HTMLScriptElement.prototype, 'src', {
        configurable: true,
        enumerable: scriptSrcDesc.enumerable,
        get: scriptSrcDesc.get,
        set: function(val){
          return scriptSrcDesc.set.call(this, rewriteGameAssetUrl(val, true));
        }
      });
    }
  } catch(e){}

  // Image src interception (ONLY rewrites blocked orgs or Mirror mode + 1-shot 403 failover on error)
  try {
    var imgSrcDesc = typeof HTMLImageElement !== 'undefined' && Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (imgSrcDesc && imgSrcDesc.set && imgSrcDesc.configurable) {
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true,
        enumerable: imgSrcDesc.enumerable,
        get: imgSrcDesc.get,
        set: function(val){
          var rw = rewriteGameAssetUrl(val, false);
          if (rw === val && typeof val === 'string' && val.indexOf('https://cdn.jsdelivr.net/gh/') === 0 && !this.__velaImgFallback) {
            this.__velaImgFallback = true;
            var imgEl = this;
            imgEl.addEventListener('error', function onImgErr(){
              imgEl.removeEventListener('error', onImgErr);
              var info = toMirrorUrlIfJsDelivr(imgEl.src);
              if (info) {
                blockedOwners[info.owner] = 1;
                imgSrcDesc.set.call(imgEl, info.url);
              }
            });
          }
          return imgSrcDesc.set.call(this, rw);
        }
      });
    }
  } catch(e){}

  try {
    var origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function(name, value){
      if (typeof name === 'string' && name.toLowerCase() === 'src' && typeof value === 'string') {
        if (this.tagName === 'SCRIPT') value = rewriteGameAssetUrl(value, true);
        else if (this.tagName === 'IMG' || this.tagName === 'AUDIO' || this.tagName === 'VIDEO' || this.tagName === 'SOURCE') {
          value = rewriteGameAssetUrl(value, false);
        }
      }
      return origSetAttr.call(this, name, value);
    };
  } catch(e){}

  // Lightweight fetch() blocked-org rewrite + automatic 403 failover (zero overhead on healthy 200 OK CDN requests)
  try {
    if (typeof window.fetch === 'function') {
      var origGameFetch = window.fetch.bind(window);
      window.fetch = function(input, init){
        var urlStr = null;
        try {
          if (typeof input === 'string') {
            var rw = rewriteGameAssetUrl(input, false);
            if (rw !== input) return origGameFetch(rw, init);
            urlStr = input;
          } else if (input && typeof URL !== 'undefined' && input instanceof URL) {
            var rwHref = rewriteGameAssetUrl(input.href, false);
            if (rwHref !== input.href) return origGameFetch(rwHref, init);
            urlStr = input.href;
          }
        } catch(e){}
        var p = origGameFetch(input, init);
        if (urlStr) {
          var resolvedFetchUrl = urlStr;
          if (resolvedFetchUrl.indexOf('http://') !== 0 && resolvedFetchUrl.indexOf('https://') !== 0) {
            try { resolvedFetchUrl = new URL(resolvedFetchUrl, document.baseURI).href; } catch(e){}
          }
          var jsd = toMirrorUrlIfJsDelivr(resolvedFetchUrl);
          if (jsd) {
            return p.then(function(resp){
              if (resp && (resp.status === 403 || resp.status === 404)) {
                if (resp.status === 403) blockedOwners[jsd.owner] = 1;
                return origGameFetch(jsd.url, init);
              }
              return resp;
            }, function(err){
              blockedOwners[jsd.owner] = 1;
              return origGameFetch(jsd.url, init);
            });
          }
        }
        return p;
      };
    }
  } catch(e){}

  // Lightweight XMLHttpRequest blocked-org rewrite + cross-origin withCredentials guard + 403 owner detection
  try {
    if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype && XMLHttpRequest.prototype.open) {
      var origXhrOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, url){
        var args = Array.prototype.slice.call(arguments);
        try {
          var rawUrl = typeof url === 'string' ? url : (url && typeof url.toString === 'function' ? url.toString() : '');
          if (rawUrl) {
            var rw = rewriteGameAssetUrl(rawUrl, false);
            args[1] = rw;
            this.__velaXhrUrl = rw;
            var jsd = toMirrorUrlIfJsDelivr(rw);
            if (jsd && !this.__vela403Hooked) {
              this.__vela403Hooked = true;
              var xhrSelf = this;
              this.addEventListener('load', function(){
                if (xhrSelf.status === 403) {
                  blockedOwners[jsd.owner] = 1;
                }
              });
            }
          }
        } catch(e){}
        return origXhrOpen.apply(this, args);
      };
      var wcDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'withCredentials');
      if (wcDesc && wcDesc.set && wcDesc.configurable) {
        Object.defineProperty(XMLHttpRequest.prototype, 'withCredentials', {
          configurable: true,
          enumerable: wcDesc.enumerable,
          get: wcDesc.get,
          set: function(val){
            if (val && typeof this.__velaXhrUrl === 'string' && this.__velaXhrUrl.indexOf('https://cdn.jsdelivr.net/') === 0) {
              return wcDesc.set.call(this, false);
            }
            return wcDesc.set.call(this, val);
          }
        });
      }
    }
  } catch(e){}

  // Universal cross-origin Worker auto-mirror shim so Eaglercraft & WASM games never fail with SecurityError
  try {
    if (typeof window.Worker === 'function') {
      var OrigWorker = window.Worker;
      var PatchedWorker = function(scriptURL, options){
        var finalUrl = scriptURL;
        try {
          var raw = typeof scriptURL === 'string' ? scriptURL : (scriptURL && typeof scriptURL.toString === 'function' ? scriptURL.toString() : '');
          if (raw && raw.indexOf('blob:') !== 0 && raw.indexOf('data:') !== 0) {
            var resolved = new URL(raw, document.baseURI).href;
            if (resolved.indexOf(APP_ORIGIN + '/') !== 0) {
              var jsd = toMirrorUrlIfJsDelivr(resolved);
              if (jsd) {
                finalUrl = jsd.url;
              } else {
                var ghMatch = resolved.match(/^https?:\\/\\/(?:raw\\.githubusercontent\\.com|cdn\\.statically\\.io\\/gh|rawcdn\\.githack\\.com|raw\\.githack\\.com)\\/([a-zA-Z0-9._-]+)\\/([a-zA-Z0-9._-]+)\\/([a-zA-Z0-9._-]+)\\/(.*)$/i);
                if (ghMatch) {
                  finalUrl = APP_ORIGIN + '/api/gh-asset/' + ghMatch[1] + '/' + ghMatch[2] + '/' + ghMatch[3] + '/' + ghMatch[4];
                }
              }
            }
          }
        } catch(e){}
        return options !== undefined ? new OrigWorker(finalUrl, options) : new OrigWorker(finalUrl);
      };
      PatchedWorker.prototype = OrigWorker.prototype;
      window.Worker = PatchedWorker;
    }
  } catch(e){}

  // Auto-resolve UnitySDK.onSdkScriptLoaded if Unity creates window.UnitySDK
  var unityWatchTicks = 0;
  var unityWatcher = setInterval(function(){
    unityWatchTicks++;
    if (window.UnitySDK && !window.UnitySDK.isSdkLoaded && typeof window.UnitySDK.onSdkScriptLoaded === 'function') {
      window.UnitySDK.onSdkScriptLoaded();
      clearInterval(unityWatcher);
    } else if (unityWatchTicks > 200) {
      clearInterval(unityWatcher);
    }
  }, 150);

  // Silent runtime telemetry for debugging game boot/errors (zero UI)
  try {
    var diagCount = 0;
    var consoleErrCount = 0;
    var reportGameDiag = function(kind, msg, src){
      if (diagCount >= 10) return;
      diagCount++;
      try {
        var payload = JSON.stringify({
          v: 20,
          game: (location.search || '').slice(0, 120),
          kind: String(kind || '').slice(0, 32),
          msg: String(msg || '').slice(0, 240),
          src: String(src || '').slice(0, 200),
          ua: (navigator.userAgent || '').slice(0, 140)
        });
        if (navigator.sendBeacon) {
          navigator.sendBeacon(APP_ORIGIN + '/api/game-diag', new Blob([payload], { type: 'application/json' }));
        }
      } catch(e){}
    };
    window.__velaReportDiag = reportGameDiag;
    reportGameDiag('boot', 'mirror=' + USE_MIRROR, '');
    window.addEventListener('load', function(){
      setTimeout(function(){
        try {
          var canvases = document.querySelectorAll('canvas').length;
          var scripts = document.querySelectorAll('script').length;
          var bodyLen = document.body ? document.body.innerHTML.length : -1;
          reportGameDiag('loaded', 'canvases=' + canvases + ' bodyLen=' + bodyLen + ' scripts=' + scripts, document.baseURI || '');
        } catch(e){}
      }, 2500);
    });
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      var origConsoleError = console.error.bind(console);
      console.error = function(){
        if (consoleErrCount < 3) {
          consoleErrCount++;
          try {
            var parts = [];
            for (var i = 0; i < arguments.length && i < 4; i++) {
              var a = arguments[i];
              parts.push(a && a.message ? a.message : String(a));
            }
            var joined = parts.join(' ');
            if (joined.indexOf('html2canvas') === -1 && joined.indexOf('_aistudio-iframe') === -1) {
              reportGameDiag('console_err', joined, '');
            }
          } catch(e){}
        }
        return origConsoleError.apply(console, arguments);
      };
    }
    window.addEventListener('error', function(ev){
      if (ev && ev.target && ev.target !== window) {
        var tag = ev.target.tagName || '';
        var s = ev.target.src || ev.target.href || '';
        if ((tag === 'SCRIPT' || tag === 'LINK') && s.indexOf('html2canvas') === -1 && s.indexOf('_aistudio-iframe') === -1) {
          reportGameDiag('resource_err', tag + ' load failed', s);
        }
        return;
      }
      reportGameDiag('error', (ev && ev.message) || 'Script error', (ev && ev.filename ? ev.filename + ':' + ev.lineno : ''));
    }, true);
    window.addEventListener('unhandledrejection', function(ev){
      var reason = ev && ev.reason;
      var msg = reason && reason.message ? reason.message : String(reason || '');
      if (msg.indexOf('html2canvas') === -1 && msg.indexOf('_aistudio-iframe') === -1) {
        reportGameDiag('rejection', msg, '');
      }
    });
  } catch(e){}

  // 4. Poki SDK shim
  if (!window.PokiSDK) {
    window.PokiSDK = {
      init: function(){ return Promise.resolve(); },
      initWithVideoHB: function(){ return Promise.resolve(); },
      gameLoadingStart: function(){},
      gameLoadingFinished: function(){},
      gameLoadingProgress: function(){},
      gameInteractive: function(){},
      gameplayStart: function(){},
      gameplayStop: function(){},
      roundStart: function(){},
      roundEnd: function(){},
      happyTime: function(){},
      customEvent: function(){},
      measure: function(){},
      muteAd: function(){},
      captureError: function(){},
      logError: function(){},
      sendHighscore: function(){},
      getLeaderboard: function(){ return Promise.resolve([]); },
      setDebug: function(){},
      setPlayerAge: function(){},
      togglePlayerAdvertisingConsent: function(){},
      commercialBreak: function(fn){
        try { if (typeof fn === 'function') fn(); } catch(e){}
        return Promise.resolve();
      },
      rewardedBreak: function(fn){
        try { if (typeof fn === 'function') fn(); } catch(e){}
        return Promise.resolve(true);
      },
      displayAd: function(el, size, fn){ try { if (typeof fn === 'function') fn(true); } catch(e){} },
      destroyAd: function(){},
      shareableURL: function(){ return Promise.resolve(location.href); },
      getURLParam: function(){ return ''; },
      isAdBlocked: function(){ return false; }
    };
  }

  // 5. Google H5 Games adBreak / adConfig shim
  if (typeof window.adConfig !== 'function') {
    window.adConfig = function(o){ try { if (o && typeof o.onReady === 'function') o.onReady(); } catch(e){} };
  }
  if (typeof window.adBreak !== 'function') {
    window.adBreak = function(o){
      if (!o) return;
      try { if (typeof o.beforeAd === 'function') o.beforeAd(); } catch(e){}
      setTimeout(function(){
        try { if (typeof o.beforeReward === 'function') o.beforeReward(function(){ if (typeof o.adViewed === 'function') o.adViewed(); }); } catch(e){}
        try { if (typeof o.afterAd === 'function') o.afterAd(); } catch(e){}
        try { if (typeof o.adBreakDone === 'function') o.adBreakDone({ breakStatus: 'viewed' }); } catch(e){}
      }, 30);
    };
  }

  // 6. GameDistribution gdsdk shim
  if (!window.gdsdk) {
    window.gdsdk = {
      showAd: function(){ return Promise.resolve(); },
      preloadAd: function(){ return Promise.resolve(); },
      cancelAd: function(){ return Promise.resolve(); },
      openConsole: function(){}
    };
  }

  // 7. Non-blocking alert guard
  window.alert = function(msg){
    console.warn('[Vela Game Notice]', msg);
  };
})();
</script>`;
}

// Upgraded 4x concurrent chunk merger + native Vela dark progress overlay for large multi-part Unity games (e.g. R.E.P.O.)
const PARALLEL_MERGE_FILES_FUNC = `function mergeFiles(fileParts) {
  if (!window.__velaMergeState) {
    window.__velaMergeState = { totalParts: 0, doneParts: 0, bytes: 0, overlay: null, bar: null, label: null, sub: null };
  }
  var st = window.__velaMergeState;
  st.totalParts += fileParts.length;

  function ensureOverlay() {
    if (st.overlay || !document.body) return;
    var oldTxt = document.getElementById('loading-text');
    if (oldTxt) oldTxt.style.display = 'none';
    var wrap = document.createElement('div');
    wrap.id = 'vela-merge-overlay';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:#0A0C10;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif;padding:24px;';
    wrap.innerHTML = '<div style="width:100%;max-width:380px;background:#0D1017;border:1px solid #27272a;border-radius:16px;padding:22px 24px;box-shadow:0 20px 50px rgba(0,0,0,0.5);">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;">' +
        '<span id="vela-merge-label" style="font-size:14px;font-weight:600;color:#ffffff;">Downloading game assets...</span>' +
        '<span id="vela-merge-pct" style="font-size:12px;font-family:ui-monospace,monospace;color:#34d399;">0%</span>' +
      '</div>' +
      '<div style="width:100%;height:7px;background:#18181b;border-radius:999px;overflow:hidden;">' +
        '<div id="vela-merge-bar" style="height:100%;width:2%;background:#10b981;border-radius:999px;transition:width 180ms ease;"></div>' +
      '</div>' +
      '<div id="vela-merge-sub" style="margin-top:10px;font-size:12px;color:#a1a1aa;font-variant-numeric:tabular-nums;">Starting parallel download...</div>' +
      '<button id="vela-merge-retry" type="button" style="display:none;margin-top:14px;width:100%;padding:8px 12px;border-radius:8px;border:0;background:#10b981;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">Retry Download</button>' +
    '</div>';
    document.body.appendChild(wrap);
    st.overlay = wrap;
    st.bar = document.getElementById('vela-merge-bar');
    st.label = document.getElementById('vela-merge-label');
    st.pct = document.getElementById('vela-merge-pct');
    st.sub = document.getElementById('vela-merge-sub');
    st.retry = document.getElementById('vela-merge-retry');
    if (st.retry) st.retry.onclick = function(){ location.reload(); };
  }

  function updateOverlay(statusText, isError) {
    ensureOverlay();
    if (!st.overlay) return;
    var pct = st.totalParts > 0 ? Math.min(99, Math.round((st.doneParts / st.totalParts) * 100)) : 0;
    if (st.bar) st.bar.style.width = Math.max(2, pct) + '%';
    if (st.pct) st.pct.textContent = pct + '%';
    if (st.label && statusText) st.label.textContent = statusText;
    if (st.sub) {
      var mb = (st.bytes / 1048576).toFixed(1);
      st.sub.textContent = isError ? statusText : (mb + ' MB downloaded · Part ' + st.doneParts + ' / ' + st.totalParts);
    }
    if (st.retry && isError) st.retry.style.display = 'block';
  }

  window.__velaHideMergeOverlay = function() {
    if (st.overlay && st.overlay.parentNode) st.overlay.parentNode.removeChild(st.overlay);
    st.overlay = null;
    var oldTxt = document.getElementById('loading-text');
    if (oldTxt && oldTxt.parentNode) oldTxt.parentNode.removeChild(oldTxt);
  };

  updateOverlay('Downloading game assets...', false);

  return new Promise(function(resolve, reject) {
    var buffers = new Array(fileParts.length);
    var nextIdx = 0;
    var finished = 0;
    var failed = false;
    var concurrency = 4;

    function fetchOneWithRetry(partUrl, attempt) {
      var resolved = partUrl;
      try { resolved = new URL(partUrl, document.baseURI).href; } catch(e){}
      var target = attempt >= 1 && window.__velaToMirrorUrl ? window.__velaToMirrorUrl(resolved) : resolved;
      return fetch(target).then(function(resp){
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.arrayBuffer();
      }).catch(function(err){
        if (attempt < 2) return fetchOneWithRetry(partUrl, attempt + 1);
        throw err;
      });
    }

    function worker() {
      if (failed) return;
      var i = nextIdx++;
      if (i >= fileParts.length) return;
      fetchOneWithRetry(fileParts[i], 0).then(function(buf){
        if (failed) return;
        buffers[i] = buf;
        finished++;
        st.doneParts++;
        st.bytes += buf.byteLength;
        if (st.doneParts >= st.totalParts) {
          updateOverlay('Initializing WebGL engine...', false);
          if (st.bar) st.bar.style.width = '100%';
          if (st.pct) st.pct.textContent = '100%';
        } else {
          updateOverlay('Downloading game assets...', false);
        }
        if (finished >= fileParts.length) {
          var first = buffers[0] ? new Uint8Array(buffers[0], 0, Math.min(4, buffers[0].byteLength)) : null;
          var isWasm = first && first.length === 4 && first[0] === 0x00 && first[1] === 0x61 && first[2] === 0x73 && first[3] === 0x6d;
          var blob = new Blob(buffers, isWasm ? { type: 'application/wasm' } : undefined);
          buffers = null;
          resolve(URL.createObjectURL(blob));
        } else {
          worker();
        }
      }).catch(function(err){
        if (failed) return;
        failed = true;
        updateOverlay('Download interrupted (' + (err && err.message ? err.message : 'network error') + ')', true);
        reject(err);
      });
    }

    for (var w = 0; w < Math.min(concurrency, fileParts.length); w++) worker();
  });
}`;

// Zero-Blob, Zero-411MB-contiguous-allocation Virtual Chunked MEMFS loader for That's Not My Neighbor.
// Keeps the 20 PCK chunks as separate 20.5 MB Uint8Arrays (never allocating a single 411 MB ArrayBuffer
// and never touching browser Blob disk storage), mounting them directly into our patched Emscripten MEMFS.
const TNMN_FAST_LOADER_SCRIPT = `<script data-vela-tnmn-loader="1">
(function(){
  var origFetch = window.fetch.bind(window);
  var CDN_BASE = 'https://cdn.jsdelivr.net/gh/giorgirick2-gif/game-webports-onawebsite@main/thats-not-my-neighbor/';
  var MIRROR_BASE = '/api/tnmn-asset/';
  var TOTAL_EXPECTED_BYTES = 410934256 + 43444261;
  var useServerMirror = false;
  var bootDone = false;
  var readyPckChunked = null;
  var readyWasmBuf = null;

  // 1. Guard indexedDB.open so GodotFS.init never hangs forever in cross-site iframes (e.g. Safari/iPadOS)
  try {
    if (window.indexedDB && typeof window.indexedDB.open === 'function') {
      var origIdbOpen = window.indexedDB.open.bind(window.indexedDB);
      window.indexedDB.open = function(){
        var req = origIdbOpen.apply(window.indexedDB, arguments);
        var settled = false;
        var markDone = function(){ settled = true; };
        try {
          req.addEventListener('success', markDone);
          req.addEventListener('error', markDone);
          req.addEventListener('upgradeneeded', markDone);
          req.addEventListener('blocked', function(){
            if (!settled) {
              settled = true;
              try { req.dispatchEvent(new Event('error')); } catch(e){}
            }
          });
          setTimeout(function(){
            if (!settled) {
              settled = true;
              try {
                if (typeof req.onerror === 'function') req.onerror(new Event('error'));
                else req.dispatchEvent(new Event('error'));
              } catch(e){}
            }
          }, 2500);
        } catch(e){}
        return req;
      };
    }
  } catch(e){}

  // 1b. Godot AudioWorklet baseURI resolution & AudioContext auto-resume (isolated to TNMN)
  try {
    if (typeof window.AudioWorklet !== 'undefined' && AudioWorklet.prototype && AudioWorklet.prototype.addModule) {
      var origAddModule = AudioWorklet.prototype.addModule;
      AudioWorklet.prototype.addModule = function(moduleURL, options){
        var self = this;
        try {
          var resolved = new URL(String(moduleURL), document.baseURI);
          if (resolved.origin !== window.location.origin && (resolved.protocol === 'http:' || resolved.protocol === 'https:')) {
            return origFetch(resolved.toString())
              .then(function(r){
                if (!r.ok) throw new Error('Worklet HTTP ' + r.status);
                return r.text();
              })
              .then(function(code){
                var blobUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
                return origAddModule.call(self, blobUrl, options);
              });
          }
          return origAddModule.call(self, resolved.toString(), options);
        } catch(e){}
        return origAddModule.call(self, moduleURL, options);
      };
    }
    var trackedAudioCtxs = [];
    var OrigAC = window.AudioContext || window.webkitAudioContext;
    if (typeof OrigAC === 'function') {
      var VelaAudioContext = function(opts){
        var ctx = (arguments.length > 0 && opts !== undefined) ? new OrigAC(opts) : new OrigAC();
        trackedAudioCtxs.push(ctx);
        return ctx;
      };
      VelaAudioContext.prototype = OrigAC.prototype;
      if (window.AudioContext) window.AudioContext = VelaAudioContext;
      if (window.webkitAudioContext) window.webkitAudioContext = VelaAudioContext;
      var resumeAllAudio = function(){
        for (var i = 0; i < trackedAudioCtxs.length; i++) {
          try {
            if (trackedAudioCtxs[i] && trackedAudioCtxs[i].state === 'suspended') {
              var res = trackedAudioCtxs[i].resume();
              if (res && typeof res.catch === 'function') res.catch(function(){});
            }
          } catch(e){}
        }
      };
      ['pointerdown', 'mousedown', 'touchstart', 'keydown'].forEach(function(evName){
        window.addEventListener(evName, resumeAllAudio, true);
      });
    }
  } catch(e){}

  // 2. Compile WebAssembly directly from our 43 MB ArrayBuffer (zero Blob, zero ReadableStream teeing)
  if (typeof WebAssembly !== 'undefined') {
    WebAssembly.instantiateStreaming = function(source, importObject){
      var bufPromise;
      if (readyWasmBuf) {
        var b = readyWasmBuf;
        readyWasmBuf = null;
        setGodotNotice('Compiling WebAssembly engine (43 MB)...', false);
        bufPromise = Promise.resolve(b);
      } else {
        bufPromise = Promise.resolve(source).then(function(resp){
          return resp.arrayBuffer();
        });
      }
      return bufPromise.then(function(buf){
        return WebAssembly.instantiate(buf, importObject);
      }).then(function(res){
        setGodotNotice('Engine compiled · Launching game...', false);
        return res;
      }).catch(function(err){
        setGodotNotice('WebAssembly error: ' + (err && err.message ? err.message : String(err)), true);
        throw err;
      });
    };
  }

  function sendDiag(stage, detail){
    try {
      var payload = JSON.stringify({
        v: 13,
        stage: String(stage || ''),
        detail: String(detail || ''),
        ua: (navigator && navigator.userAgent) ? navigator.userAgent.slice(0, 140) : '',
        pv: window.__velaEnginePatchVersion || 0
      });
      if (navigator && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon('/api/tnmn-diag', new Blob([payload], { type: 'application/json' }));
      } else {
        origFetch('/api/tnmn-diag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(function(){});
      }
    } catch(e){}
  }
  window.__velaSendDiag = sendDiag;

  // 3. Hand the virtual 20-chunk PCK descriptor directly to Godot's engine.preloadFile()
  //    (zero 411 MB contiguous ArrayBuffer allocation, zero MEMFS duplicate copy)
  try {
    var _realEngine = undefined;
    Object.defineProperty(window, 'Engine', {
      configurable: true,
      enumerable: true,
      get: function(){ return _realEngine; },
      set: function(RealEngine){
        if (typeof RealEngine !== 'function') {
          _realEngine = RealEngine;
          return;
        }
        var WrappedEngine = function(initConfig){
          var inst = new RealEngine(initConfig);
          if (inst && typeof inst.preloadFile === 'function') {
            var origPreload = inst.preloadFile.bind(inst);
            inst.preloadFile = function(file, destPath){
              if (typeof file === 'string' && file.indexOf('thats-not-my-neighbor.pck') !== -1 && readyPckChunked) {
                var chunked = readyPckChunked;
                readyPckChunked = null;
                sendDiag('preload_pck', 'chunks=' + chunked.chunks.length + ' bytes=' + chunked.totalSize);
                setGodotNotice('Game pack ready · Initializing WebAssembly engine...', false);
                return origPreload(chunked, destPath || file);
              }
              return origPreload(file, destPath);
            };
          }
          return inst;
        };
        try {
          Object.keys(RealEngine).forEach(function(k){ WrappedEngine[k] = RealEngine[k]; });
          WrappedEngine.prototype = RealEngine.prototype;
        } catch(e){}
        _realEngine = WrappedEngine;
      }
    });
  } catch(e){}

  var wasmParts = [];
  for (var j = 1; j <= 3; j++) wasmParts.push('thats-not-my-neighbor.wasm.part' + j);
  var pckParts = [];
  for (var i = 1; i <= 20; i++) pckParts.push('thats-not-my-neighbor.pck.part' + i);

  var totalParts = wasmParts.length + pckParts.length;
  var completed = 0;
  var bytesLoaded = 0;
  var startTime = Date.now();
  var lastUiUpdate = 0;
  var overlay = null;
  var barFill = null;
  var labelEl = null;
  var subEl = null;
  var btnRow = null;
  var retryBtn = null;
  var mirrorBtn = null;

  function setGodotNotice(text, isError){
    try {
      var notice = document.getElementById('status-notice');
      if (notice) {
        notice.style.display = 'block';
        notice.textContent = text;
        if (isError) {
          notice.style.borderColor = '#ef4444';
          notice.style.color = '#fecaca';
        }
      }
      var prog = document.getElementById('status-progress');
      if (prog && !isError) {
        prog.removeAttribute('value');
      }
    } catch(e){}
  }

  function ensureOverlay(){
    if (overlay || !document.body) return;
    overlay = document.createElement('div');
    overlay.id = 'vela-tnmn-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0A0C10;color:#f4f4f5;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center;';
    var title = document.createElement('div');
    title.textContent = "That's Not My Neighbor";
    title.style.cssText = 'font-size:19px;font-weight:700;margin-bottom:8px;letter-spacing:-0.01em;';
    labelEl = document.createElement('div');
    labelEl.textContent = 'Connecting to download server...';
    labelEl.style.cssText = 'font-size:14px;color:#e4e4e7;margin-bottom:6px;font-variant-numeric:tabular-nums;max-width:440px;';
    subEl = document.createElement('div');
    subEl.textContent = 'Full game size: 433 MB · Precompiled WASM + Chunked FS v13';
    subEl.style.cssText = 'font-size:12px;color:#71717a;margin-bottom:16px;font-variant-numeric:tabular-nums;max-width:440px;';
    var track = document.createElement('div');
    track.style.cssText = 'width:100%;max-width:360px;height:8px;background:#1e293b;border-radius:999px;overflow:hidden;';
    barFill = document.createElement('div');
    barFill.style.cssText = 'width:2%;height:100%;background:#10b981;transition:width 120ms linear;';
    track.appendChild(barFill);
    btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:8px;margin-top:18px;flex-wrap:wrap;justify-content:center;';
    mirrorBtn = document.createElement('button');
    mirrorBtn.type = 'button';
    mirrorBtn.textContent = 'Switch to Vela Mirror';
    mirrorBtn.style.cssText = 'padding:7px 14px;border-radius:8px;border:1px solid #27272a;background:#141821;color:#d4d4d8;font-size:12px;font-weight:600;cursor:pointer;';
    mirrorBtn.onclick = function(){
      try { sessionStorage.setItem('vela_tnmn_mirror', useServerMirror ? 'cdn' : 'mirror'); } catch(e){}
      window.location.reload();
    };
    retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.textContent = 'Retry';
    retryBtn.style.cssText = 'display:none;padding:7px 14px;border-radius:8px;border:1px solid #059669;background:#059669;color:#ffffff;font-size:12px;font-weight:600;cursor:pointer;';
    retryBtn.onclick = function(){ window.location.reload(); };
    btnRow.appendChild(mirrorBtn);
    btnRow.appendChild(retryBtn);
    overlay.appendChild(title);
    overlay.appendChild(labelEl);
    overlay.appendChild(subEl);
    overlay.appendChild(track);
    overlay.appendChild(btnRow);
    document.body.appendChild(overlay);
  }

  function updateProgress(msg, subMsg, pct, showRetry){
    ensureOverlay();
    if (labelEl) labelEl.textContent = msg;
    if (subEl && typeof subMsg === 'string') subEl.textContent = subMsg;
    if (barFill && typeof pct === 'number') barFill.style.width = Math.max(2, Math.min(100, pct)) + '%';
    if (retryBtn) retryBtn.style.display = showRetry ? 'inline-block' : 'none';
    if (mirrorBtn) mirrorBtn.textContent = useServerMirror ? 'Try Direct CDN' : 'Switch to Vela Mirror';
    var oldLt = document.getElementById('loading-text');
    if (oldLt) oldLt.style.display = 'none';
  }

  function refreshDownloadUi(force){
    var now = Date.now();
    if (!force && now - lastUiUpdate < 120) return;
    lastUiUpdate = now;
    var pct = Math.min(99, Math.round((bytesLoaded / TOTAL_EXPECTED_BYTES) * 100));
    var mb = (bytesLoaded / (1024 * 1024)).toFixed(1);
    var totalMb = (TOTAL_EXPECTED_BYTES / (1024 * 1024)).toFixed(0);
    var elapsedSec = Math.max(0.5, (now - startTime) / 1000);
    var speedMbps = ((bytesLoaded / (1024 * 1024)) / elapsedSec).toFixed(1);
    var srcLabel = useServerMirror ? 'Vela Mirror' : 'Fast CDN';
    updateProgress(
      'Downloading: ' + mb + ' / ' + totalMb + ' MB (' + pct + '%)',
      completed + ' / ' + totalParts + ' files · ' + speedMbps + ' MB/s · ' + srcLabel,
      pct,
      false
    );
  }

  window.addEventListener('error', function(ev){
    if (ev && ev.message) {
      if (!bootDone) {
        updateProgress('Game startup error: ' + ev.message, 'Try Retry or Switch to Vela Mirror below.', 100, true);
      } else {
        setGodotNotice('Startup error: ' + ev.message, true);
      }
    }
  });
  window.addEventListener('unhandledrejection', function(ev){
    var msg = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : 'Unknown engine error';
    if (!bootDone) {
      updateProgress('Startup error: ' + msg, 'Click Retry below to reload.', 100, true);
    } else {
      setGodotNotice('Startup error: ' + msg, true);
    }
  });

  function probeCdnFast(){
    try {
      var pref = sessionStorage.getItem('vela_tnmn_mirror');
      if (pref === 'mirror') { useServerMirror = true; return Promise.resolve(); }
      if (pref === 'cdn') { useServerMirror = false; return Promise.resolve(); }
    } catch(e){}

    return new Promise(function(resolve){
      var done = false;
      var xhr = new XMLHttpRequest();
      var timer = setTimeout(function(){
        if (done) return;
        done = true;
        try { xhr.abort(); } catch(e){}
        useServerMirror = true;
        resolve();
      }, 3000);
      xhr.open('GET', CDN_BASE + 'style.css', true);
      xhr.onload = function(){
        if (done) return;
        done = true;
        clearTimeout(timer);
        useServerMirror = !(xhr.status >= 200 && xhr.status < 300);
        resolve();
      };
      xhr.onerror = function(){
        if (done) return;
        done = true;
        clearTimeout(timer);
        useServerMirror = true;
        resolve();
      };
      try { xhr.send(); } catch(e) {
        if (!done) {
          done = true;
          clearTimeout(timer);
          useServerMirror = true;
          resolve();
        }
      }
    });
  }

  // Download each chunk directly as an in-memory ArrayBuffer (never touches browser Blob disk storage)
  function fetchPartArrayBuffer(partName, attempt){
    return new Promise(function(resolve, reject){
      var forceMirror = (partName === 'thats-not-my-neighbor.pck.part1' || partName === 'thats-not-my-neighbor.pck.part20');
      var url = forceMirror
        ? (MIRROR_BASE + partName + '?v=13')
        : ((useServerMirror ? MIRROR_BASE : CDN_BASE) + partName);
      var xhr = new XMLHttpRequest();
      var partLoaded = 0;
      var settled = false;
      var stallTimer = null;

      function armStall(ms){
        if (stallTimer) clearTimeout(stallTimer);
        stallTimer = setTimeout(function(){
          if (settled) return;
          try { xhr.abort(); } catch(e){}
          fail(new Error('Connection stalled on ' + partName));
        }, ms);
      }

      function fail(err){
        if (settled) return;
        settled = true;
        if (stallTimer) clearTimeout(stallTimer);
        if (partLoaded > 0) {
          bytesLoaded = Math.max(0, bytesLoaded - partLoaded);
          partLoaded = 0;
        }
        if (!useServerMirror) {
          useServerMirror = true;
          refreshDownloadUi(true);
          fetchPartArrayBuffer(partName, attempt).then(resolve, reject);
          return;
        }
        if (attempt < 3) {
          setTimeout(function(){
            fetchPartArrayBuffer(partName, attempt + 1).then(resolve, reject);
          }, 700 * (attempt + 1));
          return;
        }
        reject(err);
      }

      armStall(12000);
      xhr.open('GET', url, true);
      xhr.responseType = 'arraybuffer';
      xhr.onprogress = function(ev){
        if (settled) return;
        armStall(20000);
        if (ev && typeof ev.loaded === 'number' && ev.loaded > partLoaded) {
          var delta = ev.loaded - partLoaded;
          partLoaded = ev.loaded;
          bytesLoaded += delta;
          refreshDownloadUi(false);
        }
      };
      xhr.onload = function(){
        if (settled) return;
        if (xhr.status >= 200 && xhr.status < 300 && xhr.response instanceof ArrayBuffer) {
          settled = true;
          if (stallTimer) clearTimeout(stallTimer);
          var ab = xhr.response;
          if (ab.byteLength > partLoaded) {
            bytesLoaded += (ab.byteLength - partLoaded);
            partLoaded = ab.byteLength;
          }
          resolve(ab);
        } else {
          fail(new Error('HTTP ' + xhr.status + ' on ' + partName));
        }
      };
      xhr.onerror = function(){ fail(new Error('Network error on ' + partName)); };
      xhr.onabort = function(){ fail(new Error('Aborted ' + partName)); };
      try {
        xhr.send();
      } catch(e) {
        fail(e);
      }
    });
  }

  function downloadAllParts(){
    // Phase 1: Download ONLY the 3 small WASM parts (43 MB) and compile WebAssembly.Module FIRST,
    // then immediately free the 43 MB raw buffer BEFORE downloading the 411 MB PCK chunks.
    // This cuts peak RAM during WASM JIT compilation by hundreds of megabytes on iPadOS/mobile Safari.
    var wasmViews = new Array(wasmParts.length);
    var pckChunks = new Array(pckParts.length);

    function runQueue(items, onChunk){
      var nextIdx = 0;
      function worker(){
        if (nextIdx >= items.length) return Promise.resolve();
        var item = items[nextIdx++];
        return fetchPartArrayBuffer(item.name, 0).then(function(ab){
          onChunk(item.idx, new Uint8Array(ab));
          completed++;
          refreshDownloadUi(true);
          return worker();
        });
      }
      return Promise.all([worker(), worker()]);
    }

    var wasmTasks = [];
    for (var w = 0; w < wasmParts.length; w++) {
      wasmTasks.push({ idx: w, name: wasmParts[w] });
    }
    var pckTasks = [];
    for (var p = 0; p < pckParts.length; p++) {
      pckTasks.push({ idx: p, name: pckParts[p] });
    }

    return runQueue(wasmTasks, function(idx, view){
      wasmViews[idx] = view;
    }).then(function(){
      sendDiag('wasm_downloaded', 'parts=3');
      updateProgress('Compiling WebAssembly engine (43 MB)...', 'Pre-compiling engine before downloading game pack · v13', 10, false);
      var wasmTotal = 0;
      for (var k = 0; k < wasmViews.length; k++) wasmTotal += wasmViews[k].byteLength;
      var wasmOut = new Uint8Array(wasmTotal);
      var wPos = 0;
      for (var k = 0; k < wasmViews.length; k++) {
        wasmOut.set(wasmViews[k], wPos);
        wPos += wasmViews[k].byteLength;
        wasmViews[k] = null;
      }
      var rawWasmBuf = wasmOut.buffer;
      wasmOut = null;
      return new Promise(function(resolve){ setTimeout(resolve, 40); }).then(function(){
        return WebAssembly.compile(rawWasmBuf).then(function(compiledMod){
          rawWasmBuf = null;
          sendDiag('wasm_compiled', 'ok');
          return compiledMod;
        });
      });
    }).then(function(compiledMod){
      refreshDownloadUi(true);
      return runQueue(pckTasks, function(idx, view){
        pckChunks[idx] = view;
      }).then(function(){
        var offsets = new Array(pckChunks.length);
        var pckTotal = 0;
        for (var j = 0; j < pckChunks.length; j++) {
          offsets[j] = pckTotal;
          pckTotal += pckChunks[j].byteLength;
        }
        sendDiag('pck_downloaded', 'total=' + pckTotal);
        return {
          wasmModule: compiledMod,
          pckChunked: {
            __velaChunked: true,
            chunks: pckChunks,
            offsets: offsets,
            totalSize: pckTotal,
            length: pckTotal
          }
        };
      });
    });
  }

  function startDownload(){
    sendDiag('start', 'v13');
    updateProgress('Checking fastest download server...', 'Full game size: 433 MB · Precompiled WASM + Chunked FS v13', 2, false);
    probeCdnFast().then(function(){
      startTime = Date.now();
      refreshDownloadUi(true);
      return downloadAllParts();
    }).then(function(merged){
      readyPckChunked = merged.pckChunked;
      readyWasmBuf = null;
      window.__velaTnmnWasmModule = merged.wasmModule;
      window.__velaTnmnWasmBuf = null;
      window.__velaSetGodotNotice = setGodotNotice;
      merged.pckChunked = null;
      merged.wasmModule = null;

      window.fetch = function(input, init){
        var u = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        if (u.indexOf('thats-not-my-neighbor.wasm') !== -1 && u.indexOf('.part') === -1) {
          return Promise.resolve(new Response(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]), {
            status: 200,
            statusText: 'OK',
            headers: { 'Content-Type': 'application/wasm' }
          }));
        }
        return origFetch(input, init);
      };

      updateProgress("Launching That's Not My Neighbor...", 'Starting precompiled Godot WebAssembly runtime...', 100, false);

      var waitedMs = 0;
      function boot(){
        if (typeof window.godotrunfunction === 'function') {
          if (window.__velaEnginePatchVersion !== 13) {
            sendDiag('stale_engine_js', 'pv=' + window.__velaEnginePatchVersion);
            updateProgress('Outdated cached engine script detected.', 'Tap Retry to reload with v13.', 100, true);
            return;
          }
          bootDone = true;
          sendDiag('calling_godotrun', 'ok');
          try {
            window.godotrunfunction();
          } catch(e) {
            bootDone = false;
            sendDiag('godotrun_throw', e && e.message ? e.message : String(e));
            updateProgress('Engine startup error: ' + (e && e.message ? e.message : String(e)), '', 100, true);
            return;
          }
          setTimeout(function(){
            if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
          }, 250);
        } else if (waitedMs < 20000) {
          waitedMs += 100;
          setTimeout(boot, 100);
        } else {
          sendDiag('godotrun_timeout', '20s');
          updateProgress('Game engine script did not finish loading.', 'Click Retry or Switch to Vela Mirror below.', 100, true);
        }
      }
      boot();
    }).catch(function(err){
      sendDiag('download_error', err && err.message ? err.message : String(err));
      updateProgress('Download interrupted: ' + (err && err.message ? err.message : 'Network error'), 'Try Retry or Switch to Vela Mirror below.', 0, true);
    });
  }

  if (document.body) {
    setTimeout(startDownload, 0);
  } else {
    document.addEventListener('DOMContentLoaded', startDownload);
  }
})();
</script>`;

function rewriteCdnUrlsInText(text: string, useMirror: boolean): string {
  let out = text;

  // Always rewrite blocked/dead upstream CDNs (jsDelivr blocks gn-math & genizy; githack returns 403)
  out = out.replace(
    /https?:\/\/cdn\.jsdelivr\.net\/gh\/(gn-math|genizy)\/([a-zA-Z0-9._-]+)(?:@([a-zA-Z0-9._-]+))?\//gi,
    (_m, owner: string, repo: string, ref?: string) => `/api/gh-asset/${owner}/${repo}/${ref || 'main'}/`
  );

  out = out.replace(
    /https?:\/\/(?:rawcdn\.githack\.com|raw\.githack\.com)\/([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)\//gi,
    (match, owner: string, repo: string, ref: string) => {
      if (
        owner.toLowerCase() === 'giorgirick2-gif' &&
        repo.toLowerCase() === 'game-webports-onawebsite'
      ) {
        return match;
      }
      return `/api/gh-asset/${owner}/${repo}/${ref}/`;
    }
  );

  // Only route healthy jsDelivr/GitHub repos through Vela's mirror when Mirror mode is explicitly enabled
  if (useMirror) {
    out = out.replace(
      /https?:\/\/cdn\.jsdelivr\.net\/gh\/([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)(?:@([a-zA-Z0-9._-]+))?\//gi,
      (match, owner: string, repo: string, ref?: string) => {
        if (
          owner.toLowerCase() === 'giorgirick2-gif' &&
          repo.toLowerCase() === 'game-webports-onawebsite'
        ) {
          return match;
        }
        return `/api/gh-asset/${owner}/${repo}/${ref || 'latest'}/`;
      }
    );

    out = out.replace(
      /https?:\/\/(?:raw\.githubusercontent\.com|cdn\.statically\.io\/gh)\/([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)\//gi,
      (match, owner: string, repo: string, ref: string) => {
        if (
          owner.toLowerCase() === 'giorgirick2-gif' &&
          repo.toLowerCase() === 'game-webports-onawebsite'
        ) {
          return match;
        }
        return `/api/gh-asset/${owner}/${repo}/${ref}/`;
      }
    );
  }

  return out;
}

function patchGameHtml(html: string, defaultBaseHref: string, useMirror = false): string {
  let out = html;

  // Normalize malformed gn-math doctype comments (e.g. "<!DOCTYPE html-->" in Block Blast)
  out = out.replace(/^\s*<!DOCTYPE\s+html-->/i, '<!DOCTYPE html>');

  // Strip Google Analytics / AdSense / Cloudflare beacon scripts from gn-math HTML files
  out = out.replace(/<script[^>]*googletagmanager\.com[^>]*><\/script>/gi, '');
  out = out.replace(/<script[^>]*pagead2\.googlesyndication\.com[^>]*><\/script>/gi, '');
  out = out.replace(/<script[^>]*static\.cloudflareinsights\.com[^>]*><\/script>/gi, '');
  out = out.replace(/<script[^>]*>\s*window\.dataLayer\s*=\s*window\.dataLayer[\s\S]*?<\/script>/gi, '');
  // Strip gn-math obfuscated anti-embed / ad-enforcer wrapper scripts (data-r="<hex>")
  // which inject third-party ad scripts and call window.stop(); window.location.replace('about:blank') when blocked
  out = out.replace(/<script\b[^>]*\bdata-r\s*=\s*(?:"[0-9a-f]{4,16}"|'[0-9a-f]{4,16}')[^>]*>[\s\S]*?<\/script>/gi, '');
  out = out.replace(/\s+nonce\s*=\s*(['"])[^'"]*\1/gi, '');

  // Fix unarchiver.min.js @main bug (e.g. Hide N Seek & YouTube Playables Unity .wasm.zip games):
  // unarchiver.min.js's currentScriptPath() detects Firefox via stack.indexOf('@'), which misfires
  // on Chrome when jsDelivr URLs contain '@main', 404-ing on .../main/.../lib/jszip.min.js forever.
  if (/unarchiver(?:\.min)?\.js/i.test(out)) {
    out = out.replace(
      /<script\b[^>]*\bsrc\s*=\s*(["'])([^"']*unarchiver(?:\.min)?\.js(?:[?#][^"']*)?)\1[^>]*>[\s\S]*?<\/script>/gi,
      (match, _quote: string, srcVal: string) => {
        const lastSlash = srcVal.lastIndexOf('/');
        const prefix = lastSlash >= 0 ? srcVal.slice(0, lastSlash + 1) : '';
        return (
          `<script src="${prefix}lib/jszip.min.js"></script>\n` +
          `${match}\n` +
          `<script data-vela-unarchiver-fix="1">(function(){try{` +
          `var b=document.querySelector('base');var h=(b&&b.href)?b.href:document.baseURI;` +
          `var dir=h.substring(0,h.lastIndexOf('/')+1)+'${prefix}';` +
          `if(typeof Unarchiver!=='undefined'){Unarchiver.loadedFormats=Unarchiver.loadedFormats||{};if(typeof JSZip!=='undefined'){Unarchiver.loadedFormats.zip=Promise.resolve();}}` +
          `if(typeof window.currentScriptPath==='function'){window.currentScriptPath=function(){return dir;};}` +
          `}catch(e){}})();</script>`
        );
      }
    );
  }

  // Fix Minecraft 1.21.4 (183.html): upstream gn-math file is a dead "This minecraft version is broken" stub.
  // Serve the live zardoy/minecraft-web-client (mcraft.fun), with optional Mirror proxy fallback.
  if (/This minecraft version is broken/i.test(out)) {
    const targetSrc = useMirror
      ? `/api/proxy?url=${encodeURIComponent('https://mcraft.fun/')}`
      : 'https://mcraft.fun/';
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Minecraft 1.21.4</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #000; font-family: system-ui, -apple-system, sans-serif; }
    iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; background: #000; }
  </style>
</head>
<body>
  <iframe src="${targetSrc}" allow="fullscreen; pointer-lock; gamepad; clipboard-read; clipboard-write; autoplay" allowfullscreen referrerpolicy="no-referrer"></iframe>
</body>
</html>`;
  }

  // Fix Minecraft 1.12.2 (182-f.html) & Minecraft 1.5.2 (297-f.html):
  // Eaglercraft spawns same-origin Web Workers (classes.js / worker_bootstrap.js) for Singleplayer.
  // Routing their base URLs through same-origin /api/gh-asset/ eliminates cross-origin SecurityError and school-CDN blocks.
  if (out.includes('XxFluffyAsherxX/Eaglercraft-1.12.2')) {
    out = out.replace(
      /https?:\/\/cdn\.jsdelivr\.net\/gh\/XxFluffyAsherxX\/Eaglercraft-1\.12\.2(?:@main)?\/Web\//gi,
      '/api/gh-asset/XxFluffyAsherxX/Eaglercraft-1.12.2/main/Web/'
    );
  }
  if (out.includes('EndemansetNEW/eaglercraft1.5.2')) {
    out = out.replace(
      /https?:\/\/cdn\.jsdelivr\.net\/gh\/EndemansetNEW\/eaglercraft1\.5\.2(?:@main)?\//gi,
      '/api/gh-asset/EndemansetNEW/eaglercraft1.5.2/main/'
    );
  }

  // Fix Minecraft Pocket Edition (754-fix2.html):
  // 1) Strip cross-origin sw.js Service Worker registration (fails SecurityError & risks hijacking /api/ scope).
  // 2) Serve assets same-origin via /api/gh-asset/bubblfan/mcpeweb/main/ and wire Module.locateFile for index.wasm/index.data.
  if (out.includes('bubblfan/mcpeweb')) {
    out = out.replace(
      /https?:\/\/cdn\.jsdelivr\.net\/gh\/bubblfan\/mcpeweb(?:@[a-zA-Z0-9._-]+)?\//gi,
      '/api/gh-asset/bubblfan/mcpeweb/main/'
    );
    out = out.replace(
      /<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?navigator\.serviceWorker\.register\((?:(?!<\/script>)[\s\S])*?<\/script>/gi,
      ''
    );
    out = out.replace(
      /var\s+Module\s*=\s*\{\s*canvas:\s*document\.getElementById\(["']canvas["']\)\s*\}/,
      'var Module = { canvas: document.getElementById("canvas"), locateFile: function(p) { return "/api/gh-asset/bubblfan/mcpeweb/main/" + p; } }'
    );
  }

  // Darken the real built-in Minecraft / Eaglercraft load countdown screens and eliminate white backgrounds
  if (
    /eaglercraft|mcpeweb|launch_countdown_screen|<title[^>]*>[^<]*minecraft/i.test(out)
  ) {
    const mcBlackStyle =
      '<style data-adamx-mc-black="1">' +
      'html,body,#game_frame,#game,#launch_countdown_screen,#locally{background:#000!important;background-color:#000!important;color:#52525b!important;}' +
      '#launch_countdown_screen h1,#launch_countdown_screen h2,#launch_countdown_screen h3,#locally h1,#locally h2,#locally h3,#locally p{color:#52525b!important;}' +
      '#launchCountdownNumber,#countdown{color:#71717a!important;}' +
      '#launch_countdown_screen span[style*="color"],#launch_countdown_screen a,#locally span[style*="color"],#locally a{color:#7f1d1d!important;}' +
      '#launch_countdown_screen div[style*="border"]{border-color:#27272a!important;background-color:#09090b!important;}' +
      '#launchCountdownProgress{background-color:#3f3f46!important;}' +
      '</style>';
    if (/<head[^>]*>/i.test(out)) {
      out = out.replace(/<head[^>]*>/i, (m) => `${m}${mcBlackStyle}`);
    } else {
      out = `${mcBlackStyle}${out}`;
    }
  }

  // Fix Run 1 (175-fix.html) & Run 2 (176-fix.html):
  // Upstream HTML has unclosed <object> tags, missing MIME type on <embed>, and loads both Ruffle and the SWF
  // directly from cdn.jsdelivr.net (blocked on school networks). Serve a clean full-viewport Ruffle player
  // loading both Ruffle WASM and the SWF strictly via same-origin mirrors.
  if (
    out.includes('freebuisness/assets') &&
    (/\/175\/Run\.swf/i.test(out) || /\/176\/Run2\.swf/i.test(out))
  ) {
    const isRun2 = /\/176\/Run2\.swf/i.test(out);
    const title = isRun2 ? 'Run 2' : 'Run 1';
    const swfUrl = isRun2
      ? '/api/gh-asset/freebuisness/assets/main/176/Run2.swf'
      : '/api/gh-asset/freebuisness/assets/main/175/Run.swf';
    const ruffleBase =
      '/api/cdn-asset/cdn.jsdelivr.net/npm/@ruffle-rs/ruffle@0.2.0-nightly.2025.10.2/';
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
  <title>${title}</title>
  ${buildGameCompatShimScript(true)}
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }
    #ruffle-stage { position: fixed; inset: 0; width: 100vw; height: 100vh; display: flex; align-items: center; justify-content: center; background: #000; }
    #ruffle-stage ruffle-player { width: 100%; height: 100%; display: block; }
    #load-status { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: #e4e4e7; font-family: system-ui, -apple-system, sans-serif; font-size: 13px; background: #05070c; z-index: 10; transition: opacity 0.25s ease; }
    #load-status.hidden { opacity: 0; pointer-events: none; }
    .spinner { width: 28px; height: 28px; border: 2.5px solid rgba(255,255,255,0.16); border-top-color: #10b981; border-radius: 50%; animation: spin 0.75s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
  </style>
  <script>
    window.RufflePlayer = window.RufflePlayer || {};
    window.RufflePlayer.config = {
      publicPath: ${JSON.stringify(ruffleBase)},
      autoplay: "on",
      unmuteOverlay: "hidden",
      backgroundColor: "#000000",
      letterbox: "on",
      scale: "showAll",
      quality: "high",
      allowScriptAccess: false,
      splashScreen: false,
      contextMenu: "off"
    };
  </script>
  <script src="${ruffleBase}ruffle.min.js"></script>
</head>
<body>
  <div id="load-status">
    <div class="spinner"></div>
    <div id="load-text">Loading ${title}...</div>
  </div>
  <div id="ruffle-stage"></div>
  <script>
    (function () {
      var stage = document.getElementById("ruffle-stage");
      var statusEl = document.getElementById("load-status");
      var textEl = document.getElementById("load-text");
      function focusStage(el) {
        try { window.focus(); if (el && el.focus) el.focus(); } catch (e) {}
      }
      window.addEventListener("keydown", function (e) {
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "].indexOf(e.key) !== -1) {
          e.preventDefault();
        }
      }, { passive: false });
      function boot() {
        var ruffle = window.RufflePlayer && window.RufflePlayer.newest ? window.RufflePlayer.newest() : null;
        if (!ruffle) {
          if (textEl) textEl.textContent = "Failed to initialize Flash emulator. Try reloading.";
          return;
        }
        var player = ruffle.createPlayer();
        player.style.width = "100%";
        player.style.height = "100%";
        stage.innerHTML = "";
        stage.appendChild(player);
        player.addEventListener("pointerdown", function () { focusStage(player); });
        player.load({ url: ${JSON.stringify(swfUrl)} }).then(function () {
          if (statusEl) statusEl.classList.add("hidden");
          focusStage(player);
        }).catch(function (err) {
          if (textEl) textEl.textContent = "Could not load ${title}: " + (err && err.message ? err.message : String(err));
        });
      }
      if (document.readyState === "loading") {
        window.addEventListener("DOMContentLoaded", boot);
      } else {
        boot();
      }
    })();
  </script>
</body>
</html>`;
  }

  // Fix Run 3 (177-fix.html):
  // 1) Upstream misses <meta id="viewport">, throwing TypeError on HiDPI screens (devicePixelRatio > 2) before lime.embed runs.
  // 2) Cross-origin jsDelivr <base> gets blocked on school networks & hits WebGL/Audio CORS limits.
  // 3) Hardcoded 800x600 size instead of responsive full-viewport (0, 0).
  if (
    out.includes('lekug/lekug.github.io') &&
    out.includes('tn6pS9dCf37xAhkJv')
  ) {
    const run3Base = '/api/gh-asset/lekug/lekug.github.io/main/tn6pS9dCf37xAhkJv/';
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta id="viewport" name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Run 3</title>
  <base href="${run3Base}" />
  ${buildGameCompatShimScript(true)}
  <script type="text/javascript" src="./Run3.js"></script>
  <script>
    window.addEventListener("touchmove", function (event) { event.preventDefault(); }, { capture: false, passive: false });
    window.addEventListener("keydown", function (e) {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "].indexOf(e.key) !== -1) {
        e.preventDefault();
      }
    }, { passive: false });
    if (typeof window.devicePixelRatio !== "undefined" && window.devicePixelRatio > 2) {
      var meta = document.getElementById("viewport");
      if (meta) {
        meta.setAttribute("content", "width=device-width, initial-scale=" + (2 / window.devicePixelRatio) + ", user-scalable=no");
      }
    }
  </script>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #000000; }
    #openfl-content { background: #000000; width: 100%; height: 100%; }
    @font-face {
      font-family: 'Comfortaa Bold';
      src: url('font/COMFORTAA-BOLD.eot?#iefix') format('embedded-opentype'),
           url('font/COMFORTAA-BOLD.woff') format('woff'),
           url('font/COMFORTAA-BOLD.TTF') format('truetype'),
           url('font/COMFORTAA-BOLD.svg#Comfortaa%20Bold') format('svg');
      font-weight: normal;
      font-style: normal;
    }
    @font-face {
      font-family: 'Comfortaa';
      src: url('font/Comfortaa.eot?#iefix') format('embedded-opentype'),
           url('font/Comfortaa.woff') format('woff'),
           url('font/Comfortaa.otf') format('truetype');
      font-weight: normal;
      font-style: normal;
    }
    @font-face {
      font-family: 'Permanent Marker';
      src: url('font/PERMANENTMARKER.eot?#iefix') format('embedded-opentype'),
           url('font/PERMANENTMARKER.woff') format('woff'),
           url('font/PERMANENTMARKER.TTF') format('truetype'),
           url('font/PERMANENTMARKER.svg#Permanent%20Marker') format('svg');
      font-weight: normal;
      font-style: normal;
    }
  </style>
</head>
<body>
  <div id="openfl-content"></div>
  <script type="text/javascript">
    if (typeof lime !== "undefined" && typeof lime.embed === "function") {
      lime.embed("Run3", "openfl-content", 0, 0, { parameters: {} });
    }
    window.addEventListener("pointerdown", function () { try { window.focus(); } catch (e) {} });
  </script>
</body>
</html>`;
  }

  // Fix Color Water Sort 3D (15-fix2.html):
  // 1) PlayCanvas __start__.js executes `document.head.querySelector('style').innerHTML += css`, which throws
  //    TypeError (reading 'innerHTML' of null) because upstream HTML omits a <style> tag in <head>, halting
  //    app.preload() and app.start() forever.
  // 2) Route assets strictly through same-origin /api/gh-asset/ mirror so school networks cannot block cdn.jsdelivr.net
  //    and WebGL/XHR assets never hit CORS failures.
  // 3) Boot GameInterface.init() after DOMContentLoaded so document.body is guaranteed to exist for canvas & loader.
  // 4) Fall back the 16 missing upstream Theme3..Theme18 texture files to Theme2.png so switching themes never 404s.
  if (out.includes('color-water-sort-3d') && out.includes('GameInterface.init')) {
    const waterSortBase =
      '/api/gh-asset/bubbls/youtube-playables/7c0b0f0a4803764b608f96649e0970d56c2b860a/color-water-sort-3d/';
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover" />
  <title>Color Water Sort 3D</title>
  <base href="${waterSortBase}" />
  ${buildGameCompatShimScript(true)}
  <link rel="stylesheet" type="text/css" href="styles.css" />
  <link rel="manifest" href="manifest.json" />
  <style id="playcanvas-style">
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background-color: #1d292c; }
  </style>
  <script>
    (function () {
      var MISSING_THEME_RE = new RegExp('files/assets/1869749(?:2[2-57]|3[24-689]|4[0-4])/1/Theme(?:[3-9]|1[0-8])\\\\.(?:png|jpg)(?:[?#].*)?$', 'i');
      var FALLBACK_THEME = 'files/assets/186974937/1/Theme2.png';
      function patchThemeUrl(u) {
        if (typeof u === 'string' && MISSING_THEME_RE.test(u)) {
          return u.replace(MISSING_THEME_RE, FALLBACK_THEME);
        }
        return u;
      }
      try {
        var imgDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
        if (imgDesc && imgDesc.set) {
          Object.defineProperty(HTMLImageElement.prototype, 'src', {
            configurable: true,
            enumerable: imgDesc.enumerable,
            get: imgDesc.get,
            set: function (v) { return imgDesc.set.call(this, patchThemeUrl(v)); }
          });
        }
      } catch (e) {}
      try {
        var origXhrOpen = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function (method, url) {
          var args = Array.prototype.slice.call(arguments);
          args[1] = patchThemeUrl(url);
          return origXhrOpen.apply(this, args);
        };
      } catch (e) {}
      try {
        if (typeof window.fetch === 'function') {
          var origFetch = window.fetch.bind(window);
          window.fetch = function (input, init) {
            if (typeof input === 'string') {
              return origFetch(patchThemeUrl(input), init);
            }
            return origFetch(input, init);
          };
        }
      } catch (e) {}
    })();

    if (!window.ytgame) {
      var SAVE_KEY = 'color-water-sort-3d-save';
      window.ytgame = {
        SDK_VERSION: 'standalone',
        IN_PLAYABLES_ENV: false,
        SdkError: function (t) { this.errorType = t; this.message = ''; },
        SdkErrorType: { UNDEFINED: 0, GAMEAPI_UNDEFINED: 1 },
        game: {
          firstFrameReady: function () {},
          gameReady: function () {},
          loadData: function () {
            try {
              var raw = localStorage.getItem(SAVE_KEY);
              return Promise.resolve(raw && raw.trim() ? raw : '{}');
            } catch (e) {
              return Promise.resolve('{}');
            }
          },
          saveData: function (data) {
            try {
              localStorage.setItem(SAVE_KEY, typeof data === 'string' ? data : JSON.stringify(data || {}));
            } catch (e) {}
            return Promise.resolve();
          }
        },
        engagement: { sendScore: function () { return Promise.resolve(); } },
        ads: {
          requestAd: function () { return Promise.resolve(1); },
          requestInterstitialAd: function () { return Promise.resolve(); },
          AdResult: { UNKNOWN: 0, SHOWED: 1, REJECTED: 3, DISMISSED: 2 }
        },
        health: { logError: function () {}, logWarning: function () {} },
        system: {
          getLanguage: function () { return Promise.resolve('en'); },
          isAudioEnabled: function () { return true; },
          onAudioEnabledChange: function () { return function () {}; },
          onPause: function () { return function () {}; },
          onResume: function () { return function () {}; }
        }
      };
      window.ytgamehelper = { myConsoleLog: function () {} };
    }
    try { window.ytgame.game.firstFrameReady(); } catch (e) {}
  </script>
  <script src="game-interface.js?gameId=color-water-sort-3d"></script>
</head>
<body style="background-color:#1d292c;">
  <script>
    (function () {
      function bootWaterSort() {
        if (!window.GameInterface || typeof window.GameInterface.init !== 'function') {
          return;
        }
        window.GameInterface.init([
          'playcanvas-stable.min.js',
          '__settings__.js',
          '__start__.js',
          '__loading__.js'
        ]);
      }
      if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', bootWaterSort);
      } else {
        bootWaterSort();
      }
      window.addEventListener('pointerdown', function () {
        try { window.focus(); } catch (e) {}
      });
    })();
  </script>
</body>
</html>`;
  }

  // Fix Time Shooter 1 (199-fix.html), Time Shooter 2 (200-fix.html), and Time Shooter 3: SWAT (201-fix2.html):
  // 1) All 3 Unity WebGL frameworks call undefined globals showFullscrenAd() [exact typo], showRewardedAd(), and saveData() (TS1),
  //    throwing ReferenceError inside WASM and freezing/crashing gameplay.
  // 2) All 3 wait on gdsdk + GD_OPTIONS.onEvent({ name: "SDK_GAME_START" }) to resume Unity; TS3 also tries to inject <script id="gamedistribution-jssdk" src="">
  //    and loads ts3.loader.js twice inside a stray <module> tag.
  // 3) Route all assets strictly through same-origin /api/gh-asset/ mirrors so school networks cannot block them.
  const ts1Match = out.includes('freebuisness/assets') && out.includes('TimeGD.loader.js');
  const ts2Match = out.includes('freebuisness/assets') && out.includes('TimeShooter2_GD.loader.js');
  const ts3Match = out.includes('mistirk/google') && out.includes('ts3.loader.js');
  if (ts1Match || ts2Match || ts3Match) {
    const tsCfg = ts1Match
      ? {
          title: 'Time Shooter 1',
          baseHref: '/api/gh-asset/freebuisness/assets/main/199/',
          styleHref: 'TemplateData/style.css',
          logoSrc: 'logo.png',
          bgSrc: 'Build/TimeGD.jpg',
          loaderUrl: 'Build/TimeGD.loader.js',
          dataUrl: 'Build/TimeGD.data.unityweb',
          frameworkUrl: 'Build/TimeGD.framework.js.unityweb',
          codeUrl: 'Build/TimeGD.wasm.unityweb',
          companyName: 'g80g',
          productName: 'Time Shooter',
          productVersion: '1.0',
        }
      : ts2Match
      ? {
          title: 'Time Shooter 2',
          baseHref: '/api/gh-asset/freebuisness/assets/main/200/',
          styleHref: 'TemplateData/style.css',
          logoSrc: 'logo.png',
          bgSrc: 'Build/TimeShooter2_GD.jpg',
          loaderUrl: 'Build/TimeShooter2_GD.loader.js',
          dataUrl: 'Build/TimeShooter2_GD.data.unityweb',
          frameworkUrl: 'Build/TimeShooter2_GD.framework.js.unityweb',
          codeUrl: 'Build/TimeShooter2_GD.wasm.unityweb',
          companyName: 'g80g',
          productName: 'Time Shooter 2',
          productVersion: '0.1',
        }
      : {
          title: 'Time Shooter 3: SWAT',
          baseHref: '/api/gh-asset/mistirk/google/eebffdf79a14f6e01e153d5cd4bed23c432874fb/version/time-s3/',
          styleHref: 'style.css',
          logoSrc: 'logo.png',
          bgSrc: 'ts3.jpg',
          loaderUrl: 'ts3.loader.js',
          dataUrl: 'ts3.data',
          frameworkUrl: 'ts3.framework.js',
          codeUrl: 'ts3.wasm',
          companyName: 'GoGoMan',
          productName: 'Time Shooter SWAT',
          productVersion: '0.03',
        };
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
  <title>${tsCfg.title}</title>
  <base href="${tsCfg.baseHref}" />
  ${buildGameCompatShimScript(true)}
  <!-- Pre-register id so TS3 _SDK_Init skips injecting an empty-src script tag -->
  <script id="gamedistribution-jssdk" type="text/plain"></script>
  <link rel="stylesheet" href="${tsCfg.styleHref}" />
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #090b10; }
    #unity-container { position: fixed; inset: 0; width: 100vw !important; height: 100vh !important; }
    #unity-canvas { width: 100% !important; height: 100% !important; display: block; background: url("${tsCfg.bgSrc}") center / cover no-repeat #090b10; }
    #ts-error { display: none; position: fixed; inset: 0; z-index: 9999; background: rgba(9, 11, 16, 0.94); color: #f4f4f5; font-family: system-ui, -apple-system, sans-serif; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; text-align: center; }
    #ts-error button { background: #10b981; color: #fff; border: 0; border-radius: 8px; padding: 8px 16px; font-weight: 600; cursor: pointer; }
  </style>
  <script>
    (function () {
      var unityInst = null;
      window.__setTsUnityInstance = function (inst) { unityInst = inst; };
      function sendUnity(obj, fn, arg) {
        try {
          if (unityInst && typeof unityInst.SendMessage === "function") {
            if (arg === undefined) unityInst.SendMessage(obj, fn);
            else unityInst.SendMessage(obj, fn, arg);
          }
        } catch (e) {}
      }
      function triggerResume() {
        try {
          if (window.GD_OPTIONS && typeof window.GD_OPTIONS.onEvent === "function") {
            window.GD_OPTIONS.onEvent({ name: "SDK_GAME_START" });
          } else {
            sendUnity("GameDistribution", "ResumeGameCallback");
          }
        } catch (e) {}
      }
      window.gdsdk = {
        AdType: { Interstitial: "interstitial", Rewarded: "rewarded", Display: "display" },
        preloadAd: function () { return Promise.resolve(); },
        showAd: function (adType) {
          setTimeout(triggerResume, 0);
          return Promise.resolve();
        },
        showBanner: function () { return Promise.resolve(); },
        cancelAd: function () { return Promise.resolve(); },
        openConsole: function () {}
      };
      window.showFullscrenAd = function () { setTimeout(triggerResume, 0); };
      window.showFullscreenAd = window.showFullscrenAd;
      window.showRewardedAd = function (placement) {
        setTimeout(function () {
          sendUnity("GameDistribution", "RewardedVideoSuccessCallback");
          triggerResume();
        }, 0);
        return placement;
      };
      window.saveData = function (level, isSound, isRussian, sensivity) {
        try {
          localStorage.setItem("adamx_ts_save_" + ${JSON.stringify(tsCfg.productName)}, JSON.stringify({
            level: level, isSound: isSound, isRussian: isRussian, sensivity: sensivity
          }));
        } catch (e) {}
      };
      window.loadData = function () {
        try {
          return localStorage.getItem("adamx_ts_save_" + ${JSON.stringify(tsCfg.productName)}) || "";
        } catch (e) { return ""; }
      };
    })();
  </script>
</head>
<body class="dark">
  <div id="unity-container" class="unity-desktop">
    <canvas id="unity-canvas" tabindex="-1"></canvas>
  </div>
  <div id="loading-cover" style="display:flex;">
    <div id="unity-loading-bar">
      <div id="unity-logo"><img src="${tsCfg.logoSrc}" alt="${tsCfg.title}" /></div>
      <div id="unity-progress-bar-empty" style="display:none;">
        <div id="unity-progress-bar-full" style="width:0%;"></div>
      </div>
      <div class="spinner"></div>
    </div>
  </div>
  <div id="ts-error">
    <div id="ts-error-msg">Could not start ${tsCfg.title}.</div>
    <button type="button" onclick="location.reload()">Retry</button>
  </div>
  <script>
    (function () {
      var container = document.querySelector("#unity-container");
      var canvas = document.querySelector("#unity-canvas");
      var loadingCover = document.querySelector("#loading-cover");
      var progressBarEmpty = document.querySelector("#unity-progress-bar-empty");
      var progressBarFull = document.querySelector("#unity-progress-bar-full");
      var spinner = document.querySelector(".spinner");
      var errBox = document.querySelector("#ts-error");
      var errMsg = document.querySelector("#ts-error-msg");
      var config = {
        dataUrl: ${JSON.stringify(tsCfg.dataUrl)},
        frameworkUrl: ${JSON.stringify(tsCfg.frameworkUrl)},
        codeUrl: ${JSON.stringify(tsCfg.codeUrl)},
        streamingAssetsUrl: "StreamingAssets",
        companyName: ${JSON.stringify(tsCfg.companyName)},
        productName: ${JSON.stringify(tsCfg.productName)},
        productVersion: ${JSON.stringify(tsCfg.productVersion)}
      };
      if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
        container.className = "unity-mobile";
        config.devicePixelRatio = 1;
      }
      function showError(msg) {
        if (loadingCover) loadingCover.style.display = "none";
        if (errMsg) errMsg.textContent = String(msg || "Failed to load game.");
        if (errBox) errBox.style.display = "flex";
      }
      var script = document.createElement("script");
      script.src = ${JSON.stringify(tsCfg.loaderUrl)};
      script.onerror = function () {
        showError("Could not load ${tsCfg.title} loader script. Try clicking Reload.");
      };
      script.onload = function () {
        if (typeof createUnityInstance !== "function") {
          showError("Unity WebGL loader unavailable.");
          return;
        }
        createUnityInstance(canvas, config, function (progress) {
          if (spinner) spinner.style.display = "none";
          if (progressBarEmpty) progressBarEmpty.style.display = "";
          if (progressBarFull) progressBarFull.style.width = (100 * progress) + "%";
        }).then(function (unityInstance) {
          window.__setTsUnityInstance(unityInstance);
          if (loadingCover) loadingCover.style.display = "none";
          try { window.focus(); canvas.focus(); } catch (e) {}
        }).catch(function (message) {
          showError(message);
        });
      };
      document.body.appendChild(script);
    })();
  </script>
</body>
</html>`;
  }

  // Dedicated same-origin Gladihoppers (4-fix3.html) Unity WebGL loader:
  // Fixes (1) poki-master-loader window.onload race condition where #game already existed before onload fired,
  // (2) cdn.jsdelivr.net blocks on school networks by serving all assets & merged .unityweb files same-origin via /api/gladihoppers/Build/,
  // (3) missing PokiSDK bridge methods (gameInteractive/roundStart/roundEnd) and broken commercialBreak/rewardedBreak script fetches,
  // and (4) UnityLoader.UnityCache XHR/IndexedDB conflicts with split part files.
  if (/bubbls\/UGS-Assets(?:@main|\/main)\/gladihoppper|Gladihoppers\.data\.unityweb/i.test(out)) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no" />
  <base href="/api/gh-asset/bubbls/UGS-Assets/main/gladihoppper/" />
  <title>Gladihoppers</title>
  <style>
    html, body {
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      overflow: hidden;
      background: #141218;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #f4f4f5;
      user-select: none;
    }
    #game-wrap {
      position: fixed;
      inset: 0;
      width: 100vw;
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #141218;
    }
    #game {
      width: 100% !important;
      height: 100% !important;
      background: #141218;
    }
    #game canvas {
      width: 100% !important;
      height: 100% !important;
      display: block;
    }
    #gh-loader {
      position: fixed;
      inset: 0;
      z-index: 50;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      background: radial-gradient(circle at 50% 35%, #241b2e 0%, #141218 70%);
      transition: opacity 0.35s ease;
    }
    #gh-loader.hidden {
      opacity: 0;
      pointer-events: none;
    }
    #gh-title {
      font-size: 26px;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #fafafa;
    }
    #gh-bar-wrap {
      width: min(320px, 78vw);
      height: 10px;
      border-radius: 999px;
      background: rgba(255,255,255,0.1);
      overflow: hidden;
      border: 1px solid rgba(255,255,255,0.14);
    }
    #gh-bar-fill {
      width: 4%;
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #f59e0b, #ef4444);
      transition: width 0.2s ease;
    }
    #gh-status {
      font-size: 13px;
      color: #a1a1aa;
    }
    #gh-retry {
      display: none;
      margin-top: 6px;
      padding: 8px 18px;
      border-radius: 10px;
      border: 1px solid rgba(255,255,255,0.2);
      background: #f59e0b;
      color: #09090b;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
    }
  </style>
  <script>
    (function () {
      // Safe storage guard inside sandboxed/restricted iframes
      function ensureStorage(name) {
        try {
          var s = window[name];
          s.setItem('__gh_t', '1');
          s.removeItem('__gh_t');
        } catch (e) {
          try {
            var mem = Object.create(null);
            var shim = {
              getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, String(k)) ? mem[String(k)] : null; },
              setItem: function (k, v) { mem[String(k)] = String(v); },
              removeItem: function (k) { delete mem[String(k)]; },
              clear: function () { mem = Object.create(null); },
              key: function (i) { var ks = Object.keys(mem); return i >= 0 && i < ks.length ? ks[i] : null; },
              get length() { return Object.keys(mem).length; }
            };
            Object.defineProperty(window, name, { configurable: true, enumerable: true, get: function () { return shim; } });
          } catch (err) {}
        }
      }
      ensureStorage('localStorage');
      ensureStorage('sessionStorage');

      // Gladihoppers.wasm.framework.unityweb reads document.xURL inside _JS_SystemInfo_GetDocumentURL;
      // without it, lengthBytesUTF8(document.xURL) throws TypeError reading 'length' of undefined.
      try {
        document.xURL = 'https://poki.com/';
      } catch (e) {}
      try {
        window.xlocation = {
          href: 'https://poki.com/',
          origin: 'https://poki.com',
          host: 'poki.com',
          hostname: 'poki.com',
          protocol: 'https:',
          pathname: '/',
          search: '',
          hash: ''
        };
        window.xwindow = window;
      } catch (e) {}

      // Complete, crash-proof PokiSDK + Unity PokiBridge shim
      var noop = function () {};
      var resolveVoid = function () { return Promise.resolve(); };
      window.PokiSDK = {
        init: function () { return Promise.resolve('InitDone'); },
        initWithVideoHB: function () { return Promise.resolve(''); },
        setDebug: noop,
        setDebugTouchOverlayController: noop,
        isAdBlocked: function () { return false; },
        getURLParam: function () { return ''; },
        happyTime: noop,
        gameLoadingStart: noop,
        gameLoadingProgress: noop,
        gameLoadingFinished: noop,
        gameInteractive: noop,
        gameplayStart: noop,
        gameplayStop: noop,
        roundStart: noop,
        roundEnd: noop,
        setPlayerAge: noop,
        togglePlayerAdvertisingConsent: noop,
        displayAd: noop,
        destroyAd: noop,
        customEvent: noop,
        commercialBreak: resolveVoid,
        rewardedBreak: function () { return Promise.resolve(true); }
      };

      window.pokiReady = true;
      window.pokiAdBlock = false;
      window.pokiBridge = null;

      window.initPokiBridge = function (bridgeName) {
        window.pokiBridge = bridgeName;
        try {
          if (window.unityGame && typeof window.unityGame.SendMessage === 'function') {
            window.unityGame.SendMessage(bridgeName, 'ready');
          }
        } catch (e) {}
        window.commercialBreak = function () {
          window.PokiSDK.commercialBreak().then(function () {
            try {
              if (window.unityGame) window.unityGame.SendMessage(bridgeName, 'commercialBreakCompleted');
            } catch (e) {}
          });
        };
        window.rewardedBreak = function () {
          window.PokiSDK.rewardedBreak().then(function (granted) {
            try {
              if (window.unityGame) window.unityGame.SendMessage(bridgeName, 'rewardedBreakCompleted', String(granted));
            } catch (e) {}
          });
        };
      };
      window.commercialBreak = function () { return Promise.resolve(); };
      window.rewardedBreak = function () { return Promise.resolve(true); };
    })();
  </script>
</head>
<body>
  <div id="game-wrap">
    <div id="game"></div>
  </div>
  <div id="gh-loader">
    <div id="gh-title">Gladihoppers</div>
    <div id="gh-bar-wrap"><div id="gh-bar-fill"></div></div>
    <div id="gh-status">Loading game engine...</div>
    <button id="gh-retry" type="button" onclick="window.location.reload()">Retry</button>
  </div>
  <script>
    (function () {
      var loaderEl = document.getElementById('gh-loader');
      var fillEl = document.getElementById('gh-bar-fill');
      var statusEl = document.getElementById('gh-status');
      var retryEl = document.getElementById('gh-retry');

      function showErr(msg) {
        if (statusEl) statusEl.textContent = msg || 'Failed to load Gladihoppers.';
        if (retryEl) retryEl.style.display = 'inline-block';
      }

      function hideLoader() {
        if (!loaderEl) return;
        loaderEl.classList.add('hidden');
        setTimeout(function () {
          if (loaderEl && loaderEl.parentNode) loaderEl.parentNode.removeChild(loaderEl);
        }, 400);
      }

      function bootUnity() {
        if (typeof window.UnityLoader === 'undefined') {
          showErr('Unity loader failed to initialize.');
          return;
        }
        if (statusEl) statusEl.textContent = 'Downloading arena assets...';
        try {
          window.unityGame = window.UnityLoader.instantiate(
            'game',
            '/api/gladihoppers/Build/Gladihoppers.json',
            {
              onProgress: function (_inst, progress) {
                var p = Math.max(0, Math.min(1, Number(progress) || 0));
                var pct = Math.round(p * 100);
                if (fillEl) fillEl.style.width = Math.max(5, pct) + '%';
                if (statusEl) {
                  statusEl.textContent = p >= 0.99 ? 'Preparing Gladihoppers...' : ('Loading... ' + pct + '%');
                }
              },
              Module: {
                onRuntimeInitialized: function () {
                  hideLoader();
                  try { window.focus(); } catch (e) {}
                }
              }
            }
          );
        } catch (err) {
          console.error('[Gladihoppers] instantiate error', err);
          showErr('Could not start Gladihoppers.');
        }
      }

      var s = document.createElement('script');
      s.src = '/api/gh-asset/bubbls/UGS-Assets/main/gladihoppper/patch/js/UnityLoader.2019.2.js';
      s.onload = bootUnity;
      s.onerror = function () { showErr('Could not load Unity runtime.'); };
      document.body.appendChild(s);
    })();
  </script>
</body>
</html>`;
  }

  // Dedicated same-origin A Dance of Fire and Ice (59-fix2.html) full 7th Beat Games Unity WebGL loader:
  // Proxies https://colorclubsports.com/api/res/64/ entirely same-origin via /api/adofai/* so school networks
  // never block external domains, with clean progress display, Web Audio unlock, and instant canvas focus.
  if (/udbsite\/adofai|adofaiii4\.json/i.test(out)) {
    return `<!DOCTYPE html>
<html lang="en-us">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <base href="/api/adofai/" />
  <title>A Dance of Fire and Ice</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #000;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      user-select: none;
      -webkit-user-select: none;
    }
    #canvas {
      width: 100vw;
      height: 100vh;
      display: block;
      outline: none;
      background: #000;
    }
    #adofai-loader {
      position: fixed;
      inset: 0;
      z-index: 9999;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 16px;
      background: radial-gradient(circle at 38% 42%, rgba(255, 75, 75, 0.14), transparent 46%),
                  radial-gradient(circle at 62% 58%, rgba(56, 189, 248, 0.14), transparent 46%),
                  #09090d;
      transition: opacity 0.35s ease;
    }
    #adofai-loader.hidden {
      opacity: 0;
      pointer-events: none;
    }
    .adofai-orbs {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 4px;
    }
    .adofai-orb {
      width: 14px;
      height: 14px;
      border-radius: 50%;
    }
    .adofai-orb.fire {
      background: #ff4b4b;
      box-shadow: 0 0 18px rgba(255, 75, 75, 0.75);
      animation: adofaiPulse 1.2s ease-in-out infinite;
    }
    .adofai-orb.ice {
      background: #38bdf8;
      box-shadow: 0 0 18px rgba(56, 189, 248, 0.75);
      animation: adofaiPulse 1.2s ease-in-out infinite 0.6s;
    }
    @keyframes adofaiPulse {
      0%, 100% { transform: scale(0.92); opacity: 0.85; }
      50% { transform: scale(1.18); opacity: 1; }
    }
    #adofai-title {
      font-size: 20px;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: #f8fafc;
    }
    #adofai-bar-wrap {
      width: min(340px, 80vw);
      height: 8px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.1);
      overflow: hidden;
    }
    #adofai-bar-fill {
      width: 4%;
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #ff4b4b, #f97316 45%, #38bdf8);
      transition: width 0.16s ease-out;
    }
    #loading-text {
      font-size: 13px;
      color: rgba(244, 244, 246, 0.78);
      text-align: center;
      white-space: pre-wrap;
      max-width: 82vw;
    }
    #adofai-retry {
      display: none;
      margin-top: 6px;
      padding: 8px 18px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.08);
      color: #ffffff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    #adofai-retry:hover {
      background: rgba(255, 255, 255, 0.15);
    }
    #unity-mobile-warning {
      display: none;
      position: fixed;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 10000;
      color: #fff;
      background: rgba(0, 0, 0, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.16);
      padding: 10px 16px;
      border-radius: 8px;
      font-size: 13px;
    }
  </style>
  <script>
    (function () {
      // Safe storage shims so saves never throw in restricted iframes
      function ensureStorage(propName) {
        try {
          var st = window[propName];
          var k = '__vela_adofai_test__';
          st.setItem(k, '1');
          st.removeItem(k);
        } catch (e) {
          try {
            var mem = Object.create(null);
            var shim = {
              getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, String(k)) ? mem[String(k)] : null; },
              setItem: function (k, v) { mem[String(k)] = String(v); },
              removeItem: function (k) { delete mem[String(k)]; },
              clear: function () { mem = Object.create(null); },
              key: function (i) { var ks = Object.keys(mem); return i >= 0 && i < ks.length ? ks[i] : null; },
              get length() { return Object.keys(mem).length; }
            };
            Object.defineProperty(window, propName, { configurable: true, enumerable: true, get: function () { return shim; } });
          } catch (err) {}
        }
      }
      ensureStorage('localStorage');
      ensureStorage('sessionStorage');

      // Non-blocking alert guard
      window.alert = function (msg) {
        console.warn('[ADOFAI Notice]', msg);
      };

      // Track Web Audio contexts so the first click or keypress unlocks rhythm audio instantly
      var trackedContexts = [];
      ['AudioContext', 'webkitAudioContext'].forEach(function (name) {
        var Orig = window[name];
        if (typeof Orig !== 'function') return;
        function WrappedAudioContext() {
          var ctx = new (Function.prototype.bind.apply(Orig, [null].concat(Array.prototype.slice.call(arguments))))();
          trackedContexts.push(ctx);
          return ctx;
        }
        WrappedAudioContext.prototype = Orig.prototype;
        try { window[name] = WrappedAudioContext; } catch (e) {}
      });

      function unlockAudioAndFocus() {
        for (var i = 0; i < trackedContexts.length; i++) {
          var ctx = trackedContexts[i];
          if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            try { ctx.resume(); } catch (e) {}
          }
        }
        try { window.focus(); } catch (e) {}
        var canvas = document.getElementById('canvas');
        if (canvas && typeof canvas.focus === 'function') {
          try { canvas.focus(); } catch (e) {}
        }
      }
      window.addEventListener('pointerdown', unlockAudioAndFocus, true);
      window.addEventListener('keydown', unlockAudioAndFocus, true);
    })();
  </script>
</head>
<body>
  <div id="adofai-loader">
    <div class="adofai-orbs">
      <div class="adofai-orb fire"></div>
      <div class="adofai-orb ice"></div>
    </div>
    <div id="adofai-title">A Dance of Fire and Ice</div>
    <div id="adofai-bar-wrap"><div id="adofai-bar-fill"></div></div>
    <div id="loading-text">Connecting to game files...</div>
    <button id="adofai-retry" type="button" onclick="window.location.reload()">Retry</button>
  </div>
  <div id="unity-mobile-warning">WebGL performance may be limited on mobile devices</div>
  <canvas id="canvas" tabindex="-1"></canvas>
  <script src="/api/adofai/adoloader.js"></script>
  <script src="/api/adofai/Build/webgl.loader.js"></script>
  <script>
    (async function () {
      const loaderEl = document.getElementById('adofai-loader');
      const fillEl = document.getElementById('adofai-bar-fill');
      const lt = document.getElementById('loading-text');
      const retryEl = document.getElementById('adofai-retry');
      const mw = document.getElementById('unity-mobile-warning');
      const mb = (n) => (n / 1048576).toFixed(2);

      if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
        mw.style.display = 'block';
        setTimeout(() => (mw.style.display = 'none'), 5000);
      }

      function hideLoader() {
        if (!loaderEl) return;
        loaderEl.classList.add('hidden');
        setTimeout(() => {
          if (loaderEl && loaderEl.parentNode) loaderEl.parentNode.removeChild(loaderEl);
        }, 380);
      }

      try {
        const buildDir = '/api/adofai/Build/';
        const buildBytes = await ADOPartsSize(buildDir, ['webgl.data', 'webgl.wasm']);
        let dataGot = 0, dataTotal = 0, buildGot = 0;

        const show = () => {
          const total = dataTotal + buildBytes;
          const got = dataGot + buildGot;
          lt.textContent = mb(got) + ' MB / ' + mb(total) + ' MB';
          if (total > 0 && fillEl) {
            const pct = Math.max(4, Math.min(99, Math.round((got / total) * 100)));
            fillEl.style.width = pct + '%';
          }
        };

        await ADOLoadData('/api/adofai/Data/adodata.json', (got, total) => {
          dataGot = got;
          dataTotal = total;
          show();
        });

        const dataUrl = await ADOJoinParts(buildDir, 'webgl.data', '/api/adofai/Build/webgl.data');
        const codeUrl = await ADOJoinParts(buildDir, 'webgl.wasm', '/api/adofai/Build/webgl.wasm');
        window.ADOOnPartBytes = (n) => {
          buildGot = Math.min(buildGot + n, buildBytes);
          show();
        };

        const gameReady = new Promise((resolve) => (window.adoGameReady = resolve));
        const canvas = document.getElementById('canvas');
        const instance = await createUnityInstance(canvas, {
          dataUrl,
          frameworkUrl: '/api/adofai/Build/webgl.framework.js',
          codeUrl,
          streamingAssetsUrl: '/api/adofai/StreamingAssets',
          companyName: '7th Beat Games',
          productName: 'A Dance of Fire and Ice',
          productVersion: '1.0',
          autoSyncPersistentDataPath: true,
        }, (p) => {
          if (!buildBytes) {
            const pct = Math.round(p * 100);
            lt.textContent = pct + '%';
            if (fillEl) fillEl.style.width = Math.max(4, pct) + '%';
          }
        });

        window.ADOOnPartBytes = null;
        if (fillEl) fillEl.style.width = '100%';
        lt.textContent = 'Starting…';
        const fallback = setTimeout(() => {
          if (typeof window.adoGameReady === 'function') window.adoGameReady();
        }, 120000);
        await gameReady;
        clearTimeout(fallback);
        hideLoader();
        canvas.focus();
        window.adoInstance = instance;
      } catch (e) {
        lt.textContent = String((e && e.message) || e || 'Failed to load A Dance of Fire and Ice.');
        if (retryEl) retryEl.style.display = 'inline-block';
        console.error('[ADOFAI]', e);
      }
    })();
  </script>
</body>
</html>`;
  }

  // Fix bubbls/UGS-Assets merge.js games:
  // Upstream merge.js downloads parts sequentially, shows external third-party links, and wraps XMLHttpRequest
  // without dispatching DOM 'load'/'progress' events (breaking UnityLoader.UnityCache.XMLHttpRequest & addEventListener).
  // Replace merge.js with a fast parallel merger that preserves XHR prototype, supports HEAD/ETag, and fires real DOM events.
  if (out.includes('fileMergerConfig') && /merge\.js/i.test(out)) {
    const velaFileMergerScript = `<script data-vela-file-merger="1">(function(){
  'use strict';
  var cfg = Object.assign({ files: [], basePath: '' }, window.fileMergerConfig || {});
  window.mergedFiles = window.mergedFiles || {};
  var promisesByName = {};
  var statusByName = {};
  var progressByName = {};
  var overlayEl = null;
  var bodyEl = null;

  function normUrl(u){
    try { return decodeURIComponent(String(u || '').split('?')[0].split('#')[0]); } catch(e){ return String(u || ''); }
  }
  function urlsMatch(a, b){
    var na = normUrl(a), nb = normUrl(b);
    if (!na || !nb) return false;
    if (na === nb || na.endsWith('/' + nb) || na.endsWith(nb) || nb.endsWith(na)) return true;
    return na.split('/').pop() === nb.split('/').pop();
  }
  function matchTargetFile(url){
    var s = normUrl(url);
    if (!s || s.indexOf('.part') !== -1) return null;
    for (var i = 0; i < cfg.files.length; i++) {
      var f = cfg.files[i];
      var full = (cfg.basePath || '') + f.name;
      if (urlsMatch(s, f.name) || urlsMatch(s, full) || urlsMatch(s, f.name + '.br') || urlsMatch(s, full + '.br')) {
        return f.name;
      }
    }
    return null;
  }

  function ensureOverlay(){
    if (overlayEl || !document.body) return;
    overlayEl = document.createElement('div');
    overlayEl.id = 'file-merger-loading';
    overlayEl.style.cssText = 'position:fixed;bottom:16px;right:16px;background:rgba(12,14,20,0.92);color:#e5e7eb;padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.12);font-family:system-ui,-apple-system,sans-serif;font-size:12px;z-index:2147483640;min-width:210px;box-shadow:0 8px 24px rgba(0,0,0,0.45);pointer-events:none;transition:opacity 0.35s ease;';
    bodyEl = document.createElement('div');
    overlayEl.appendChild(bodyEl);
    document.body.appendChild(overlayEl);
  }
  function renderOverlay(){
    ensureOverlay();
    if (!bodyEl) return;
    var totalParts = 0, doneParts = 0, allSettled = true;
    for (var i = 0; i < cfg.files.length; i++) {
      var fn = cfg.files[i].name;
      var st = statusByName[fn] || 'loading';
      var pr = progressByName[fn] || { done: 0, total: cfg.files[i].parts || 1 };
      totalParts += pr.total;
      doneParts += pr.done;
      if (st !== 'ready' && st !== 'failed') allSettled = false;
    }
    var pct = totalParts ? Math.round((doneParts / totalParts) * 100) : 100;
    bodyEl.textContent = allSettled ? 'Game assets ready' : ('Loading game assets... ' + pct + '%');
    if (allSettled && overlayEl) {
      setTimeout(function(){
        if (overlayEl) overlayEl.style.opacity = '0';
        setTimeout(function(){ if (overlayEl && overlayEl.parentNode) overlayEl.parentNode.removeChild(overlayEl); }, 400);
      }, 600);
    }
  }

  var baseFetch = window.fetch.bind(window);
  if (!window.originalFetch) window.originalFetch = baseFetch;

  function startMerge(file){
    var fullPath = (cfg.basePath || '') + file.name;
    var count = Number(file.parts) || 1;
    statusByName[file.name] = 'loading';
    progressByName[file.name] = { done: 0, total: count };
    var partPromises = [];
    for (var i = 1; i <= count; i++) {
      (function(partIndex){
        var partUrl = fullPath + '.part' + partIndex;
        partPromises.push(
          baseFetch(partUrl).then(function(resp){
            if (!resp.ok) throw new Error('Part ' + partIndex + ' HTTP ' + resp.status);
            return resp.arrayBuffer();
          }).then(function(buf){
            progressByName[file.name].done++;
            renderOverlay();
            return buf;
          })
        );
      })(i);
    }
    var p = Promise.all(partPromises).then(function(buffers){
      var total = 0;
      for (var j = 0; j < buffers.length; j++) total += buffers[j].byteLength;
      var merged = new Uint8Array(total);
      var offset = 0;
      for (var k = 0; k < buffers.length; k++) {
        merged.set(new Uint8Array(buffers[k]), offset);
        offset += buffers[k].byteLength;
      }
      window.mergedFiles[file.name] = merged.buffer;
      window.mergedFiles[fullPath] = merged.buffer;
      statusByName[file.name] = 'ready';
      renderOverlay();
      return merged.buffer;
    }).catch(function(err){
      statusByName[file.name] = 'failed';
      renderOverlay();
      console.error('[Vela FileMerger] Failed merging ' + file.name, err);
      throw err;
    });
    promisesByName[file.name] = p;
    return p;
  }

  for (var idx = 0; idx < cfg.files.length; idx++) {
    startMerge(cfg.files[idx]);
  }
  if (document.body) renderOverlay();
  else document.addEventListener('DOMContentLoaded', renderOverlay);

  window.fetch = function(input, init){
    var urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : String(input || ''));
    var matched = matchTargetFile(urlStr);
    if (matched && promisesByName[matched]) {
      return promisesByName[matched].then(function(buffer){
        var ct = /\\.wasm(?:$|\\.)/i.test(matched) ? 'application/wasm' : 'application/octet-stream';
        return new Response(buffer.slice(0), {
          status: 200,
          statusText: 'OK',
          headers: { 'Content-Type': ct, 'Content-Length': String(buffer.byteLength), 'ETag': '"vela-' + matched + '-v1"' }
        });
      });
    }
    return baseFetch(input, init);
  };

  var OrigXHR = window.OriginalXMLHttpRequest || window.XMLHttpRequest;
  window.OriginalXMLHttpRequest = OrigXHR;
  var PatchedXHR = function(options){
    var xhr = options !== undefined ? new OrigXHR(options) : new OrigXHR();
    var origOpen = xhr.open;
    var origSend = xhr.send;
    var reqMethod = 'GET';
    var reqUrl = '';

    xhr.open = function(method, url){
      reqMethod = String(method || 'GET').toUpperCase();
      reqUrl = typeof url === 'string' ? url : String(url || '');
      return origOpen.apply(this, arguments);
    };

    xhr.send = function(){
      var matched = matchTargetFile(reqUrl);
      if (!matched || !promisesByName[matched]) {
        return origSend.apply(this, arguments);
      }
      var resolvedUrl = reqUrl;
      try { resolvedUrl = new URL(reqUrl, document.baseURI).href; } catch(e){}
      var ct = /\\.wasm(?:$|\\.)/i.test(matched) ? 'application/wasm' : 'application/octet-stream';
      var etag = '"vela-' + matched + '-v1"';
      var lastMod = 'Mon, 01 Jan 2024 00:00:00 GMT';

      function applyHeaders(len){
        var hdrs = {
          'content-type': ct,
          'content-length': String(len),
          'etag': etag,
          'last-modified': lastMod
        };
        xhr.getResponseHeader = function(name){
          var k = String(name || '').toLowerCase();
          return Object.prototype.hasOwnProperty.call(hdrs, k) ? hdrs[k] : null;
        };
        xhr.getAllResponseHeaders = function(){
          return 'content-type: ' + ct + '\\r\\ncontent-length: ' + len + '\\r\\netag: ' + etag + '\\r\\nlast-modified: ' + lastMod + '\\r\\n';
        };
      }

      if (reqMethod === 'HEAD') {
        applyHeaders(0);
        Object.defineProperties(xhr, {
          status: { configurable: true, value: 200 },
          statusText: { configurable: true, value: 'OK' },
          readyState: { configurable: true, value: 4 },
          responseURL: { configurable: true, value: resolvedUrl },
          response: { configurable: true, value: '' }
        });
        setTimeout(function(){
          xhr.dispatchEvent(new Event('readystatechange'));
          xhr.dispatchEvent(new Event('load'));
          xhr.dispatchEvent(new Event('loadend'));
        }, 0);
        return;
      }

      promisesByName[matched].then(function(buffer){
        var respVal = buffer;
        try {
          if (xhr.responseType === 'blob') respVal = new Blob([buffer], { type: ct });
          else if (xhr.responseType === 'text') respVal = new TextDecoder().decode(buffer);
        } catch(e){}
        applyHeaders(buffer.byteLength);
        Object.defineProperties(xhr, {
          status: { configurable: true, value: 200 },
          statusText: { configurable: true, value: 'OK' },
          readyState: { configurable: true, value: 4 },
          responseURL: { configurable: true, value: resolvedUrl },
          response: { configurable: true, value: respVal }
        });
        setTimeout(function(){
          xhr.dispatchEvent(new Event('readystatechange'));
          try {
            xhr.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: buffer.byteLength, total: buffer.byteLength }));
            xhr.dispatchEvent(new ProgressEvent('load', { lengthComputable: true, loaded: buffer.byteLength, total: buffer.byteLength }));
            xhr.dispatchEvent(new ProgressEvent('loadend', { lengthComputable: true, loaded: buffer.byteLength, total: buffer.byteLength }));
          } catch(e) {
            xhr.dispatchEvent(new Event('load'));
            xhr.dispatchEvent(new Event('loadend'));
          }
        }, 0);
      }).catch(function(){
        Object.defineProperties(xhr, {
          status: { configurable: true, value: 0 },
          statusText: { configurable: true, value: '' },
          readyState: { configurable: true, value: 4 },
          responseURL: { configurable: true, value: resolvedUrl }
        });
        setTimeout(function(){
          xhr.dispatchEvent(new Event('readystatechange'));
          xhr.dispatchEvent(new Event('error'));
          xhr.dispatchEvent(new Event('loadend'));
        }, 0);
      });
    };

    return xhr;
  };
  PatchedXHR.prototype = OrigXHR.prototype;
  PatchedXHR.UNSENT = 0;
  PatchedXHR.OPENED = 1;
  PatchedXHR.HEADERS_RECEIVED = 2;
  PatchedXHR.LOADING = 3;
  PatchedXHR.DONE = 4;
  window.XMLHttpRequest = PatchedXHR;
})();</script>`;

    out = out.replace(
      /<script\b[^>]*\bsrc\s*=\s*(["'])[^"']*merge\.js(?:[?#][^"']*)?\1[^>]*>\s*<\/script>/gi,
      () => velaFileMergerScript
    );
  }

  // Fix poki-master-loader.js late window.onload race condition (e.g. Gladihoppers & Poki Unity ports):
  // poki-master-loader.js dynamically loads poki-sdk.js -> poki-unity.js after window.load has already fired,
  // so poki-unity.js's `window.onload = function(){ ... UnityLoader.instantiate(...) }` never executes.
  if (/poki-master-loader\.js/i.test(out)) {
    const pokiOnloadRecovery = `<script data-vela-poki-boot="1">(function(){
  var winLoaded = document.readyState === 'complete';
  window.addEventListener('load', function(){ winLoaded = true; });
  var ticks = 0;
  var timer = setInterval(function(){
    ticks++;
    if (window.unityGame) {
      clearInterval(timer);
      return;
    }
    if ((winLoaded || document.readyState === 'complete') && typeof window.onload === 'function') {
      var fn = window.onload;
      window.onload = null;
      clearInterval(timer);
      try { fn.call(window, new Event('load')); } catch(e) { console.error('[Vela Poki boot]', e); }
      return;
    }
    if (ticks > 300) clearInterval(timer);
  }, 50);
})();</script>`;
    out = out.replace(
      /<script\b[^>]*\bsrc\s*=\s*(["'])[^"']*poki-master-loader\.js(?:[?#][^"']*)?\1[^>]*>\s*<\/script>/gi,
      (m) => `${m}\n${pokiOnloadRecovery}`
    );
  }

  // Fix That's Not My Neighbor dead pinned commit SHA -> same-origin streaming mirror + virtual chunked FS loader
  if (out.includes('thats-not-my-neighbor')) {
    out = out.replace(
      /https:\/\/cdn\.jsdelivr\.net\/gh\/giorgirick2-gif\/game-webports-onawebsite@[0-9a-fA-Fa-z._-]+\/thats-not-my-neighbor\//gi,
      '/api/tnmn-asset/'
    );
    out = out.replace(/<script\s+src=["']main\.js["']\s*><\/script>/gi, TNMN_FAST_LOADER_SCRIPT);
    out = out.replace(
      /<script\s+src=["']thats-not-my-neighbor\.js["']\s*><\/script>/gi,
      '<script src="thats-not-my-neighbor.js?v=13"></script>'
    );
    out = out.replace(/\bnew\s+Engine\s*\(\s*GODOT_CONFIG\s*\)/g, 'new window.Engine(GODOT_CONFIG)');
  } else if (/function\s+mergeFiles\s*\(\s*fileParts\s*\)/.test(out)) {
    // Upgrade sequential multi-part Unity loaders (e.g. R.E.P.O. 286 MB / 19 parts) to 4x parallel download + dark progress bar
    out = out.replace(
      /function\s+mergeFiles\s*\(\s*fileParts\s*\)\s*\{[\s\S]*?fetchPart\s*\(\s*0\s*\)\s*;?\s*\}\s*\)\s*;?\s*\}/,
      PARALLEL_MERGE_FILES_FUNC
    );
  }

  // Fix Geometry Dash (868-F6.html):
  // 1) migrateGDSaves() enumerates other games' IndexedDBs (/userfs v21) and crashes with VersionError at version 1.
  // 2) reconcileSavedMods() calls fetch('http://127.0.0.1:8120/mods/status') without catching offline/PNA errors.
  // 3) SCRIPT 0 appends folder('./') (/api/) to GD_FILES; optional 404 probes (preload.json/programs.json) must never flip preferred host to /api/.
  if (out.includes('async function migrateGDSaves()')) {
    out = out.replace(
      /if\s*\(\/\^https\?:\$\/\.test\(location\.protocol\)\)\s*\{\s*const own\s*=\s*folder\('\.\/'\);\s*if\s*\(!files\.includes\(own\)\)\s*files\.push\(own\);\s*\}/,
      '/* Vela: omit local /api/ folder from GD_FILES so asset fetches stay on CDN/GitHub hosts */'
    );
    out = out.replace(
      /candidates\s*=\s*\(await indexedDB\.databases\(\)\)\.filter\(item=>item\.name&&item\.name!==targetName\)/,
      'candidates=(await indexedDB.databases()).filter(item=>item.name&&item.name!==targetName&&/^gd_port/i.test(item.name))'
    );
    out = out.replace(
      /const q=indexedDB\.open\(name,1\);/,
      'const q=create?indexedDB.open(name,1):indexedDB.open(name);'
    );
    out = out.replace(
      /const reconcileSavedMods\s*=\s*async\s*\(\)\s*=>\s*\{\s*const response\s*=\s*await fetch\(modURL\('status'\),\s*\{cache:'no-store'\}\);\s*if\s*\(!response\.ok\)\s*throw new Error\([^)]+\);/,
      "const reconcileSavedMods = async () => { const response = await fetch(modURL('status'), {cache:'no-store'}).catch(() => null); if (!response || !response.ok) return;"
    );
    out = out.replace(
      /onExit:\s*code\s*=>\s*\{\s*engineExited\s*=\s*true;/,
      "onExit: code => { engineExited = true; try { window.__velaReportDiag && window.__velaReportDiag('gd_exit', 'code=' + code + ' fatal=' + String(globalThis.__rxcFatal || ''), String((startupLog && startupLog.textContent) || '').slice(-180)); } catch(e){} "
    );
  }

  // Rewrite broken/blocked upstream CDNs (and all GitHub CDNs when Mirror mode is toggled on)
  out = rewriteCdnUrlsInText(out, useMirror);

  // Upgrade YouTube Playables ad shim (Bowmasters, Archery World Tour, etc.) so rewarded/interstitial ads resolve SHOWED (1)
  out = out.replace(
    /requestAd:\s*function\s*\(\)\s*\{\s*return\s+Promise\.resolve\(3\);?\s*\}/g,
    'requestAd: function () { return Promise.resolve(1); }'
  );

  // Inject <base> (if missing and not created dynamically by the game) and universal game compatibility shim cleanly without breaking leading <!DOCTYPE>
  const hasBase = /<base\b/i.test(out) || out.includes("document.createElement('base')");
  const headInjection = `${hasBase ? '' : `<base href="${defaultBaseHref}">\n`}${buildGameCompatShimScript(useMirror)}`;
  if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, (m) => `${m}\n${headInjection}`);
  } else if (/^\s*<!doctype\b[^>]*>/i.test(out)) {
    out = out.replace(/^\s*<!doctype\b[^>]*>/i, (m) => `${m}\n${headInjection}`);
  } else {
    out = `<!DOCTYPE html>\n${headInjection}\n${out}`;
  }

  return out;
}

function mimeTypeFromFilename(filePath: string): string {
  const lower = filePath.split('?')[0].toLowerCase();
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.json') || lower.endsWith('.webmanifest')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.xml')) return 'application/xml; charset=utf-8';
  if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.fnt') || lower.endsWith('.atlas')) return 'text/plain; charset=utf-8';
  if (lower.endsWith('.wasm')) return 'application/wasm';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.ico')) return 'image/x-icon';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg') || lower.endsWith('.oga')) return 'audio/ogg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a') || lower.endsWith('.aac')) return 'audio/mp4';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.woff')) return 'font/woff';
  if (lower.endsWith('.ttf')) return 'font/ttf';
  if (lower.endsWith('.otf')) return 'font/otf';
  if (lower.endsWith('.swf')) return 'application/x-shockwave-flash';
  return 'application/octet-stream';
}

function classifyGameCategory(name: string): string {
  const n = name.toLowerCase();
  if (/(drive|drift|moto|car|race|racing|kart|hill climb|truck|rally|bike|polytrack|egg|parking|rider)/.test(n)) {
    return 'Racing';
  }
  if (/(2048|sudoku|chess|word|puzzle|tetris|minesweeper|solitaire|mahjong|nonogram|match|sort|block|pipe|water|unblock|cut the rope|brain|quiz|math|logic)/.test(n)) {
    return 'Puzzle';
  }
  if (/(soccer|football|basket|baseball|golf|tennis|volleyball|hockey|retro bowl|boxing|wrestl|skate|snowboard|ski|pool|billiard|bowl|ping pong|sport|fifa)/.test(n)) {
    return 'Sports';
  }
  if (/(fnaf|friday night|fnf|rhythm|geometry dash|piano|beat|music|dance|osu)/.test(n)) {
    return 'Rhythm';
  }
  if (/(tower|defense|bloons|btd|clash|kingdom|war|empire|civilization|age of|idle|tycoon|clicker|cookie|factory|sim|craft|bitlife|papa|farm)/.test(n)) {
    return 'Strategy';
  }
  if (/(mario|sonic|doom|quake|pacman|pac-man|zelda|pokemon|kirby|mega man|metroid|contra|galaga|asteroids|pong|snake|flappy|doodle|chrome dino|celeste|undertale|hollow|famicom|nes|gba|n64|snes)/.test(n)) {
    return 'Classic';
  }
  if (/(shoot|gun|sniper|zombie|combat|battle|fight|ninja|stick|brawl|arena|strike|warfare|fps|1v1|krunker|shell|tank|survival|horror|granny|escape|run|parkour|slope|tunnel|ragdoll|rooftop|archer|bow)/.test(n)) {
    return 'Action';
  }
  return 'Arcade';
}

function isSafeRelativeAssetPath(filePath: string): boolean {
  if (!filePath || filePath.length > 500) return false;
  if (filePath.startsWith('/') || filePath.includes('\\') || filePath.includes('://') || /[\x00-\x1f\x7f]/.test(filePath)) {
    return false;
  }
  const segs = filePath.split('/');
  if (segs.some((seg) => seg === '..' || seg === '.')) return false;
  return true;
}

const CUSTOM_LOCAL_GAMES: NormalizedGame[] = [
  {
    id: 'custom-stumble-guys',
    name: 'Stumble Guys',
    author: 'Kitka Games',
    authorLink: null,
    filePath: 'local/stumble-guys.html',
    externalUrl: null,
    coverUrl: '/assets/aistudio/image_72c9ad43.png',
    category: 'Action',
    featured: true,
  },
];

const FALLBACK_GAMES: NormalizedGame[] = [
  ...CUSTOM_LOCAL_GAMES,
  { id: '0', name: 'Bowmasters', author: 'Azur Games, Playgendary', authorLink: null, filePath: '0-fix2.html', externalUrl: null, coverUrl: '/api/game-cover?file=0.png', category: 'Action', featured: true },
  { id: '186', name: 'Ragdoll Archers', author: 'Ericetto', authorLink: null, filePath: '186-fix.html', externalUrl: null, coverUrl: '/api/game-cover?file=186.png', category: 'Action', featured: true },
  { id: '216', name: "That's Not My Neighbor", author: 'Nacho Games', authorLink: null, filePath: '216-fix2.html', externalUrl: null, coverUrl: '/api/game-cover?file=216.png', category: 'Arcade', featured: true },
  { id: '148', name: 'Archery World Tour', author: 'Famobi', authorLink: null, filePath: '148-fix2.html', externalUrl: null, coverUrl: '/api/game-cover?file=148.png', category: 'Action', featured: true },
  { id: '33', name: 'Retro Bowl', author: 'New Star Games', authorLink: null, filePath: '33-fix2.html', externalUrl: null, coverUrl: '/api/game-cover?file=33.png', category: 'Sports', featured: true },
];

async function fetchGnMathCatalog(): Promise<{ data: NormalizedGame[]; source: string }> {
  if (cachedGames && Date.now() - cachedGames.fetchedAt < GAMES_CACHE_TTL_MS) {
    return { data: cachedGames.data, source: cachedGames.source };
  }

  for (const url of GN_ZONES_URLS) {
    try {
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Vela-Workspace/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (!resp.ok) continue;
      const raw = (await resp.json()) as RawZone[];
      if (!Array.isArray(raw) || raw.length === 0) continue;

      const normalized: NormalizedGame[] = [];
      for (const item of raw) {
        const idNum = Number(item.id);
        if (!item.name || Number.isNaN(idNum) || idNum < 0) continue;
        const name = String(item.name).trim();
        if (!name || name.toLowerCase().includes('discord') || name.toLowerCase().includes('suggest')) continue;

        const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
        if (!rawUrl || rawUrl.toLowerCase().startsWith('javascript:')) continue;

        let filePath: string | null = null;
        let externalUrl: string | null = null;

        if (rawUrl.includes('{HTML_URL}')) {
          const rel = rawUrl.replace('{HTML_URL}', '').replace(/^\/+/, '');
          if (isSafeRelativeAssetPath(rel)) {
            filePath = rel;
          }
        } else if (/^https?:\/\//i.test(rawUrl)) {
          externalUrl = rawUrl;
        } else if (isSafeRelativeAssetPath(rawUrl.replace(/^\/+/, ''))) {
          filePath = rawUrl.replace(/^\/+/, '');
        }

        if (!filePath && !externalUrl) continue;

        let coverUrl: string | null = null;
        const rawCover = typeof item.cover === 'string' ? item.cover.trim() : '';
        if (rawCover.includes('{COVER_URL}')) {
          const relCover = rawCover.replace('{COVER_URL}', '').replace(/^\/+/, '');
          if (isSafeRelativeAssetPath(relCover)) {
            coverUrl = `/api/game-cover?file=${encodeURIComponent(relCover)}`;
          }
        } else if (/^https?:\/\//i.test(rawCover)) {
          coverUrl = buildPathProxyUrl(rawCover);
        } else if (rawCover && isSafeRelativeAssetPath(rawCover.replace(/^\/+/, ''))) {
          coverUrl = `/api/game-cover?file=${encodeURIComponent(rawCover.replace(/^\/+/, ''))}`;
        }

        let authorLink: string | null = null;
        if (typeof item.authorLink === 'string' && /^https?:\/\//i.test(item.authorLink.trim())) {
          authorLink = item.authorLink.trim();
        }

        const isFeatured =
          Boolean(item.featured) ||
          (Array.isArray(item.special) && item.special.includes('featured')) ||
          ['0', '186', '216', '148', '33'].includes(String(item.id)) ||
          normalized.length < 12;

        normalized.push({
          id: String(item.id),
          name,
          author: typeof item.author === 'string' && item.author.trim() ? item.author.trim() : 'gn-math Community',
          authorLink,
          filePath,
          externalUrl,
          coverUrl,
          category: classifyGameCategory(name),
          featured: isFeatured,
        });
      }

      if (normalized.length > 0) {
        const customIds = new Set(CUSTOM_LOCAL_GAMES.map((g) => g.id));
        const customNames = new Set(CUSTOM_LOCAL_GAMES.map((g) => g.name.toLowerCase()));
        const mergedCatalog = [
          ...CUSTOM_LOCAL_GAMES,
          ...normalized.filter(
            (g) => !customIds.has(g.id) && !customNames.has(g.name.toLowerCase())
          ),
        ];
        cachedGames = { data: mergedCatalog, fetchedAt: Date.now(), source: 'gn-math/html' };
        return { data: mergedCatalog, source: 'gn-math/html' };
      }
    } catch {
      // Try next mirror
    }
  }

  return { data: FALLBACK_GAMES, source: 'fallback' };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  app.use(express.raw({ type: '*/*', limit: '10mb' }));

  // 0. Service Worker Proxy Engine, client-side proxy runtime script & offline CrazyGames/Poki SDK shim
  app.get('/vela-sw.js', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(VELA_SW_JS);
  });

  app.get('/__vela__/runtime.js', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(VELA_PROXY_RUNTIME_JS);
  });

  app.post('/api/proxy-session/reset', (req: Request, res: Response) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (reqOrigin) {
      const selfHosts = getSelfHostnames(req);
      try {
        const originHost = new URL(reqOrigin).hostname.toLowerCase();
        if (!selfHosts.has(originHost)) {
          res.status(403).json({ error: 'Cross-origin session reset rejected' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid origin' });
        return;
      }
    }
    resetProxySession(req, res);
    res.json({ ok: true });
  });

  // Server-side Firestore REST helpers for bulletproof whitelist & access checks
  // (Works even if client-side firestore.googleapis.com WebChannels are blocked by school filters!)
  const firebaseCfg = (() => {
    try {
      const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf-8');
      const parsed = JSON.parse(raw) as {
        projectId?: string;
        firestoreDatabaseId?: string;
        apiKey?: string;
      };
      return {
        projectId: String(parsed.projectId || ''),
        databaseId: String(parsed.firestoreDatabaseId || '(default)'),
        apiKey: String(parsed.apiKey || ''),
      };
    } catch {
      return { projectId: '', databaseId: '(default)', apiKey: '' };
    }
  })();

  const firestoreRestDocBase = firebaseCfg.projectId
    ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseCfg.projectId)}/databases/${encodeURIComponent(firebaseCfg.databaseId)}/documents`
    : '';
  const firestoreDocNamePrefix = firebaseCfg.projectId
    ? `projects/${firebaseCfg.projectId}/databases/${firebaseCfg.databaseId}/documents`
    : '';

  const decodeFirestoreValue = (val: unknown): unknown => {
    if (!val || typeof val !== 'object') return undefined;
    const obj = val as Record<string, unknown>;
    if ('stringValue' in obj) return String(obj.stringValue ?? '');
    if ('booleanValue' in obj) return Boolean(obj.booleanValue);
    if ('integerValue' in obj) return Number(obj.integerValue);
    if ('doubleValue' in obj) return Number(obj.doubleValue);
    if ('timestampValue' in obj) {
      const ms = Date.parse(String(obj.timestampValue || ''));
      return Number.isFinite(ms) ? ms : 0;
    }
    if ('nullValue' in obj) return null;
    if ('arrayValue' in obj) {
      const arr = (obj.arrayValue as { values?: unknown[] } | undefined)?.values;
      return Array.isArray(arr) ? arr.map(decodeFirestoreValue) : [];
    }
    if ('mapValue' in obj) {
      const fields = (obj.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields;
      const out: Record<string, unknown> = {};
      if (fields && typeof fields === 'object') {
        for (const [k, v] of Object.entries(fields)) {
          out[k] = decodeFirestoreValue(v);
        }
      }
      return out;
    }
    return undefined;
  };

  interface CachedFsRestEntry {
    result: { exists: boolean; id: string; data: Record<string, unknown> | null; error?: string };
    expiresAt: number;
    fetchedAt: number;
  }
  const fsRestCache = new Map<string, CachedFsRestEntry>();
  const fsRestInFlight = new Map<
    string,
    Promise<{ exists: boolean; id: string; data: Record<string, unknown> | null; error?: string }>
  >();
  let fsRestQuotaBlockedUntil = 0;

  const fsRestCacheFile = path.resolve(__dirname, 'data', 'fs-rest-cache.json');
  let fsRestCacheSaveTimer: ReturnType<typeof setTimeout> | null = null;

  const isPersistableFsRestPath = (docPath: string): boolean =>
    docPath.startsWith('whitelist/') ||
    docPath.startsWith('users/') ||
    docPath.startsWith('copyStrikes/') ||
    docPath.startsWith('siteConfig/') ||
    docPath.startsWith('announcements/');

  const loadPersistedFsRestCache = () => {
    try {
      if (!fs.existsSync(fsRestCacheFile)) return;
      const raw = fs.readFileSync(fsRestCacheFile, 'utf-8');
      const parsed = JSON.parse(raw) as Record<
        string,
        {
          result?: { exists: boolean; id: string; data: Record<string, unknown> | null };
          fetchedAt?: number;
        }
      >;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [docPath, entry] of Object.entries(parsed)) {
        if (!isPersistableFsRestPath(docPath)) continue;
        if (!entry || !entry.result || typeof entry.result.exists !== 'boolean') continue;
        // Loaded with expiresAt: 0 so normal requests still refresh from Firestore when quota is available,
        // while HTTP 429 quota fallback immediately serves the last server-verified snapshot.
        fsRestCache.set(docPath, {
          result: {
            exists: entry.result.exists,
            id: typeof entry.result.id === 'string' ? entry.result.id : docPath.split('/').pop() || '',
            data:
              entry.result.data && typeof entry.result.data === 'object'
                ? entry.result.data
                : null,
          },
          fetchedAt: typeof entry.fetchedAt === 'number' ? entry.fetchedAt : 0,
          expiresAt: 0,
        });
      }
    } catch {
      // Ignore corrupt or missing cache file
    }
  };
  loadPersistedFsRestCache();

  const schedulePersistFsRestCache = () => {
    if (fsRestCacheSaveTimer) return;
    fsRestCacheSaveTimer = setTimeout(() => {
      fsRestCacheSaveTimer = null;
      try {
        const dir = path.dirname(fsRestCacheFile);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        const out: Record<
          string,
          {
            result: { exists: boolean; id: string; data: Record<string, unknown> | null };
            fetchedAt: number;
          }
        > = {};
        let count = 0;
        for (const [docPath, entry] of fsRestCache.entries()) {
          if (!isPersistableFsRestPath(docPath) || entry.result.error) continue;
          out[docPath] = {
            result: {
              exists: entry.result.exists,
              id: entry.result.id,
              data: entry.result.data,
            },
            fetchedAt: entry.fetchedAt,
          };
          count += 1;
          if (count >= 1500) break;
        }
        const tmpFile = `${fsRestCacheFile}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(out), 'utf-8');
        fs.renameSync(tmpFile, fsRestCacheFile);
      } catch {
        // Ignore disk persistence errors in read-only environments
      }
    }, 3000);
  };

  const getFsRestTtlMs = (docPath: string): number => {
    if (docPath.startsWith('siteConfig/') || docPath.startsWith('announcements/')) {
      return 15 * 60 * 1000; // 15 minutes shared across all users
    }
    return 5 * 60 * 1000; // 5 minutes for per-user whitelist/profile/strike docs (overlaid live by staffBridge)
  };

  const fetchFirestoreDocRest = async (
    docPath: string,
    opts?: { fresh?: boolean }
  ): Promise<{ exists: boolean; id: string; data: Record<string, unknown> | null; error?: string }> => {
    const id = docPath.split('/').pop() || '';
    if (!firestoreRestDocBase) {
      return { exists: false, id, data: null, error: 'Firebase config unavailable' };
    }

    const now = Date.now();
    const cached = fsRestCache.get(docPath);
    const allowFreshBypass = Boolean(opts?.fresh && (!cached || now - cached.fetchedAt >= 5000));
    if (cached && now < cached.expiresAt && !allowFreshBypass) {
      return cached.result;
    }

    // Circuit-breaker: when Firestore free daily quota is exhausted (HTTP 429), serve last server-verified cached value instead of hammering Firestore
    if (now < fsRestQuotaBlockedUntil) {
      if (cached) return cached.result;
      return { exists: false, id, data: null, error: 'Quota limit exceeded (cached fallback)' };
    }

    const pending = fsRestInFlight.get(docPath);
    if (pending) return pending;

    const reqPromise = (async () => {
      try {
        const resp = await fetch(`${firestoreRestDocBase}/${docPath}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        if (resp.status === 429) {
          fsRestQuotaBlockedUntil = Date.now() + 5 * 60 * 1000;
          if (cached) return cached.result;
          return { exists: false, id, data: null, error: 'HTTP 429 Quota exceeded' };
        }
        if (resp.status === 404) {
          const notFound = { exists: false, id, data: null };
          fsRestCache.set(docPath, {
            result: notFound,
            fetchedAt: Date.now(),
            expiresAt: Date.now() + getFsRestTtlMs(docPath),
          });
          if (isPersistableFsRestPath(docPath)) schedulePersistFsRestCache();
          return notFound;
        }
        if (!resp.ok) {
          if (cached) return cached.result;
          return { exists: false, id, data: null, error: `HTTP ${resp.status}` };
        }
        const json = (await resp.json()) as { fields?: Record<string, unknown> };
        const data: Record<string, unknown> = {};
        if (json.fields && typeof json.fields === 'object') {
          for (const [k, v] of Object.entries(json.fields)) {
            data[k] = decodeFirestoreValue(v);
          }
        }
        const found = { exists: true, id, data };
        fsRestCache.set(docPath, {
          result: found,
          fetchedAt: Date.now(),
          expiresAt: Date.now() + getFsRestTtlMs(docPath),
        });
        // Keep cache bounded
        if (fsRestCache.size > 1500) {
          const oldestKey = fsRestCache.keys().next().value;
          if (oldestKey) fsRestCache.delete(oldestKey);
        }
        if (isPersistableFsRestPath(docPath)) schedulePersistFsRestCache();
        return found;
      } catch (err) {
        if (cached) return cached.result;
        return {
          exists: false,
          id,
          data: null,
          error: err instanceof Error ? err.message : 'Fetch failed',
        };
      } finally {
        fsRestInFlight.delete(docPath);
      }
    })();

    fsRestInFlight.set(docPath, reqPromise);
    return reqPromise;
  };

  const FIREBASE_QUOTA_LOCKED = false;
  const FIREBASE_LOCK_MESSAGE = 'Website is temporarily closed.';
  // Scheduled reopen: 12:01 AM PT (2 hours 20 minutes from 9:40 PM PT)
  const SITE_REOPEN_AT_MS = Date.parse('2026-12-15T08:01:00.000Z');
  const isSiteTemporarilyClosed = () => Date.now() < SITE_REOPEN_AT_MS;

  const SERVER_APP_VERSION = '2026.12.19.8';
  const SERVER_STARTED_AT = Date.now();
  const computeServerBuildId = (): string => {
    try {
      const distIndex = path.resolve(__dirname, 'dist', 'index.html');
      if (fs.existsSync(distIndex)) {
        const htmlBuf = fs.readFileSync(distIndex);
        const hash = crypto.createHash('sha256').update(htmlBuf).digest('hex').slice(0, 12);
        return `${SERVER_APP_VERSION}-${hash}`;
      }
    } catch {
      // Fall back to startup timestamp
    }
    return `${SERVER_APP_VERSION}-${SERVER_STARTED_AT.toString(36)}`;
  };
  const SERVER_BUILD_ID = computeServerBuildId();

  app.get('/api/app-version', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      ok: true,
      version: SERVER_APP_VERSION,
      buildId: SERVER_BUILD_ID,
      startedAt: SERVER_STARTED_AT,
    });
  });

  app.get('/api/site-status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const serverNow = Date.now();
    res.json({
      ok: true,
      closed: serverNow < SITE_REOPEN_AT_MS,
      reopenAt: SITE_REOPEN_AT_MS,
      serverNow,
    });
  });

  app.use(
    [
      '/api/chat',
      '/api/polls',
      '/api/support',
      '/api/helpdesk',
      '/api/staff',
      '/api/strikes',
      '/api/troll',
      '/api/nuke',
      '/api/access-register',
    ],
    (_req: Request, res: Response, next) => {
      if (!FIREBASE_QUOTA_LOCKED && !isSiteTemporarilyClosed()) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).json({
        ok: false,
        siteClosed: isSiteTemporarilyClosed(),
        firebaseLocked: FIREBASE_QUOTA_LOCKED,
        reopenAt: SITE_REOPEN_AT_MS,
        error: FIREBASE_LOCK_MESSAGE,
      });
    }
  );

  let staffBridgeRef: ReturnType<typeof attachStaffVerificationServer> | null = null;

  app.get('/api/access-check', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (FIREBASE_QUOTA_LOCKED || isSiteTemporarilyClosed()) {
      res.status(503).json({
        ok: false,
        siteClosed: isSiteTemporarilyClosed(),
        firebaseLocked: FIREBASE_QUOTA_LOCKED,
        reopenAt: SITE_REOPEN_AT_MS,
        message: FIREBASE_LOCK_MESSAGE,
      });
      return;
    }
    const rawEmail = typeof req.query.email === 'string' ? req.query.email : '';
    const email = rawEmail.trim().toLowerCase();
    const emailKey = email ? email.replace(/[^a-z0-9]/g, '_') : '';

    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !emailKey || emailKey.length > 128)) {
      res.status(400).json({ ok: false, error: 'Invalid email address' });
      return;
    }

    const wantFresh = req.query.fresh === '1';

    const [wlDoc, userDoc, strikeDoc, settingsDoc, announcementDoc, filtersDoc, spotlightDoc] =
      await Promise.all([
        emailKey ? fetchFirestoreDocRest(`whitelist/${emailKey}`, { fresh: wantFresh }) : Promise.resolve(null),
        emailKey ? fetchFirestoreDocRest(`users/${emailKey}`, { fresh: wantFresh }) : Promise.resolve(null),
        emailKey ? fetchFirestoreDocRest(`copyStrikes/${emailKey}`, { fresh: wantFresh }) : Promise.resolve(null),
        fetchFirestoreDocRest('siteConfig/settings', { fresh: wantFresh }),
        fetchFirestoreDocRest('announcements/current'),
        fetchFirestoreDocRest('siteConfig/filters'),
        fetchFirestoreDocRest('siteConfig/spotlight'),
      ]);

    const rawWhitelist = wlDoc?.exists && wlDoc.data ? { id: wlDoc.id, ...wlDoc.data } : null;
    const rawUser = userDoc?.exists && userDoc.data ? { id: userDoc.id, ...userDoc.data } : null;
    const rawStrike = strikeDoc?.exists && strikeDoc.data ? { id: strikeDoc.id, ...strikeDoc.data } : null;

    if (staffBridgeRef && (rawUser || rawWhitelist || rawStrike)) {
      staffBridgeRef.recordUserSnapshot(rawUser, rawWhitelist, rawStrike);
    }

    const overlaid = staffBridgeRef
      ? staffBridgeRef.applyOverlayToAccessCheck({
          email,
          emailKey,
          whitelist: rawWhitelist,
          user: rawUser,
          copyStrike: rawStrike,
          siteSettings: settingsDoc.exists ? settingsDoc.data : null,
          announcement: announcementDoc.exists ? announcementDoc.data : null,
          domainFilters: filtersDoc.exists ? filtersDoc.data : null,
          spotlight: spotlightDoc.exists ? spotlightDoc.data : null,
        })
      : {
          email,
          emailKey,
          whitelist: rawWhitelist,
          user: rawUser,
          copyStrike: rawStrike,
          siteSettings: settingsDoc.exists ? settingsDoc.data : null,
          announcement: announcementDoc.exists ? announcementDoc.data : null,
          domainFilters: filtersDoc.exists ? filtersDoc.data : null,
          spotlight: spotlightDoc.exists ? spotlightDoc.data : null,
        };

    res.json({
      ok: true,
      email,
      emailKey,
      whitelist: overlaid.whitelist,
      whitelistError: overlaid.whitelist ? null : wlDoc?.error || null,
      user: overlaid.user,
      copyStrike: overlaid.copyStrike,
      siteSettings: overlaid.siteSettings,
      settingsError: overlaid.siteSettings ? null : settingsDoc.error || null,
      announcement: overlaid.announcement,
      domainFilters: overlaid.domainFilters,
      spotlight: overlaid.spotlight,
      quotaDegraded: Date.now() < fsRestQuotaBlockedUntil,
      appVersion: SERVER_APP_VERSION,
      buildId: SERVER_BUILD_ID,
      checkedAt: Date.now(),
    });
  });

  app.post('/api/access-register', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!firestoreRestDocBase || !firestoreDocNamePrefix) {
      res.status(503).json({ ok: false, error: 'Firebase not configured' });
      return;
    }
    let body: { email?: string; displayName?: string } = {};
    try {
      if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
        body = req.body as { email?: string; displayName?: string };
      } else {
        const rawText = Buffer.isBuffer(req.body) ? req.body.toString('utf-8') : String(req.body || '{}');
        body = JSON.parse(rawText) as { email?: string; displayName?: string };
      }
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid JSON body' });
      return;
    }
    const email = String(body.email || '').trim().toLowerCase();
    const emailKey = email.replace(/[^a-z0-9]/g, '_');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !emailKey || emailKey.length > 128) {
      res.status(400).json({ ok: false, error: 'Invalid email address' });
      return;
    }
    if (emailKey === 'adamfavipad_gmail_com') {
      res.status(403).json({ ok: false, error: 'Owner account requires Google Sign-In verification.' });
      return;
    }
    const chosenName = (String(body.displayName || '').trim() || email.split('@')[0]).slice(0, 120);
    const existing = await fetchFirestoreDocRest(`users/${emailKey}`);
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseCfg.projectId)}/databases/${encodeURIComponent(firebaseCfg.databaseId)}/documents:commit`;
    const docName = `${firestoreDocNamePrefix}/users/${emailKey}`;

    const writes = !existing.exists
      ? [
          {
            update: {
              name: docName,
              fields: {
                uid: { stringValue: emailKey },
                email: { stringValue: email },
                displayName: { stringValue: chosenName },
                role: { stringValue: 'viewer' },
                whitelisted: { booleanValue: false },
                bans: {
                  mapValue: {
                    fields: {
                      search: { booleanValue: false },
                      games: { booleanValue: false },
                      apps: { booleanValue: false },
                      history: { booleanValue: false },
                      settings: { booleanValue: false },
                      full: { booleanValue: false },
                    },
                  },
                },
                banReason: { stringValue: '' },
                banExpiresAt: { integerValue: '0' },
                online: { booleanValue: true },
                currentSection: { stringValue: 'browser' },
                lastActivity: { stringValue: 'Entered adamx' },
              },
            },
            updateTransforms: [
              { fieldPath: 'lastActiveAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'joinedAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ]
      : [
          {
            update: {
              name: docName,
              fields: {
                displayName: {
                  stringValue:
                    String(body.displayName || '').trim().slice(0, 120) ||
                    String(existing.data?.displayName || chosenName),
                },
                online: { booleanValue: true },
                currentSection: {
                  stringValue: String(existing.data?.currentSection || 'browser').slice(0, 64),
                },
                lastActivity: { stringValue: 'Active in adamx' },
              },
            },
            updateMask: {
              fieldPaths: ['displayName', 'online', 'currentSection', 'lastActivity'],
            },
            updateTransforms: [
              { fieldPath: 'lastActiveAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ];

    try {
      const resp = await fetch(commitUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        res.status(resp.status).json({ ok: false, error: text.slice(0, 300) });
        return;
      }
      if (staffBridgeRef) {
        const freshUser = await fetchFirestoreDocRest(`users/${emailKey}`);
        if (freshUser.exists && freshUser.data) {
          staffBridgeRef.recordUserSnapshot({ id: freshUser.id, ...freshUser.data });
        }
      }
      res.json({ ok: true, emailKey });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to register profile',
      });
    }
  });

  // Owner-Delegated Staff Verification & Role-Enforced Admin Relay
  const staffBridge = attachStaffVerificationServer(app, {
    projectId: firebaseCfg.projectId,
    databaseId: firebaseCfg.databaseId,
    apiKey: firebaseCfg.apiKey,
    isQuotaDegraded: () => Date.now() < fsRestQuotaBlockedUntil,
  });
  staffBridgeRef = staffBridge;

  // Real-time WebSocket + REST Live Chat & Live Chat Moderation Engine
  const liveChat = attachLiveChatServer(app, {
    projectId: firebaseCfg.projectId,
    databaseId: firebaseCfg.databaseId,
    apiKey: firebaseCfg.apiKey,
    containsRestrictedLinkWord,
    staffBridge,
    getCachedFsDoc: (docPath: string) => fsRestCache.get(docPath)?.result || null,
  });

  // Real-time SSE + Firestore-backed Live Polls Engine
  attachLivePollsServer(app, {
    projectId: firebaseCfg.projectId,
    databaseId: firebaseCfg.databaseId,
    apiKey: firebaseCfg.apiKey,
    staffBridge,
  });

  // AI-Assisted Customer Support, Triage, Human Handoff & Live Ticket Desk (#support)
  attachSupportServer(app, {
    projectId: firebaseCfg.projectId,
    databaseId: firebaseCfg.databaseId,
    apiKey: firebaseCfg.apiKey,
    staffBridge,
  });

  // High-Performance Same-Origin Soundboard Catalog & LRU Audio Cache
  attachSoundboardServer(app);

  // Admin-Only Troll Panel Limits, Quota Enforcement & 516749 Live Broadcast Engine
  attachTrollServer(app, {
    projectId: firebaseCfg.projectId,
    databaseId: firebaseCfg.databaseId,
    apiKey: firebaseCfg.apiKey,
    staffBridge,
    isQuotaDegraded: () => Date.now() < fsRestQuotaBlockedUntil,
  });

  // Community Game Requests Queue, Voting & Staff Moderation
  attachGameRequestsServer(app, {
    projectId: firebaseCfg.projectId,
    databaseId: firebaseCfg.databaseId,
    apiKey: firebaseCfg.apiKey,
    staffBridge,
  });

  // W3Schools Proxy Scripts Announcements & Copy Tracking
  attachProxyScriptsServer(app, {
    projectId: firebaseCfg.projectId,
    databaseId: firebaseCfg.databaseId,
    apiKey: firebaseCfg.apiKey,
    staffBridge,
  });

  // Admin-Only Nuke Panel Real-Time Directives & Instant Restore Engine
  attachNukeServer(app, {
    projectId: firebaseCfg.projectId,
    databaseId: firebaseCfg.databaseId,
    apiKey: firebaseCfg.apiKey,
    staffBridge,
    isQuotaDegraded: () => Date.now() < fsRestQuotaBlockedUntil,
  });

  // Synchronize client-side document.cookie writes from proxied pages into the isolated server cookie jar
  // (never overwrites server-set HttpOnly cookies; validates same-origin and external target URL)
  app.post('/api/proxy-cookie', async (req: Request, res: Response) => {
    const selfHosts = getSelfHostnames(req);
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const xReqWith = typeof req.headers['x-requested-with'] === 'string' ? req.headers['x-requested-with'] : '';
    if (reqOrigin) {
      try {
        const originHost = new URL(reqOrigin).hostname.toLowerCase();
        if (!selfHosts.has(originHost)) {
          res.status(403).json({ error: 'Cross-origin cookie sync rejected' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid origin' });
        return;
      }
    } else if (xReqWith !== 'VelaRuntime') {
      res.status(403).json({ error: 'Missing required runtime header' });
      return;
    }

    try {
      const rawText = Buffer.isBuffer(req.body) ? req.body.toString('utf-8') : '';
      if (!rawText || rawText.length > 8192) {
        res.status(400).json({ error: 'Invalid payload size' });
        return;
      }
      const parsed = JSON.parse(rawText) as { cookie?: unknown; url?: unknown };
      if (
        typeof parsed.cookie !== 'string' ||
        typeof parsed.url !== 'string' ||
        parsed.cookie.length === 0 ||
        parsed.cookie.length > 4096 ||
        /[\r\n]/.test(parsed.cookie)
      ) {
        res.status(400).json({ error: 'Invalid cookie payload' });
        return;
      }
      const validatedTarget = await validateExternalUrl(parsed.url, selfHosts);
      const session = getOrCreateProxySession(req, res);
      storeUpstreamSetCookies(session, validatedTarget, [parsed.cookie], true);
      res.status(204).end();
    } catch {
      res.status(400).end();
    }
  });

  // Streaming Bare HTTP Transport for Vela Service Worker (/api/bare?t=<b64url>&o=<b64origin>&d=<dest>&m=<mode>)
  app.all('/api/bare', async (req: Request, res: Response) => {
    const rawEncoded = typeof req.query.t === 'string' ? req.query.t.trim() : '';
    if (!rawEncoded) {
      res.status(400).send('Missing target URL');
      return;
    }
    let targetUrl = '';
    try {
      targetUrl = decodeBase64Url(rawEncoded);
    } catch {
      res.status(400).send('Invalid target URL encoding');
      return;
    }

    const selfHosts = getSelfHostnames(req);
    let refererOriginOverride: string | null | undefined;
    if (typeof req.query.o === 'string' && req.query.o.trim()) {
      try {
        const decodedOrigin = decodeBase64Url(req.query.o.trim());
        const parsedOrigin = new URL(decodedOrigin);
        if (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') {
          if (!selfHosts.has(parsedOrigin.hostname.toLowerCase())) {
            refererOriginOverride = parsedOrigin.origin;
          }
        }
      } catch {
        // Ignore invalid origin hint
      }
    }

    let refererUrlOverride: string | null | undefined;
    const rawVelaRef = typeof req.headers['x-vela-referer'] === 'string' ? req.headers['x-vela-referer'].trim() : '';
    if (rawVelaRef && rawVelaRef.length <= 4096 && !/[\r\n]/.test(rawVelaRef)) {
      try {
        const parsedRef = new URL(rawVelaRef);
        if (
          (parsedRef.protocol === 'http:' || parsedRef.protocol === 'https:') &&
          !selfHosts.has(parsedRef.hostname.toLowerCase())
        ) {
          refererUrlOverride = parsedRef.toString();
          if (!refererOriginOverride) {
            refererOriginOverride = parsedRef.origin;
          }
        }
      } catch {
        // Ignore invalid referer hint
      }
    }

    const destOverride = typeof req.query.d === 'string' && req.query.d.trim() ? req.query.d.trim() : undefined;
    const modeOverride = typeof req.query.m === 'string' && req.query.m.trim() ? req.query.m.trim() : undefined;

    await handleProxyRequest(req, res, targetUrl, {
      refererOriginOverride,
      refererUrlOverride,
      destOverride,
      modeOverride,
      isBare: true,
    });
  });

  app.get(
    ['/vs/crazygames-sdk-v2.js', '/sdk/v2/crazygames-sdk-v2.js', '/sdk/v3/crazygames-sdk-v3.js'],
    (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(CRAZYGAMES_SDK_SHIM_JS);
    }
  );

  // 1. Built-in CAPTCHA-free Vela Web Search (direct proxied links)
  app.get('/api/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.status(400).send('Missing search query');
      return;
    }
    if (containsRestrictedLinkWord(q)) {
      res
        .status(403)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send(renderRestrictedLinkHtml());
      return;
    }
    const rawResults = await fetchCleanSearchResults(q);
    const results = rawResults.filter(
      (r) => !containsRestrictedLinkWord(r.url)
    );
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.send(renderSearchResultsHtml(q, results));
  });

  // 1b. Built-in CAPTCHA-free YouTube Hub (/api/yt)
  registerYoutubeRoutes(app, containsRestrictedLinkWord);

  // 1c. Lightspeed Block Checker API (/api/lightspeed-check)
  registerLightspeedCheckerRoutes(app);

  // 2. Live gn-math/html games catalog (+ custom local games)
  app.get('/api/games', async (_req: Request, res: Response) => {
    try {
      const result = await fetchGnMathCatalog();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json({
        games: result.data,
        total: result.data.length,
        source: result.source,
      });
    } catch {
      res.status(502).json({ error: 'Unable to load the gn-math game catalog right now.' });
    }
  });

  // 3. Serve single-file HTML games from gn-math/html with universal SDK shims, dead-CDN auto-fixes, LRU cache & gzip
  interface CachedGameHtml {
    html: string;
    gzipped: Buffer | null;
    fetchedAt: number;
  }
  const gameHtmlCache = new Map<string, CachedGameHtml>();
  const GAME_HTML_CACHE_TTL_MS = 15 * 60 * 1000;
  const GAME_HTML_CACHE_MAX_ITEMS = 6;
  const GAME_HTML_FETCH_TIMEOUT_MS = 60_000;

  function sendGameHtmlResponse(req: Request, res: Response, html: string, gzipped: Buffer | null): void {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Vary', 'Accept-Encoding');
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (gzipped && /\bgzip\b/i.test(acceptEnc)) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', String(gzipped.byteLength));
      res.send(gzipped);
      return;
    }
    res.send(html);
  }

  app.get('/api/game-html', async (req: Request, res: Response) => {
    const file = typeof req.query.file === 'string' ? req.query.file.trim() : '';
    if (!isSafeRelativeAssetPath(file)) {
      res.status(400).send('Invalid game file path');
      return;
    }

    const useMirror = req.query.mirror === '1';
    const cacheKey = `${file}::m=${useMirror ? '1' : '0'}`;
    const cached = gameHtmlCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < GAME_HTML_CACHE_TTL_MS) {
      // Touch LRU order
      gameHtmlCache.delete(cacheKey);
      gameHtmlCache.set(cacheKey, cached);
      sendGameHtmlResponse(req, res, cached.html, cached.gzipped);
      return;
    }

    // Serve uploaded local custom HTML games (e.g. Stumble Guys) with same-origin Construct 3 asset & worker fixes
    if (file === 'local/stumble-guys.html') {
      try {
        const candidates = [
          path.resolve(process.cwd(), 'public/assets/aistudio/clfallguys_343513ba.html'),
          path.resolve(process.cwd(), 'dist/assets/aistudio/clfallguys_343513ba.html'),
        ];
        const sourcePath = candidates.find((p) => fs.existsSync(p));
        if (!sourcePath) {
          res.status(404).send('Stumble Guys game file not found.');
          return;
        }
        let html = fs.readFileSync(sourcePath, 'utf-8');
        const assetBase = '/api/gh-asset/bubbls/UGS-Assets/main/fall-guys/';
        // Route all jsDelivr asset URLs same-origin so school networks cannot block them
        html = html.replace(
          /https:\/\/cdn\.jsdelivr\.net\/gh\/bubbls\/UGS-Assets@main\/fall-guys\//gi,
          assetBase
        );
        // Strip dead external /everypage.js and Cloudflare analytics beacon
        html = html.replace(/<script\b[^>]*src\s*=\s*["']\/everypage\.js["'][^>]*>\s*<\/script>/gi, '');
        html = html.replace(/<script\b[^>]*cloudflareinsights\.com[^>]*>\s*<\/script>/gi, '');
        // Fix nested duplicate <body> tag at bottom of the exported HTML
        html = html.replace(/<body\s+onkeydown\s*=\s*["']checkKey\s*\(event\)["']\s*>/gi, '');
        // Fix Construct 3 JobSchedulerDOM double-"scripts/" worker path bug
        html = html.replace(
          /const DISPATCH_WORKER_SCRIPT_NAME\s*=\s*["']scripts\/dispatchworker\.js["'];/g,
          'const DISPATCH_WORKER_SCRIPT_NAME = "dispatchworker.js";'
        );
        html = html.replace(
          /const JOB_WORKER_SCRIPT_NAME\s*=\s*["']scripts\/jobworker\.js["'];/g,
          'const JOB_WORKER_SCRIPT_NAME = "jobworker.js";'
        );
        // Pass explicit same-origin baseUrl into RuntimeInterface so data.json, fonts, media & workers resolve correctly
        html = html.replace(
          /new self\.RuntimeInterface\(\{\s*useWorker:\s*enableWorker,/g,
          `new self.RuntimeInterface({\n          baseUrl: new URL('${assetBase}', location.origin).href,\n          useWorker: enableWorker,`
        );
        // Prevent Construct 3 from registering a conflicting game service worker over /api/
        html = html.replace(
          /window\.C3_RegisterSW\s*=\s*async function\(\)\s*\{[\s\S]*?\};/,
          'window.C3_RegisterSW = async function() {};'
        );
        // Add safe iframe storage shim in <head>
        const storageGuard = `<script>(function(){function s(n){try{var t=window[n];t.setItem('__sg','1');t.removeItem('__sg');}catch(e){try{var m=Object.create(null);var x={getItem:function(k){return Object.prototype.hasOwnProperty.call(m,String(k))?m[String(k)]:null;},setItem:function(k,v){m[String(k)]=String(v);},removeItem:function(k){delete m[String(k)];},clear:function(){m=Object.create(null);},key:function(i){var ks=Object.keys(m);return i>=0&&i<ks.length?ks[i]:null;},get length(){return Object.keys(m).length;}};Object.defineProperty(window,n,{configurable:true,enumerable:true,get:function(){return x;}});}catch(err){}}}s('localStorage');s('sessionStorage');})();</script>`;
        html = html.replace(/<head>/i, `<head>\n  ${storageGuard}`);

        gameHtmlCache.delete(cacheKey);
        gameHtmlCache.set(cacheKey, { html, gzipped: null, fetchedAt: Date.now() });
        sendGameHtmlResponse(req, res, html, null);
        return;
      } catch {
        res.status(500).send('Unable to load Stumble Guys.');
        return;
      }
    }

    const encodedSegments = file
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    for (const base of GN_HTML_BASES) {
      try {
        const upstreamUrl = `${base}${encodedSegments}`;
        const upstream = await fetch(upstreamUrl, {
          headers: { 'User-Agent': 'Vela-Workspace/1.0' },
          signal: AbortSignal.timeout(GAME_HTML_FETCH_TIMEOUT_MS),
        });
        if (!upstream.ok) continue;

        const rawHtml = await upstream.text();
        if (rawHtml.includes('User gn-math is blocked')) continue;

        const dirPath = encodedSegments.includes('/')
          ? encodedSegments.slice(0, encodedSegments.lastIndexOf('/') + 1)
          : '';
        const defaultBaseHref = `/api/gn-asset/gn-math/html/main/${dirPath}`;
        const patched = patchGameHtml(rawHtml, defaultBaseHref, useMirror);
        const gzipped =
          patched.length >= 128 * 1024
            ? await new Promise<Buffer | null>((resolve) =>
                zlib.gzip(Buffer.from(patched, 'utf8'), { level: 5 }, (err, buf) =>
                  resolve(err ? null : buf)
                )
              )
            : null;

        gameHtmlCache.delete(cacheKey);
        gameHtmlCache.set(cacheKey, { html: patched, gzipped, fetchedAt: Date.now() });
        while (gameHtmlCache.size > GAME_HTML_CACHE_MAX_ITEMS) {
          const oldestKey = gameHtmlCache.keys().next().value;
          if (oldestKey) gameHtmlCache.delete(oldestKey);
          else break;
        }

        sendGameHtmlResponse(req, res, patched, gzipped);
        return;
      } catch {
        // Try next mirror
      }
    }

    res.status(502).send('<!doctype html><html><body style="background:#0A0C10;color:#e4e4e7;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center;max-width:360px"><h3>Game temporarily unavailable</h3><p style="color:#a1a1aa;font-size:14px">The gn-math repository did not respond in time. Try reloading or launching another title.</p></div></body></html>');
  });

  function encodeUpstreamAssetPath(assetPath: string): string {
    return assetPath
      .split('/')
      .map((s) =>
        encodeURIComponent(s)
          .replace(/%40/g, '@')
          .replace(/%2B/g, '+')
          .replace(/%2C/g, ',')
          .replace(/%3A/g, ':')
      )
      .join('/');
  }

  // 4. Universal streaming same-origin GitHub & static CDN game asset mirrors (with gzip compression)
  async function streamUpstreamGameAsset(
    req: Request,
    res: Response,
    urls: string[],
    assetPath: string
  ): Promise<void> {
    const reqHeaders: Record<string, string> = { 'User-Agent': 'Vela-Workspace/1.0' };
    if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/i.test(req.headers.range.trim())) {
      reqHeaders['Range'] = req.headers.range.trim();
    }

    const isHead = req.method === 'HEAD';
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    let lastStatus = 502;
    for (const upstreamUrl of urls) {
      try {
        const upstream = await fetch(upstreamUrl, {
          method: isHead ? 'HEAD' : 'GET',
          headers: reqHeaders,
          signal: AbortSignal.timeout(45000),
        });
        if (!upstream.ok && upstream.status !== 206) {
          lastStatus = upstream.status;
          try { await upstream.body?.cancel(); } catch {}
          continue;
        }

        const ct = mimeTypeFromFilename(assetPath);
        const shouldGzip =
          !isHead &&
          upstream.status === 200 &&
          !reqHeaders['Range'] &&
          /\bgzip\b/i.test(acceptEncoding) &&
          /javascript|json|css|html|svg|xml|wasm|^text\//i.test(ct);

        res.status(upstream.status);
        res.setHeader('Content-Type', ct);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('Access-Control-Allow-Origin', '*');

        const hasUpstreamEncoding = Boolean(upstream.headers.get('content-encoding'));
        const contentRange = upstream.headers.get('content-range');
        const acceptRanges = upstream.headers.get('accept-ranges');
        const contentLength = upstream.headers.get('content-length');
        if (contentRange) res.setHeader('Content-Range', contentRange);
        if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
        if (contentLength && !hasUpstreamEncoding && !shouldGzip) {
          res.setHeader('Content-Length', contentLength);
        }

        if (isHead) {
          try { await upstream.body?.cancel(); } catch {}
          res.end();
          return;
        }

        // Rewrite nested CDN URLs inside CSS stylesheets (e.g. @font-face / background url(...))
        if (assetPath.toLowerCase().endsWith('.css') && upstream.status === 200) {
          const cssText = rewriteCdnUrlsInText(await upstream.text(), true);
          res.removeHeader('Content-Length');
          if (shouldGzip) {
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Vary', 'Accept-Encoding');
            res.send(zlib.gzipSync(Buffer.from(cssText, 'utf8')));
          } else {
            res.send(cssText);
          }
          return;
        }

        if (!upstream.body) {
          res.end();
          return;
        }
        const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream);
        nodeStream.on('error', () => {
          if (!res.headersSent) res.status(502).end();
          else res.destroy();
        });
        if (shouldGzip) {
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.removeHeader('Content-Length');
          const gzip = zlib.createGzip({ level: 6 });
          gzip.on('error', () => {
            if (!res.headersSent) res.status(502).end();
            else res.destroy();
          });
          res.on('close', () => {
            if (!res.writableEnded) {
              nodeStream.destroy();
              gzip.destroy();
            }
          });
          nodeStream.pipe(gzip).pipe(res);
        } else {
          res.on('close', () => {
            if (!res.writableEnded) nodeStream.destroy();
          });
          nodeStream.pipe(res);
        }
        return;
      } catch {
        // Try next mirror
      }
    }

    if (!res.headersSent) {
      res.status(lastStatus === 404 ? 404 : 502).end();
    }
  }

  async function handleGithubAssetMirror(req: Request, res: Response, owner: string, repo: string, refParam: string, assetPath: string): Promise<void> {
    if (
      !/^[a-zA-Z0-9._-]+$/.test(owner) ||
      !/^[a-zA-Z0-9._-]+$/.test(repo) ||
      !/^[a-zA-Z0-9._-]+$/.test(refParam) ||
      !isSafeRelativeAssetPath(assetPath)
    ) {
      res.status(400).end();
      return;
    }

    const encodedPath = encodeUpstreamAssetPath(assetPath);
    const safeOwner = encodeURIComponent(owner);
    const safeRepo = encodeURIComponent(repo);
    const isLatest = refParam === 'latest' || refParam === 'HEAD';
    const isJsDelivrBlocked = BLOCKED_JSDELIVR_OWNERS.has(owner.toLowerCase());

    const candidates: string[] = [];
    if (!isJsDelivrBlocked) {
      const jsdRef = isLatest ? '' : `@${encodeURIComponent(refParam)}`;
      candidates.push(`https://cdn.jsdelivr.net/gh/${safeOwner}/${safeRepo}${jsdRef}/${encodedPath}`);
    }
    if (isLatest) {
      candidates.push(`https://raw.githubusercontent.com/${safeOwner}/${safeRepo}/main/${encodedPath}`);
      candidates.push(`https://raw.githubusercontent.com/${safeOwner}/${safeRepo}/master/${encodedPath}`);
      candidates.push(`https://cdn.statically.io/gh/${safeOwner}/${safeRepo}/main/${encodedPath}`);
    } else {
      const safeRef = encodeURIComponent(refParam);
      candidates.push(`https://raw.githubusercontent.com/${safeOwner}/${safeRepo}/${safeRef}/${encodedPath}`);
      candidates.push(`https://cdn.statically.io/gh/${safeOwner}/${safeRepo}/${safeRef}/${encodedPath}`);
      // Fallback to main/master if a pinned commit SHA was pruned or rebased
      if (refParam !== 'main' && refParam !== 'master') {
        if (!isJsDelivrBlocked) {
          candidates.push(`https://cdn.jsdelivr.net/gh/${safeOwner}/${safeRepo}@main/${encodedPath}`);
        }
        candidates.push(`https://raw.githubusercontent.com/${safeOwner}/${safeRepo}/main/${encodedPath}`);
      }
    }

    await streamUpstreamGameAsset(req, res, candidates, assetPath);
  }

  app.get('/api/gn-asset/gn-math/:repo/:ref/*', async (req: Request, res: Response) => {
    await handleGithubAssetMirror(req, res, 'gn-math', req.params.repo, req.params.ref, req.params[0] || '');
  });

  app.get('/api/gh-asset/:owner/:repo/:ref/*', async (req: Request, res: Response) => {
    await handleGithubAssetMirror(req, res, req.params.owner, req.params.repo, req.params.ref, req.params[0] || '');
  });

  const ALLOWED_STATIC_CDN_HOSTS = new Set([
    'cdn.jsdelivr.net',
    'cdnjs.cloudflare.com',
    'unpkg.com',
    'code.jquery.com',
  ]);

  app.get('/api/cdn-asset/:host/*', async (req: Request, res: Response) => {
    const host = (req.params.host || '').toLowerCase();
    const assetPath = req.params[0] || '';
    if (!ALLOWED_STATIC_CDN_HOSTS.has(host) || !isSafeRelativeAssetPath(assetPath)) {
      res.status(400).end();
      return;
    }
    const encodedPath = encodeUpstreamAssetPath(assetPath);
    await streamUpstreamGameAsset(req, res, [`https://${host}/${encodedPath}`], assetPath);
  });

  // 4a. Unity WebGL *.loader.js inspector: passes clean loaders straight through,
  //     replaces obfuscated anti-debugger / domain-locked loaders (R.E.P.O., People Playground, etc.) with CLEAN_UNITY_LOADER_JS.
  const ALLOWED_UNITY_LOADER_HOSTS = new Set([
    'cdn.jsdelivr.net',
    'raw.githubusercontent.com',
    'cdn.statically.io',
  ]);
  const unityLoaderCache = new Map<string, { body: string; cleanReplaced: boolean }>();

  app.get('/api/unity-loader', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).end();
      return;
    }
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !ALLOWED_UNITY_LOADER_HOSTS.has(parsed.hostname.toLowerCase()) ||
      !/\.loader\.js$/i.test(parsed.pathname)
    ) {
      res.status(400).end();
      return;
    }

    const cacheKey = parsed.href;
    let entry = unityLoaderCache.get(cacheKey);
    if (!entry) {
      const candidates = [parsed.href];
      const jsdM = parsed.href.match(
        /^https?:\/\/cdn\.jsdelivr\.net\/gh\/([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)(?:@([a-zA-Z0-9._-]+))?\/(.*)$/i
      );
      if (jsdM) {
        const ref = jsdM[3] || 'main';
        if (BLOCKED_JSDELIVR_OWNERS.has(jsdM[1].toLowerCase())) {
          candidates.length = 0;
        }
        candidates.push(`https://raw.githubusercontent.com/${jsdM[1]}/${jsdM[2]}/${ref}/${jsdM[4]}`);
        candidates.push(`https://cdn.statically.io/gh/${jsdM[1]}/${jsdM[2]}/${ref}/${jsdM[4]}`);
      }

      let fetchedText: string | null = null;
      for (const u of candidates) {
        try {
          const r = await fetch(u, {
            headers: { 'User-Agent': 'Vela-Workspace/1.0' },
            signal: AbortSignal.timeout(20000),
          });
          if (r.ok) {
            fetchedText = await r.text();
            break;
          }
        } catch {
          // try next candidate
        }
      }

      if (fetchedText === null) {
        res.status(502).end();
        return;
      }

      const isObfuscated =
        /function\s+_0x[0-9a-f]{3,}\s*\(/i.test(fetchedText) &&
        (fetchedText.length > 100000 || /debu|gger|while\s*\(\s*true\s*\)/i.test(fetchedText));

      entry = {
        body: isObfuscated ? CLEAN_UNITY_LOADER_JS : fetchedText,
        cleanReplaced: isObfuscated,
      };
      if (unityLoaderCache.size > 100) unityLoaderCache.clear();
      unityLoaderCache.set(cacheKey, entry);
    }

    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Vela-Unity-Loader', entry.cleanReplaced ? 'clean-replaced' : 'passthrough');
    if (/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.send(zlib.gzipSync(Buffer.from(entry.body, 'utf8')));
    } else {
      res.send(entry.body);
    }
  });

  // 4b. Streaming same-origin mirror strictly allowlisted to That's Not My Neighbor assets (zero buffering, CDN + GitHub fallback)
  let cachedPatchedTnmnEngineJs: string | null = null;
  function patchTnmnEngineJs(js: string): string {
    let out = js;

    // 0. Remove the 64KB obfuscated domain-lock & anti-debugger trap injected between setValue() and warnOnce
    //    (it freezes Godot() synchronously in an infinite loop on any third-party host).
    const obfStart = out.indexOf('function _0x50c1()');
    const obfEnd = out.indexOf('var warnOnce = text =>');
    if (obfStart !== -1 && obfEnd !== -1 && obfEnd > obfStart) {
      out = out.slice(0, obfStart) + '\n\t\t\t' + out.slice(obfEnd);
    }

    // 1. Virtual chunked-file read support in Emscripten MEMFS.stream_ops.read
    out = out.replace(
      /read\(stream, buffer, offset, length, position\) \{\s*var contents = stream\.node\.contents;\s*if \(position >= stream\.node\.usedBytes\) return 0;\s*var size = Math\.min\(stream\.node\.usedBytes - position, length\);\s*assert\(size >= 0\);/,
      `read(stream, buffer, offset, length, position) {
        var contents = stream.node.contents;
        if (position >= stream.node.usedBytes) return 0;
        var size = Math.min(stream.node.usedBytes - position, length);
        assert(size >= 0);
        if (contents && contents.__velaChunked) {
          var rem = size, pos = position, dst = offset;
          var offs = contents.offsets;
          var lo = 0, hi = offs.length - 1, cIdx = 0;
          while (lo <= hi) {
            var mid = (lo + hi) >> 1;
            if (offs[mid] <= pos) { cIdx = mid; lo = mid + 1; } else { hi = mid - 1; }
          }
          while (rem > 0 && cIdx < contents.chunks.length) {
            var ch = contents.chunks[cIdx];
            var localOff = pos - offs[cIdx];
            var take = Math.min(rem, ch.byteLength - localOff);
            buffer.set(ch.subarray(localOff, localOff + take), dst);
            dst += take; pos += take; rem -= take; cIdx++;
          }
          return size;
        }`
    );

    // 1b. Virtual chunked-file mmap support in Emscripten MEMFS.stream_ops.mmap
    out = out.replace(
      /mmap\(stream, length, position, prot, flags\) \{\s*if \(!FS\.isFile\(stream\.node\.mode\)\) \{\s*throw new FS\.ErrnoError\(43\)\s*\}\s*var ptr;\s*var allocated;\s*var contents = stream\.node\.contents;/,
      `mmap(stream, length, position, prot, flags) {
        if (!FS.isFile(stream.node.mode)) {
          throw new FS.ErrnoError(43)
        }
        var ptr;
        var allocated;
        var contents = stream.node.contents;
        if (contents && contents.__velaChunked) {
          allocated = true;
          ptr = mmapAlloc(length);
          if (!ptr) throw new FS.ErrnoError(48);
          var rem = Math.min(length, Math.max(0, contents.totalSize - position));
          var pos = position, dst = ptr, offs = contents.offsets;
          var lo = 0, hi = offs.length - 1, cIdx = 0;
          while (lo <= hi) {
            var mid = (lo + hi) >> 1;
            if (offs[mid] <= pos) { cIdx = mid; lo = mid + 1; } else { hi = mid - 1; }
          }
          while (rem > 0 && cIdx < contents.chunks.length) {
            var ch = contents.chunks[cIdx];
            var localOff = pos - offs[cIdx];
            var take = Math.min(rem, ch.byteLength - localOff);
            HEAP8.set(ch.subarray(localOff, localOff + take), dst);
            dst += take; pos += take; rem -= take; cIdx++;
          }
          return { ptr: ptr, allocated: allocated };
        }`
    );

    // 2. Zero-copy virtual chunked-file mount in GodotFS.copy_to_fs
    out = out.replace(
      'FS.writeFile(path, new Uint8Array(buffer))',
      `if (buffer && buffer.__velaChunked) {
        FS.writeFile(path, new Uint8Array(0));
        var __vn = FS.lookupPath(path).node;
        __vn.contents = buffer;
        __vn.usedBytes = buffer.totalSize;
      } else {
        FS.writeFile(path, new Uint8Array(buffer));
      }`
    );

    // 3. Accept virtual chunked descriptor directly in Preloader.preload
    out = out.replace(
      '} else if (pathOrBuffer instanceof ArrayBuffer) {',
      `} else if (pathOrBuffer && pathOrBuffer.__velaChunked) {
        this.preloadedFiles.push({ path: destPath, buffer: pathOrBuffer });
        return Promise.resolve();
      } else if (pathOrBuffer instanceof ArrayBuffer) {`
    );

    // 4. Direct precompiled WebAssembly.Module instantiation (instant, zero Response/ReadableStream/instantiateStreaming quirks)
    out = out.replace(
      /if \(typeof \(WebAssembly\.instantiateStreaming\) !== 'undefined'\) \{\s*WebAssembly\.instantiateStreaming\(Promise\.resolve\(r\), imports\)\.then\(done\);\s*\} else \{\s*r\.arrayBuffer\(\)\.then\(function \(buffer\) \{\s*WebAssembly\.instantiate\(buffer, imports\)\.then\(done\);\s*\}\);\s*\}/,
      `if (typeof window !== 'undefined' && window.__velaTnmnWasmModule) {
        var __wm = window.__velaTnmnWasmModule;
        window.__velaTnmnWasmModule = null;
        if (typeof window.__velaSendDiag === 'function') window.__velaSendDiag('instantiate_module', 'start');
        if (typeof window.__velaSetGodotNotice === 'function') window.__velaSetGodotNotice('Starting WebAssembly runtime...', false);
        setTimeout(function () {
          WebAssembly.instantiate(__wm, imports).then(function (inst) {
            if (typeof window.__velaSendDiag === 'function') window.__velaSendDiag('instantiate_module', 'ok');
            if (typeof window.__velaSetGodotNotice === 'function') window.__velaSetGodotNotice('Engine ready · Initializing storage...', false);
            onSuccess(inst, __wm);
          }).catch(function (err) {
            if (typeof window.__velaSendDiag === 'function') window.__velaSendDiag('instantiate_error', err && err.message ? err.message : String(err));
            if (typeof window.__velaSetGodotNotice === 'function') window.__velaSetGodotNotice('WebAssembly error: ' + (err && err.message ? err.message : String(err)), true);
            throw err;
          });
        }, 25);
      } else if (typeof window !== 'undefined' && window.__velaTnmnWasmBuf) {
        var __wb = window.__velaTnmnWasmBuf;
        window.__velaTnmnWasmBuf = null;
        if (typeof window.__velaSetGodotNotice === 'function') window.__velaSetGodotNotice('Compiling WebAssembly engine (43 MB)...', false);
        WebAssembly.instantiate(__wb, imports).then(function (result) {
          if (typeof window.__velaSetGodotNotice === 'function') window.__velaSetGodotNotice('Engine compiled · Initializing storage...', false);
          done(result);
        }).catch(function (err) {
          if (typeof window.__velaSetGodotNotice === 'function') window.__velaSetGodotNotice('WebAssembly error: ' + (err && err.message ? err.message : String(err)), true);
          throw err;
        });
      } else if (typeof (WebAssembly.instantiateStreaming) !== 'undefined') {
        WebAssembly.instantiateStreaming(Promise.resolve(r), imports).then(done);
      } else {
        r.arrayBuffer().then(function (buffer) {
          WebAssembly.instantiate(buffer, imports).then(done);
        });
      }`
    );

    // 4b. Completely bypass fetch/getTrackedResponse/ReadableStream in Engine.load when WASM is precompiled
    out = out.replace(
      /Engine\.load = function \(basePath, size\) \{\s*if \(loadPromise == null\) \{\s*loadPath = basePath;\s*loadPromise = preloader\.loadPromise\(`\$\{loadPath\}\.wasm`, size, true\);\s*requestAnimationFrame\(preloader\.animateProgress\);\s*\}\s*return loadPromise;\s*\};/,
      `Engine.load = function (basePath, size) {
        if (loadPromise == null) {
          loadPath = basePath;
          if (typeof window !== 'undefined' && (window.__velaTnmnWasmModule || window.__velaTnmnWasmBuf)) {
            if (typeof window.__velaSendDiag === 'function') window.__velaSendDiag('engine_load_bypass', basePath);
            loadPromise = Promise.resolve(null);
          } else {
            loadPromise = preloader.loadPromise(\`\${loadPath}.wasm\`, size, true);
            requestAnimationFrame(preloader.animateProgress);
          }
        }
        return loadPromise;
      };`
    );

    // 5. Propagate errors in doInit, yield for UI paint before Godot(), and guard initFS with a 2.5s timeout
    out = out.replace(
      /promise\.then\(function \(response\) \{\s*const cloned = new Response\(response\.clone\(\)\.body, \{\s*'headers': \[\s*\['content-type', 'application\/wasm'\]\s*\]\s*\}\);\s*Godot\(me\.config\.getModuleConfig\(loadPath, cloned\)\)\.then\(function \(module\) \{\s*const paths = me\.config\.persistentPaths;\s*module\['initFS'\]\(paths\)\.then\(function \(err\) \{\s*me\.rtenv = module;\s*if \(me\.config\.unloadAfterInit\) \{\s*Engine\.unload\(\);\s*\}\s*resolve\(\);\s*\}\);\s*\}\);\s*\}\);/,
      `promise.then(function (response) {
        const hasPreloadedWasm = (typeof window !== 'undefined' && (window.__velaTnmnWasmModule || window.__velaTnmnWasmBuf));
        const cloned = hasPreloadedWasm
          ? null
          : new Response(response.clone().body, { 'headers': [['content-type', 'application/wasm']] });
        if (typeof window !== 'undefined' && typeof window.__velaSendDiag === 'function') window.__velaSendDiag('doInit_start', hasPreloadedWasm ? 'precompiled' : 'fetch');
        setTimeout(function () {
          try {
            Godot(me.config.getModuleConfig(loadPath, cloned)).then(function (module) {
              if (typeof window !== 'undefined' && typeof window.__velaSendDiag === 'function') window.__velaSendDiag('godot_ready', 'calling_initFS');
              const paths = me.config.persistentPaths;
              Promise.race([
                module['initFS'](paths),
                new Promise(function (r) { setTimeout(function () { r('idbfs_timeout'); }, 2500); })
              ]).then(function (fsRes) {
                if (typeof window !== 'undefined' && typeof window.__velaSendDiag === 'function') window.__velaSendDiag('initFS_done', String(fsRes || 'ok'));
                me.rtenv = module;
                if (me.config.unloadAfterInit) {
                  Engine.unload();
                }
                resolve();
              }).catch(reject);
            }).catch(reject);
          } catch (syncErr) {
            if (typeof window !== 'undefined' && typeof window.__velaSendDiag === 'function') window.__velaSendDiag('godot_sync_err', syncErr && syncErr.message ? syncErr.message : String(syncErr));
            reject(syncErr);
          }
        }, 30);
      }).catch(reject);`
    );

    // 6. Add paint yield + error guard around copyToFS & callMain in Engine.prototype.start
    out = out.replace(
      /return new Promise\(function \(resolve, reject\) \{\s*for \(const file of preloader\.preloadedFiles\) \{\s*me\.rtenv\['copyToFS'\]\(file\.path, file\.buffer\);\s*\}\s*preloader\.preloadedFiles\.length = 0; \/\/ Clear memory\s*me\.rtenv\['callMain'\]\(me\.config\.args\);\s*initPromise = null;\s*me\.installServiceWorker\(\);\s*resolve\(\);\s*\}\);/,
      `return new Promise(function (resolve, reject) {
        if (typeof window !== 'undefined' && typeof window.__velaSetGodotNotice === 'function') window.__velaSetGodotNotice('Mounting game pack & launching...', false);
        if (typeof window !== 'undefined' && typeof window.__velaSendDiag === 'function') window.__velaSendDiag('start_mount', 'files=' + preloader.preloadedFiles.length);
        setTimeout(function () {
          try {
            for (const file of preloader.preloadedFiles) {
              me.rtenv['copyToFS'](file.path, file.buffer);
            }
            preloader.preloadedFiles.length = 0;
            if (typeof window !== 'undefined' && typeof window.__velaSendDiag === 'function') window.__velaSendDiag('callMain', 'starting');
            me.rtenv['callMain'](me.config.args);
            initPromise = null;
            me.installServiceWorker();
            if (typeof window !== 'undefined' && typeof window.__velaSendDiag === 'function') window.__velaSendDiag('callMain_ok', 'running');
            resolve();
          } catch (startErr) {
            if (typeof window !== 'undefined' && typeof window.__velaSendDiag === 'function') window.__velaSendDiag('start_err', startErr && startErr.message ? startErr.message : String(startErr));
            reject(startErr);
          }
        }, 30);
      });`
    );

    // 7. Ensure Godot locateFile returns explicit /api/tnmn-asset/ paths for AudioWorklet scripts
    //    (Chrome resolves Worklet.addModule against location.href instead of <base href>, causing 404s that break SFX & phone calls!)
    out = out.replace(
      "return `${loadPath}.audio.worklet.js`;",
      "return `/api/tnmn-asset/${loadPath}.audio.worklet.js`;"
    );
    out = out.replace(
      "return `${loadPath}.audio.position.worklet.js`;",
      "return `/api/tnmn-asset/${loadPath}.audio.position.worklet.js`;"
    );

    // 8. Forward first 15 Godot engine errors to silent diag buffer
    out = out.replace(
      'console.error.apply(console, Array.from(arguments)); // eslint-disable-line no-console',
      `console.error.apply(console, Array.from(arguments));
      try {
        if (typeof window !== 'undefined' && typeof window.__velaSendDiag === 'function') {
          window.__velaGodotErrCount = (window.__velaGodotErrCount || 0) + 1;
          if (window.__velaGodotErrCount <= 15) {
            window.__velaSendDiag('godot_err', Array.from(arguments).join(' ').slice(0, 190));
          }
        }
      } catch (_e) {}`
    );

    out = `if (typeof window !== 'undefined') { window.__velaEnginePatchVersion = 13; }\n` + out;
    return out;
  }

  // Patch Godot 4.5 rotary phone input inside Office.gdc & Office_Nightmare.gdc (in pck.part20)
  // AND update their exact compressed file sizes in pck.part1 (pure single-frame Zstd, zero skippable frames).
  // Injects direct _input(event) hit-testing against button_01..09_roulette.get_local_mouse_position().length() < 12
  // so clicking & dragging the rotary dial works even if Area2D physics picking misses in Godot 4.5 Web,
  // and switches click_pos/move_delta to get_viewport().get_mouse_position() + event.is_action_pressed/released.
  let cachedPatchedTnmnPck: { part1: Buffer; part20: Buffer } | null = null;
  let pendingPatchedTnmnPck: Promise<{ part1: Buffer; part20: Buffer }> | null = null;

  function patchGdscRotaryDial(slice: Buffer): Buffer {
    if (slice.length < 16 || slice.toString('ascii', 0, 4) !== 'GDSC') {
      throw new Error('Invalid GDSC magic');
    }
    const ver = slice.readUInt32LE(4);
    const origDecompSize = slice.readUInt32LE(8);
    if (ver !== 100) {
      throw new Error(`Unexpected GDSC version ${ver}`);
    }

    const raw = zlib.zstdDecompressSync(slice.subarray(12));
    if (raw.length !== origDecompSize) {
      throw new Error(`GDSC decompressed size mismatch: ${raw.length} !== ${origDecompSize}`);
    }

    let o = 0;
    const idCount = raw.readUInt32LE(o); o += 4;
    const constCount = raw.readUInt32LE(o); o += 4;
    const lineCount = raw.readUInt32LE(o); o += 4;
    const colCount = raw.readUInt32LE(o); o += 4;
    const tokenCount = raw.readUInt32LE(o); o += 4;

    const ids: string[] = [];
    for (let i = 0; i < idCount; i++) {
      const len = raw.readUInt32LE(o); o += 4;
      let s = '';
      for (let j = 0; j < len; j++) {
        s += String.fromCharCode((raw.readUInt32LE(o) ^ 0xb6b6b6b6) >>> 0);
        o += 4;
      }
      ids.push(s);
    }

    const constsStart = o;
    const consts: Array<{ type: number; val: unknown }> = [];
    for (let i = 0; i < constCount; i++) {
      const h = raw.readUInt32LE(o); o += 4;
      const type = h & 0xFFFF;
      const flags = h >>> 16;
      if (type === 0) {
        consts.push({ type, val: null });
      } else if (type === 1) {
        consts.push({ type, val: !!raw.readUInt32LE(o) });
        o += 4;
      } else if (type === 2) {
        consts.push({ type, val: (flags & 1) ? Number(raw.readBigInt64LE(o)) : raw.readInt32LE(o) });
        o += (flags & 1) ? 8 : 4;
      } else if (type === 3) {
        consts.push({ type, val: (flags & 1) ? raw.readDoubleLE(o) : raw.readFloatLE(o) });
        o += (flags & 1) ? 8 : 4;
      } else if (type === 4 || type === 21) {
        const l = raw.readUInt32LE(o); o += 4;
        consts.push({ type, val: raw.toString('utf8', o, o + l) });
        o += l + (l % 4 ? 4 - (l % 4) : 0);
      } else if (type === 5 || type === 6) {
        consts.push({ type, val: 'V2' });
        o += 8;
      } else if (type === 20) {
        consts.push({ type, val: 'Col' });
        o += 16;
      } else {
        throw new Error(`Unhandled GDSC variant type ${type}`);
      }
    }
    const constsBuf = raw.subarray(constsStart, o);

    const lineEntries: Array<{ ti: number; ln: number }> = [];
    for (let i = 0; i < lineCount; i++) {
      const ti = raw.readUInt32LE(o); o += 4;
      const ln = raw.readUInt32LE(o); o += 4;
      lineEntries.push({ ti, ln });
    }
    const colEntries: Array<{ ti: number; col: number }> = [];
    for (let i = 0; i < lineCount; i++) {
      const ti = raw.readUInt32LE(o); o += 4;
      const col = raw.readUInt32LE(o); o += 4;
      colEntries.push({ ti, col });
    }
    const tokens: Array<{ w0: number; w1: number }> = [];
    for (let i = 0; i < tokenCount; i++) {
      const w0 = raw.readUInt32LE(o); o += 4;
      const w1 = raw.readUInt32LE(o); o += 4;
      tokens.push({ w0, w1 });
    }
    if (o !== raw.length) {
      throw new Error(`GDSC parse end mismatch: ${o} !== ${raw.length}`);
    }

    const prefixTokens = tokens.slice(0, lineEntries[0].ti);
    const lines: Array<{ ln: number; col: number; tokens: Array<{ w0: number; w1: number }> }> = [];
    for (let i = 0; i < lineCount; i++) {
      const start = lineEntries[i].ti;
      const end = i + 1 < lineCount ? lineEntries[i + 1].ti : tokenCount;
      lines.push({ ln: lineEntries[i].ln, col: colEntries[i].col, tokens: tokens.slice(start, end) });
    }

    const newIds = [...ids];
    const ensureId = (name: string): number => {
      let idx = newIds.indexOf(name);
      if (idx < 0) {
        idx = newIds.length;
        newIds.push(name);
      }
      return idx;
    };
    const ID = (name: string): number => ((ensureId(name) << 8) | 0x82) >>> 0;
    const LIT_INT = (n: number): number => {
      const idx = consts.findIndex((c) => c.type === 2 && c.val === n);
      if (idx < 0) throw new Error(`Missing int constant ${n}`);
      return ((idx << 8) | 0x83) >>> 0;
    };
    const LIT_BOOL = (v: boolean): number => {
      const idx = consts.findIndex((c) => c.type === 1 && c.val === v);
      if (idx < 0) throw new Error(`Missing bool constant ${v}`);
      return ((idx << 8) | 0x83) >>> 0;
    };
    const LIT_STR = (s: string): number => {
      const idx = consts.findIndex((c) => (c.type === 4 || c.type === 21) && c.val === s);
      if (idx < 0) throw new Error(`Missing string constant ${s}`);
      return ((idx << 8) | 0x83) >>> 0;
    };
    const OP = (t: number): number => (t | 0x80) >>> 0;

    const T_LT = OP(4);
    const T_AND = OP(10);
    const T_NOT = OP(15);
    const T_MINUS = OP(23);
    const T_EQ = OP(28);
    const T_IF = OP(40);
    const T_ELIF = OP(41);
    const T_LPAR = OP(77);
    const T_RPAR = OP(78);
    const T_DOT = OP(81);
    const T_COL = OP(83);

    const mkLine = (ln: number, col: number, w0s: number[]) => ({
      ln,
      col,
      tokens: w0s.map((w0) => ({ w0, w1: ln })),
    });

    const wInput = ID('Input');
    const wEvent = ID('event');
    const wJustPressed = ID('is_action_just_pressed');
    const wJustReleased = ID('is_action_just_released');
    const wPressed = ID('is_action_pressed');
    const wReleased = ID('is_action_released');
    const wMouseClick = LIT_STR('mouse_click');
    const wPos = ID('position');
    const wClickPos = ID('click_pos');
    const wMoveDelta = ID('move_delta');
    const wIsDragging = ID('is_dragging');
    const wGetViewport = ID('get_viewport');
    const wGetMousePos = ID('get_mouse_position');
    const wPhoneRoulette = ID('phone_roulette');
    const wIsVisibleInTree = ID('is_visible_in_tree');
    const wIsRotating = ID('is_rotating');
    const wDidClick = ID('did_click');
    const wDisabled = ID('disabled');
    const wGetLocalMousePos = ID('get_local_mouse_position');
    const wLength = ID('length');
    const wNumPressed = ID('number_on_phone_pressed');
    const wCursorSprite = ID('cursor_sprite');
    const wSetCursorStatus = ID('_set_cursor_status');
    const wBtn1 = ID('button_01_roulette');
    const wTrue = LIT_BOOL(true);
    const wRadius = LIT_INT(12);

    const makeDirectDialLines = (startLn: number) => {
      const out: Array<{ ln: number; col: number; tokens: Array<{ w0: number; w1: number }> }> = [];
      let ln = startLn;
      out.push(mkLine(ln++, 5, [
        T_IF,
        wPhoneRoulette, T_DOT, wIsVisibleInTree, T_LPAR, T_RPAR,
        T_AND, wEvent, T_DOT, wPressed, T_LPAR, wMouseClick, T_RPAR,
        T_AND, T_NOT, wIsRotating,
        T_AND, T_NOT, wDidClick,
        T_AND, T_NOT, wBtn1, T_DOT, wDisabled,
        T_COL,
      ]));
      for (let d = 1; d <= 9; d++) {
        out.push(mkLine(ln++, 9, [
          d === 1 ? T_IF : T_ELIF,
          ID(`button_0${d}_roulette`), T_DOT, wGetLocalMousePos, T_LPAR, T_RPAR,
          T_DOT, wLength, T_LPAR, T_RPAR, T_LT, wRadius, T_COL,
        ]));
        out.push(mkLine(ln++, 13, [wDidClick, T_EQ, wTrue]));
        out.push(mkLine(ln++, 13, [wClickPos, T_EQ, wGetViewport, T_LPAR, T_RPAR, T_DOT, wGetMousePos, T_LPAR, T_RPAR]));
        out.push(mkLine(ln++, 13, [wNumPressed, T_EQ, LIT_INT(d)]));
        out.push(mkLine(ln++, 13, [wCursorSprite, T_DOT, wPos, T_EQ, ID(`CURSOR_BUTTON_0${d}_POS`)]));
        out.push(mkLine(ln++, 13, [wSetCursorStatus, T_LPAR, T_RPAR]));
      }
      return out;
    };

    const newLines: Array<{ ln: number; col: number; tokens: Array<{ w0: number; w1: number }> }> = [];
    let currentFunc = '';
    let lineShift = 0;
    let injectedDial = 0;
    let patchedMoveDelta = 0;
    let patchedReleased = 0;
    let patchedBtnPressed = 0;
    let patchedBtnClickPos = 0;

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const shiftedLn = line.ln + lineShift;
      const toks = line.tokens.map((t) => ({ w0: t.w0, w1: t.w1 + lineShift }));

      if (toks.length >= 2 && (toks[0].w0 & 0x7F) === 60 && (toks[1].w0 & 0x7F) === 2) {
        currentFunc = newIds[toks[1].w0 >>> 8] || '';
      }

      // 1. Inside _input: inject direct rotary dial hit-test right after `is_dragging = event.is_pressed()`
      if (currentFunc === '_input' && toks.length === 7 && toks[0].w0 === wIsDragging && toks[1].w0 === T_EQ && toks[2].w0 === wEvent) {
        newLines.push({ ln: shiftedLn, col: line.col, tokens: toks });
        const inserted = makeDirectDialLines(shiftedLn + 1);
        newLines.push(...inserted);
        lineShift += inserted.length;
        injectedDial++;
        continue;
      }

      // 2. Inside _input: replace `move_delta = click_pos - event.position` with `move_delta = click_pos - get_viewport().get_mouse_position()`
      if (currentFunc === '_input' && toks.length === 7 && toks[0].w0 === wMoveDelta && toks[2].w0 === wClickPos && toks[4].w0 === wEvent && toks[6].w0 === wPos) {
        newLines.push(mkLine(shiftedLn, line.col, [
          wMoveDelta, T_EQ, wClickPos, T_MINUS,
          wGetViewport, T_LPAR, T_RPAR, T_DOT, wGetMousePos, T_LPAR, T_RPAR,
        ]));
        patchedMoveDelta++;
        continue;
      }

      // 3. Inside _input: replace `Input.is_action_just_released("mouse_click")` with `event.is_action_released("mouse_click")`
      if (currentFunc === '_input') {
        for (let k = 0; k < toks.length - 5; k++) {
          if (toks[k].w0 === wInput && toks[k + 1].w0 === T_DOT && toks[k + 2].w0 === wJustReleased && toks[k + 3].w0 === T_LPAR && toks[k + 4].w0 === wMouseClick && toks[k + 5].w0 === T_RPAR) {
            toks[k].w0 = wEvent;
            toks[k + 2].w0 = wReleased;
            patchedReleased++;
          }
        }
      }

      // 4. Inside _on_button_01..09_input_event: use event.is_action_pressed & get_viewport().get_mouse_position()
      if (/^_on_button_0[1-9]_input_event$/.test(currentFunc)) {
        for (let k = 0; k < toks.length - 5; k++) {
          if (toks[k].w0 === wInput && toks[k + 1].w0 === T_DOT && toks[k + 2].w0 === wJustPressed && toks[k + 3].w0 === T_LPAR && toks[k + 4].w0 === wMouseClick && toks[k + 5].w0 === T_RPAR) {
            toks[k].w0 = wEvent;
            toks[k + 2].w0 = wPressed;
            patchedBtnPressed++;
          }
        }
        if (toks.length === 5 && toks[0].w0 === wClickPos && toks[1].w0 === T_EQ && toks[2].w0 === wEvent && toks[4].w0 === wPos) {
          newLines.push(mkLine(shiftedLn, line.col, [
            wClickPos, T_EQ, wGetViewport, T_LPAR, T_RPAR, T_DOT, wGetMousePos, T_LPAR, T_RPAR,
          ]));
          patchedBtnClickPos++;
          continue;
        }
      }

      newLines.push({ ln: shiftedLn, col: line.col, tokens: toks });
    }

    if (injectedDial !== 1 || patchedMoveDelta !== 1 || patchedReleased !== 1 || patchedBtnPressed !== 9 || patchedBtnClickPos !== 9) {
      throw new Error(`Unexpected rotary patch counts: inj=${injectedDial} md=${patchedMoveDelta} rel=${patchedReleased} bp=${patchedBtnPressed} bc=${patchedBtnClickPos}`);
    }

    const idBufs = newIds.map((s) => {
      const b = Buffer.alloc(4 + s.length * 4);
      b.writeUInt32LE(s.length, 0);
      for (let j = 0; j < s.length; j++) {
        b.writeUInt32LE((s.charCodeAt(j) ^ 0xb6b6b6b6) >>> 0, 4 + j * 4);
      }
      return b;
    });

    let tokIdx = prefixTokens.length;
    const newLineEntries = Buffer.alloc(newLines.length * 8);
    const newColEntries = Buffer.alloc(newLines.length * 8);
    const flatTokens: Array<{ w0: number; w1: number }> = [...prefixTokens];
    for (let i = 0; i < newLines.length; i++) {
      newLineEntries.writeUInt32LE(tokIdx, i * 8);
      newLineEntries.writeUInt32LE(newLines[i].ln, i * 8 + 4);
      newColEntries.writeUInt32LE(tokIdx, i * 8);
      newColEntries.writeUInt32LE(newLines[i].col, i * 8 + 4);
      for (const t of newLines[i].tokens) {
        flatTokens.push(t);
        tokIdx++;
      }
    }

    const tokBuf = Buffer.alloc(flatTokens.length * 8);
    for (let i = 0; i < flatTokens.length; i++) {
      tokBuf.writeUInt32LE(flatTokens[i].w0 >>> 0, i * 8);
      tokBuf.writeUInt32LE(flatTokens[i].w1 >>> 0, i * 8 + 4);
    }

    const rawHdr = Buffer.alloc(20);
    rawHdr.writeUInt32LE(newIds.length, 0);
    rawHdr.writeUInt32LE(constCount, 4);
    rawHdr.writeUInt32LE(newLines.length, 8);
    rawHdr.writeUInt32LE(colCount, 12);
    rawHdr.writeUInt32LE(flatTokens.length, 16);

    const patchedRaw = Buffer.concat([rawHdr, ...idBufs, constsBuf, newLineEntries, newColEntries, tokBuf]);

    // Pure single-frame Zstd compression (no skippable frames!)
    const compressed = zlib.zstdCompressSync(patchedRaw, {
      params: { [zlib.constants.ZSTD_c_compressionLevel]: 15 },
    });
    const out = Buffer.alloc(12 + compressed.length);
    out.write('GDSC', 0, 4, 'ascii');
    out.writeUInt32LE(100, 4);
    out.writeUInt32LE(patchedRaw.length, 8);
    compressed.copy(out, 12);

    if (out.length > slice.length) {
      throw new Error(`Patched GDSC (${out.length}) exceeds original slot (${slice.length})`);
    }
    const verify = zlib.zstdDecompressSync(out.subarray(12));
    if (!verify.equals(patchedRaw)) {
      throw new Error('Patched GDSC round-trip verification failed');
    }
    return out;
  }

  function patchTnmnPckPart1And20(rawPart1: Buffer, rawPart20: Buffer): { part1: Buffer; part20: Buffer } {
    const part1 = Buffer.from(rawPart1);
    const part20 = Buffer.from(rawPart20);

    if (part1.toString('ascii', 0, 4) !== 'GDPC') {
      throw new Error('Invalid GDPC header in pck.part1');
    }
    const fileBase = Number(part1.readBigUInt64LE(24));
    const fileCount = part1.readUInt32LE(96);
    const CHUNK_SIZE = 20546713;
    const targetPaths = new Set(['Scripts/Office.gdc', 'Scripts/Office_Nightmare.gdc']);
    let patchedCount = 0;

    let o = 100;
    for (let i = 0; i < fileCount; i++) {
      const plen = part1.readUInt32LE(o); o += 4;
      const p = part1.toString('utf8', o, o + plen).replace(/\0+$/, ''); o += plen;
      const foff = Number(part1.readBigUInt64LE(o)); o += 8;
      const fszPos = o;
      const fsz = Number(part1.readBigUInt64LE(o)); o += 8;
      o += 20; // 16-byte md5 + 4-byte flags

      if (targetPaths.has(p)) {
        const abs = fileBase + foff;
        const partIdx = Math.floor(abs / CHUNK_SIZE) + 1;
        const localOff = abs % CHUNK_SIZE;
        if (partIdx !== 20 || localOff + fsz > part20.length) {
          throw new Error(`Unexpected PCK location for ${p}: part=${partIdx}, off=${localOff}`);
        }
        const patchedGdsc = patchGdscRotaryDial(part20.subarray(localOff, localOff + fsz));
        patchedGdsc.copy(part20, localOff);
        // Zero trailing unused bytes in the original slot for cleanliness
        if (patchedGdsc.length < fsz) {
          part20.fill(0, localOff + patchedGdsc.length, localOff + fsz);
        }
        // Update exact file size in pck.part1 file table so Godot reads exact single-frame Zstd bytes!
        part1.writeBigUInt64LE(BigInt(patchedGdsc.length), fszPos);
        patchedCount++;
      }
    }

    if (patchedCount !== 2) {
      throw new Error(`Expected to patch 2 scripts in PCK, patched ${patchedCount}`);
    }
    return { part1, part20 };
  }

  // Lightweight silent diagnostic log endpoint for TNMN startup stages (memory ring buffer only)
  const tnmnDiagLog: Array<{ ts: string; v?: number; stage?: string; detail?: string; ua?: string; pv?: number }> = [];
  app.post('/api/tnmn-diag', (req: Request, res: Response) => {
    try {
      const rawText = Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : typeof req.body === 'string'
        ? req.body
        : '';
      const parsed = rawText
        ? JSON.parse(rawText)
        : (req.body && typeof req.body === 'object' ? req.body : {});
      tnmnDiagLog.push({
        ts: new Date().toISOString(),
        v: Number(parsed.v) || 0,
        stage: String(parsed.stage || '').slice(0, 64),
        detail: String(parsed.detail || '').slice(0, 200),
        ua: String(parsed.ua || '').slice(0, 140),
        pv: Number(parsed.pv) || 0,
      });
      if (tnmnDiagLog.length > 60) tnmnDiagLog.shift();
    } catch {
      // ignore malformed payload
    }
    res.status(204).end();
  });
  app.get('/api/tnmn-diag', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(tnmnDiagLog);
  });

  // Lightweight silent diagnostic ring buffer for universal game runtime errors (zero UI)
  const gameDiagLog: Array<{ ts: string; v?: number; game?: string; kind?: string; msg?: string; src?: string; ua?: string }> = [];
  app.post('/api/game-diag', (req: Request, res: Response) => {
    try {
      const rawText = Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : typeof req.body === 'string'
        ? req.body
        : '';
      const parsed = rawText
        ? JSON.parse(rawText)
        : (req.body && typeof req.body === 'object' ? req.body : {});
      gameDiagLog.push({
        ts: new Date().toISOString(),
        v: Number(parsed.v) || 0,
        game: String(parsed.game || '').slice(0, 120),
        kind: String(parsed.kind || '').slice(0, 32),
        msg: String(parsed.msg || '').slice(0, 240),
        src: String(parsed.src || '').slice(0, 200),
        ua: String(parsed.ua || '').slice(0, 140),
      });
      if (gameDiagLog.length > 60) gameDiagLog.shift();
    } catch {
      // ignore malformed payload
    }
    res.status(204).end();
  });
  app.get('/api/game-diag', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(gameDiagLog);
  });

  // Same-origin streaming asset server for Gladihoppers (merges split .part1/.part2 files on the fly
  // with zero school-CDN blocks and neutralizes the debugger loop in Gladihoppers.wasm.framework.unityweb)
  let cachedGladihoppersFrameworkJs: string | null = null;
  const GLADIHOPPERS_SPLIT_FILES: Record<string, { parts: number; contentType: string; totalBytes: number; etag: string }> = {
    'Gladihoppers.data.unityweb': {
      parts: 2,
      contentType: 'application/octet-stream',
      totalBytes: 19922944 + 4817052,
      etag: '"gladihoppers-data-v1"',
    },
    'Gladihoppers.wasm.code.unityweb': {
      parts: 2,
      contentType: 'application/wasm',
      totalBytes: 19922944 + 2697545,
      etag: '"gladihoppers-wasm-v1"',
    },
  };

  async function fetchGladihoppersUpstream(relPath: string): Promise<globalThis.Response> {
    const cleanRel = relPath.replace(/^\/+/, '');
    const urls = [
      `https://cdn.jsdelivr.net/gh/bubbls/UGS-Assets@main/gladihoppper/${cleanRel}`,
      `https://raw.githubusercontent.com/bubbls/UGS-Assets/main/gladihoppper/${cleanRel}`,
    ];
    let lastStatus = 502;
    for (const url of urls) {
      try {
        const resp = await fetch(url, {
          headers: { 'User-Agent': 'Vela-Workspace/1.0' },
          signal: AbortSignal.timeout(45000),
        });
        if (resp.ok) return resp;
        lastStatus = resp.status;
      } catch {
        // Try next mirror
      }
    }
    throw new Error(`Gladihoppers upstream ${cleanRel} failed (HTTP ${lastStatus})`);
  }

  app.all('/api/gladihoppers/Build/:filename', async (req: Request, res: Response) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).end();
      return;
    }
    const filename = req.params.filename || '';
    if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.includes('..')) {
      res.status(400).end();
      return;
    }

    if (filename === 'Gladihoppers.json') {
      const manifest = JSON.stringify({
        companyName: 'Dreamon Studios',
        productName: 'Gladihoppers',
        productVersion: '3.0.1',
        dataUrl: 'Gladihoppers.data.unityweb',
        wasmCodeUrl: 'Gladihoppers.wasm.code.unityweb',
        wasmFrameworkUrl: 'Gladihoppers.wasm.framework.unityweb',
        graphicsAPI: ['WebGL 2.0', 'WebGL 1.0'],
        webglContextAttributes: { preserveDrawingBuffer: false },
        splashScreenStyle: 'Dark',
        backgroundColor: '#141218',
        cacheControl: { default: 'no-store' },
        developmentBuild: false,
        multithreading: false,
        unityVersion: '2019.3.13f1',
      });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('ETag', '"gladihoppers-json-v2"');
      if (req.method === 'HEAD') {
        res.setHeader('Content-Length', String(Buffer.byteLength(manifest, 'utf-8')));
        res.status(200).end();
        return;
      }
      res.send(manifest);
      return;
    }

    if (filename === 'Gladihoppers.wasm.framework.unityweb') {
      try {
        if (!cachedGladihoppersFrameworkJs) {
          const upstream = await fetchGladihoppersUpstream('Build/Gladihoppers.wasm.framework.unityweb');
          const rawJs = await upstream.text();
          // Neutralize the anti-devtools infinite debugger trap in _JS_PokiSDK_preInit
          cachedGladihoppersFrameworkJs = rawJs.replace(
            /function _JS_PokiSDK_preInit\(\)\{[^}]*\}/,
            'function _JS_PokiSDK_preInit(){}'
          );
        }
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('ETag', '"gladihoppers-fw-v2"');
        if (req.method === 'HEAD') {
          res.setHeader('Content-Length', String(Buffer.byteLength(cachedGladihoppersFrameworkJs, 'utf-8')));
          res.status(200).end();
          return;
        }
        res.send(cachedGladihoppersFrameworkJs);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Framework fetch failed' });
      }
      return;
    }

    const splitSpec = GLADIHOPPERS_SPLIT_FILES[filename];
    if (splitSpec) {
      res.setHeader('Content-Type', splitSpec.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('ETag', splitSpec.etag);
      res.setHeader('Content-Length', String(splitSpec.totalBytes));
      if (req.method === 'HEAD') {
        res.status(200).end();
        return;
      }
      try {
        // Kick off all part downloads in parallel so part2 is already buffered while part1 streams
        const partResponsesPromise = Promise.all(
          Array.from({ length: splitSpec.parts }, (_v, idx) =>
            fetchGladihoppersUpstream(`Build/${filename}.part${idx + 1}`)
          )
        );
        const partResponses = await partResponsesPromise;
        for (const upstream of partResponses) {
          if (!upstream.body) {
            const buf = Buffer.from(await upstream.arrayBuffer());
            if (!res.writableEnded) res.write(buf);
            continue;
          }
          const reader = upstream.body.getReader();
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (res.writableEnded || req.destroyed) {
                try { await reader.cancel(); } catch {}
                return;
              }
              if (value && value.byteLength > 0) {
                const ok = res.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
                if (!ok) {
                  await new Promise<void>((resolve) => res.once('drain', resolve));
                }
              }
            }
          } finally {
            try { reader.releaseLock(); } catch {}
          }
        }
        if (!res.writableEnded) res.end();
      } catch (err) {
        if (!res.headersSent) {
          res.status(502).json({ error: err instanceof Error ? err.message : 'Asset stream failed' });
        } else if (!res.writableEnded) {
          res.end();
        }
      }
      return;
    }

    res.status(404).end();
  });

  // Same-origin streaming asset proxy for A Dance of Fire and Ice (https://colorclubsports.com/api/res/64/*)
  // Strictly sandboxed to colorclubsports.com/api/res/64/ with zero path escape, exact MIME types for
  // WebAssembly streaming and raw gzip split parts, and backpressure-aware streaming.
  const ADOFAI_UPSTREAM_BASE = 'https://colorclubsports.com/api/res/64/';

  function inferAdofaiContentType(pathname: string, upstreamCt: string | null): string {
    const lower = pathname.toLowerCase();
    if (lower.endsWith('.wasm')) return 'application/wasm';
    if (lower.endsWith('.js')) return 'application/javascript; charset=utf-8';
    if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
    if (/\.part\d+$/.test(lower) || lower.endsWith('.data')) return 'application/octet-stream';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.ogg')) return 'audio/ogg';
    if (lower.endsWith('.mp3')) return 'audio/mpeg';
    if (lower.endsWith('.wav')) return 'audio/wav';
    if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
    if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
    return upstreamCt || 'application/octet-stream';
  }

  app.all(/^\/api\/adofai\/(.+)$/, async (req: Request, res: Response) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).end();
      return;
    }

    const rawRel = req.params[0] || '';
    if (!rawRel || rawRel.startsWith('/') || rawRel.includes('\\') || rawRel.includes('\0')) {
      res.status(400).end();
      return;
    }

    let decodedRel = rawRel;
    try {
      decodedRel = decodeURIComponent(rawRel);
    } catch {
      res.status(400).end();
      return;
    }

    if (decodedRel.includes('..') || decodedRel.includes('\\') || decodedRel.includes('\0')) {
      res.status(400).end();
      return;
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(rawRel, ADOFAI_UPSTREAM_BASE);
    } catch {
      res.status(400).end();
      return;
    }

    if (
      targetUrl.origin !== 'https://colorclubsports.com' ||
      !targetUrl.pathname.startsWith('/api/res/64/')
    ) {
      res.status(403).end();
      return;
    }

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 300000);
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    req.on('close', onClose);

    try {
      const fwdHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      };
      if (typeof req.headers.range === 'string') fwdHeaders['Range'] = req.headers.range;
      if (typeof req.headers['if-none-match'] === 'string') fwdHeaders['If-None-Match'] = req.headers['if-none-match'];
      if (typeof req.headers['if-modified-since'] === 'string') fwdHeaders['If-Modified-Since'] = req.headers['if-modified-since'];

      const upstream = await fetch(targetUrl.toString(), {
        method: req.method,
        headers: fwdHeaders,
        signal: abortController.signal,
      });

      if (upstream.status === 304) {
        res.status(304).end();
        return;
      }

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).end();
        return;
      }

      const ct = inferAdofaiContentType(targetUrl.pathname, upstream.headers.get('content-type'));
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=86400');

      const passthroughHeaders = ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];
      for (const h of passthroughHeaders) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }

      res.status(upstream.status);
      if (req.method === 'HEAD' || !upstream.body) {
        if (req.method !== 'HEAD' && !upstream.body) {
          const buf = Buffer.from(await upstream.arrayBuffer());
          res.end(buf);
        } else {
          res.end();
        }
        return;
      }

      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (res.writableEnded || req.destroyed) {
            try { await reader.cancel(); } catch {}
            return;
          }
          if (value && value.byteLength > 0) {
            const ok = res.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
            if (!ok) {
              await new Promise<void>((resolve) => res.once('drain', resolve));
            }
          }
        }
      } finally {
        try { reader.releaseLock(); } catch {}
      }
      if (!res.writableEnded) res.end();
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'ADOFAI asset stream failed' });
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      clearTimeout(timeoutId);
      req.off('close', onClose);
    }
  });

  app.get('/api/tnmn-asset/:filename', async (req: Request, res: Response) => {
    const filename = req.params.filename || '';
    if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.includes('..')) {
      res.status(400).end();
      return;
    }

    const encodedName = encodeURIComponent(filename);
    const candidates = [
      `https://cdn.jsdelivr.net/gh/giorgirick2-gif/game-webports-onawebsite@main/thats-not-my-neighbor/${encodedName}`,
      `https://raw.githubusercontent.com/giorgirick2-gif/game-webports-onawebsite/main/thats-not-my-neighbor/${encodedName}`,
    ];

    // Special patched engine JS with virtual chunked MEMFS support (cached in memory)
    if (filename === 'thats-not-my-neighbor.js') {
      if (cachedPatchedTnmnEngineJs) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.send(cachedPatchedTnmnEngineJs);
        return;
      }
      for (const upstreamUrl of candidates) {
        try {
          const upstream = await fetch(upstreamUrl, {
            headers: { 'User-Agent': 'Vela-Workspace/1.0' },
            signal: AbortSignal.timeout(15000),
          });
          if (!upstream.ok) continue;
          const rawJs = await upstream.text();
          cachedPatchedTnmnEngineJs = patchTnmnEngineJs(rawJs);
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          res.send(cachedPatchedTnmnEngineJs);
          return;
        } catch {
          // Try next mirror
        }
      }
      res.status(502).end();
      return;
    }

    // Special patched pck.part1 & pck.part20 (synchronized pure single-frame Zstd + direct rotary phone hit-test)
    if (filename === 'thats-not-my-neighbor.pck.part1' || filename === 'thats-not-my-neighbor.pck.part20') {
      try {
        if (!cachedPatchedTnmnPck) {
          if (!pendingPatchedTnmnPck) {
            pendingPatchedTnmnPck = (async () => {
              const fetchPart = async (partFile: string): Promise<Buffer> => {
                const enc = encodeURIComponent(partFile);
                const urls = [
                  `https://cdn.jsdelivr.net/gh/giorgirick2-gif/game-webports-onawebsite@main/thats-not-my-neighbor/${enc}`,
                  `https://raw.githubusercontent.com/giorgirick2-gif/game-webports-onawebsite/main/thats-not-my-neighbor/${enc}`,
                ];
                let lastErr: unknown = new Error(`No upstream mirror succeeded for ${partFile}`);
                for (const u of urls) {
                  try {
                    const up = await fetch(u, {
                      headers: { 'User-Agent': 'Vela-Workspace/1.0' },
                      signal: AbortSignal.timeout(45000),
                    });
                    if (!up.ok) continue;
                    return Buffer.from(await up.arrayBuffer());
                  } catch (e) {
                    lastErr = e;
                  }
                }
                throw lastErr;
              };
              const [rawPart1, rawPart20] = await Promise.all([
                fetchPart('thats-not-my-neighbor.pck.part1'),
                fetchPart('thats-not-my-neighbor.pck.part20'),
              ]);
              return patchTnmnPckPart1And20(rawPart1, rawPart20);
            })().finally(() => {
              pendingPatchedTnmnPck = null;
            });
          }
          cachedPatchedTnmnPck = await pendingPatchedTnmnPck;
        }
        const payloadBuf =
          filename === 'thats-not-my-neighbor.pck.part1'
            ? cachedPatchedTnmnPck.part1
            : cachedPatchedTnmnPck.part20;
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Content-Length', String(payloadBuf.length));
        res.send(payloadBuf);
        return;
      } catch (err) {
        console.error('[TNMN] Failed to patch pck part1/part20:', err);
        res.status(502).end();
        return;
      }
    }

    for (const upstreamUrl of candidates) {
      const ac = new AbortController();
      const connectTimer = setTimeout(() => ac.abort(), 15000);
      try {
        const upstream = await fetch(upstreamUrl, {
          headers: { 'User-Agent': 'Vela-Workspace/1.0' },
          signal: ac.signal,
        });
        clearTimeout(connectTimer);
        if (!upstream.ok || !upstream.body) continue;

        res.setHeader('Content-Type', mimeTypeFromFilename(filename));
        res.setHeader('Cache-Control', 'public, max-age=86400');
        const contentEncoding = upstream.headers.get('content-encoding');
        const contentLen = upstream.headers.get('content-length');
        if (!contentEncoding && contentLen && /^\d+$/.test(contentLen)) {
          res.setHeader('Content-Length', contentLen);
        }

        const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream);
        res.on('close', () => {
          if (!res.writableEnded) {
            nodeStream.destroy();
          }
        });
        nodeStream.on('error', () => {
          if (!res.headersSent) {
            res.status(502).end();
          } else {
            res.end();
          }
        });
        nodeStream.pipe(res);
        return;
      } catch {
        clearTimeout(connectTimer);
        // Try next mirror
      }
    }

    if (!res.headersSent) {
      res.status(502).end();
    }
  });

  // 5. Serve game cover artwork from gn-math/covers
  app.get('/api/game-cover', async (req: Request, res: Response) => {
    const file = typeof req.query.file === 'string' ? req.query.file.trim() : '';
    if (!isSafeRelativeAssetPath(file)) {
      res.status(400).end();
      return;
    }

    const encodedSegments = file
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    for (const base of GN_COVER_BASES) {
      try {
        const upstream = await fetch(`${base}${encodedSegments}`, {
          headers: { 'User-Agent': 'Vela-Workspace/1.0' },
          signal: AbortSignal.timeout(10000),
        });
        if (!upstream.ok) continue;

        const arrayBuf = await upstream.arrayBuffer();
        const contentType = upstream.headers.get('content-type') || mimeTypeFromFilename(file);
        res.setHeader(
          'Content-Type',
          contentType.startsWith('image/') ? contentType : mimeTypeFromFilename(file)
        );
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(Buffer.from(arrayBuf));
        return;
      } catch {
        // Try next mirror
      }
    }

    res.status(404).end();
  });

  // 6. Path-based Web Proxy Engine (/p/<base64urlOrigin>/<path>?<query>)
  app.all(['/p/:encodedOrigin', '/p/:encodedOrigin/*'], async (req: Request, res: Response) => {
    const encodedOrigin = req.params.encodedOrigin || '';
    let origin = '';
    try {
      origin = decodeBase64Url(encodedOrigin);
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
        res.status(400).send('Invalid proxy origin');
        return;
      }
      origin = parsedOrigin.origin;
    } catch {
      res.status(400).send('Invalid proxy origin encoding');
      return;
    }

    const prefix = `/p/${encodedOrigin}`;
    let remainder = req.originalUrl.slice(prefix.length);
    if (!remainder || remainder.startsWith('?')) {
      remainder = `/${remainder}`;
    }
    const targetUrl = `${origin}${remainder}`;
    await handleProxyRequest(req, res, targetUrl);
  });

  // 7. Legacy /api/proxy route
  app.all('/api/proxy', async (req: Request, res: Response) => {
    let rawTarget = '';
    if (typeof req.query.u === 'string' && req.query.u.trim()) {
      try {
        rawTarget = decodeBase64Url(req.query.u.trim());
      } catch {
        res.status(400).send('Invalid encoded target URL');
        return;
      }
    } else if (typeof req.query.url === 'string' && req.query.url.trim()) {
      rawTarget = req.query.url.trim();
    }

    if (!rawTarget) {
      res.status(400).send('Missing target URL');
      return;
    }

    const selfHosts = getSelfHostnames(req);
    if (req.method === 'GET') {
      try {
        await validateExternalUrl(rawTarget, selfHosts);
        res.redirect(302, buildPathProxyUrl(rawTarget));
        return;
      } catch {
        // Fall through to handleProxyRequest error page
      }
    }

    await handleProxyRequest(req, res, rawTarget);
  });

  // 8. Referer-aware fallback for root-relative assets/APIs requested by proxied SPAs (including /assets/* for Discord/Vite sites)
  app.use(async (req: Request, res: Response, next: NextFunction) => {
    const referer = req.headers.referer;
    if (!referer || req.path === '/' || req.path === '/index.html') {
      next();
      return;
    }
    if (
      req.path === '/vela-sw.js' ||
      req.path.startsWith('/api/') ||
      req.path.startsWith('/p/') ||
      req.path.startsWith('/__vela__/') ||
      req.path.startsWith('/vs/') ||
      req.path.startsWith('/src/') ||
      req.path.startsWith('/@vite/') ||
      req.path === '/@react-refresh' ||
      req.path.startsWith('/@fs/') ||
      req.path.startsWith('/@id/') ||
      req.path.startsWith('/node_modules/')
    ) {
      next();
      return;
    }

    const selfHosts = getSelfHostnames(req);
    const refOrigin = extractRefererTargetOrigin(req, selfHosts);
    if (!refOrigin) {
      next();
      return;
    }

    const targetUrl = `${refOrigin}${req.originalUrl}`;
    await handleProxyRequest(req, res, targetUrl);
  });

  // Ensure unknown /api/* paths return clean 404 instead of falling through to SPA index.html (200 OK)
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  if (IS_PROD) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });

  // 9. Real-time Chat WebSocket (/api/ws-chat) + Secure WebSocket Proxy Tunnel
  server.on('upgrade', async (req, socket, head) => {
    if (liveChat.handleUpgrade(req, socket, head)) {
      return;
    }
    const rawUrl = req.url || '';
    if (!rawUrl.startsWith('/api/ws-proxy')) {
      return;
    }

    try {
      const parsedReqUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
      const encodedTarget = parsedReqUrl.searchParams.get('t') || '';
      const encodedOrigin = parsedReqUrl.searchParams.get('o') || '';
      if (!encodedTarget) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const targetWsUrl = decodeBase64Url(encodedTarget);
      const parsedTarget = new URL(targetWsUrl);
      if (parsedTarget.protocol !== 'ws:' && parsedTarget.protocol !== 'wss:') {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const httpEquiv = `${parsedTarget.protocol === 'wss:' ? 'https:' : 'http:'}//${parsedTarget.host}${parsedTarget.pathname}${parsedTarget.search}`;
      const selfHosts = new Set<string>();
      const addHost = (raw: string | undefined) => {
        if (!raw) return;
        for (const p of raw.split(',')) {
          const c = p.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
          if (c) selfHosts.add(c);
        }
      };
      addHost(typeof req.headers.host === 'string' ? req.headers.host : undefined);
      addHost(typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : undefined);
      if (process.env.APP_URL) {
        try {
          selfHosts.add(new URL(process.env.APP_URL).hostname.toLowerCase());
        } catch {
          // Ignore malformed APP_URL
        }
      }

      const validatedHttp = await validateExternalUrl(httpEquiv, selfHosts);

      let upstreamOrigin = validatedHttp.origin;
      if (encodedOrigin) {
        try {
          const decodedOrig = new URL(decodeBase64Url(encodedOrigin));
          if (
            (decodedOrig.protocol === 'http:' || decodedOrig.protocol === 'https:') &&
            !selfHosts.has(decodedOrig.hostname.toLowerCase())
          ) {
            upstreamOrigin = decodedOrig.origin;
          }
        } catch {
          // Use validated origin
        }
      }

      const upstreamHeaders: Record<string, string> = {
        Origin: upstreamOrigin,
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      };

      const parsedCookies = parseCookieHeader(req.headers.cookie);
      const querySid = parsedReqUrl.searchParams.get('sid') || '';
      const sid = parsedCookies['vela_px_sid'] || (querySid && /^[a-f0-9]{16,64}$/i.test(querySid) ? querySid : '');
      if (sid && cookieSessions.has(sid)) {
        const cookieStr = buildCookieHeaderForTarget(cookieSessions.get(sid)!, validatedHttp);
        if (cookieStr) {
          upstreamHeaders['Cookie'] = cookieStr;
        }
      }

      const protoHeader = req.headers['sec-websocket-protocol'];
      const protocols =
        typeof protoHeader === 'string'
          ? protoHeader
              .split(',')
              .map((p) => p.trim())
              .filter(Boolean)
          : undefined;

      wss.handleUpgrade(req, socket, head, (clientWs) => {
        try {
          if ('setNoDelay' in socket && typeof socket.setNoDelay === 'function') {
            socket.setNoDelay(true);
          }
        } catch {
          // Ignore TCP_NODELAY unsupported socket
        }

        const upstreamWs = new WebSocket(targetWsUrl, protocols, {
          headers: upstreamHeaders,
          maxPayload: 8 * 1024 * 1024,
          handshakeTimeout: 12000,
          perMessageDeflate: false,
        });

        const pendingMessages: Array<{ data: WebSocket.RawData; isBinary: boolean }> = [];
        let keepaliveTimer: ReturnType<typeof setInterval> | null = null;

        const clearKeepalive = () => {
          if (keepaliveTimer) {
            clearInterval(keepaliveTimer);
            keepaliveTimer = null;
          }
        };

        const safeClose = (ws: WebSocket, code?: number, reason?: Buffer) => {
          clearKeepalive();
          if (ws.readyState === WebSocket.CLOSING || ws.readyState === WebSocket.CLOSED) return;
          const validCode =
            typeof code === 'number' &&
            code >= 1000 &&
            code <= 4999 &&
            code !== 1005 &&
            code !== 1006 &&
            code !== 1015
              ? code
              : 1000;
          try {
            ws.close(validCode, reason ? reason.toString('utf-8').slice(0, 120) : '');
          } catch {
            ws.terminate();
          }
        };

        upstreamWs.on('open', () => {
          try {
            const rawSock = (upstreamWs as unknown as { _socket?: net.Socket })._socket;
            rawSock?.setNoDelay?.(true);
          } catch {
            // Ignore
          }
          for (const item of pendingMessages) {
            if (upstreamWs.readyState === WebSocket.OPEN) {
              upstreamWs.send(item.data, { binary: item.isBinary });
            }
          }
          pendingMessages.length = 0;

          keepaliveTimer = setInterval(() => {
            if (clientWs.readyState === WebSocket.OPEN) {
              try { clientWs.ping(); } catch { /* ignore */ }
            }
            if (upstreamWs.readyState === WebSocket.OPEN) {
              try { upstreamWs.ping(); } catch { /* ignore */ }
            }
          }, 25000);
        });

        upstreamWs.on('message', (data, isBinary) => {
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(data, { binary: isBinary });
          }
        });

        clientWs.on('message', (data, isBinary) => {
          if (upstreamWs.readyState === WebSocket.OPEN) {
            upstreamWs.send(data, { binary: isBinary });
          } else if (upstreamWs.readyState === WebSocket.CONNECTING && pendingMessages.length < 64) {
            pendingMessages.push({ data, isBinary });
          }
        });

        upstreamWs.on('close', (code, reason) => safeClose(clientWs, code, reason));
        clientWs.on('close', (code, reason) => safeClose(upstreamWs, code, reason));
        upstreamWs.on('error', () => safeClose(clientWs, 1011));
        clientWs.on('error', () => safeClose(upstreamWs, 1011));
      });
    } catch {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Vela server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
