import type { Express, Request, Response } from 'express';

const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const RANGE_HEADER_RE = /^bytes=\d+-\d*$/;

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const ANDROID_VR_UA =
  'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';

const WEB_CONTEXT = {
  client: {
    clientName: 'WEB',
    clientVersion: '2.20250301.00.00',
    hl: 'en',
    gl: 'US',
  },
};

const ANDROID_VR_CONTEXT = {
  client: {
    clientName: 'ANDROID_VR',
    clientVersion: '1.60.19',
    deviceMake: 'Oculus',
    deviceModel: 'Quest 3',
    osName: 'Android',
    osVersion: '12L',
    hl: 'en',
    gl: 'US',
  },
};

export interface YtVideoItem {
  id: string;
  title: string;
  channel: string;
  views: string;
  published: string;
  duration: string;
}

interface YtVideoDetail {
  id: string;
  title: string;
  channel: string;
  subscribers: string;
  views: string;
  date: string;
  description: string;
  related: YtVideoItem[];
}

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const homeCache = new Map<string, CacheEntry<YtVideoItem[]>>();
const searchCache = new Map<string, CacheEntry<YtVideoItem[]>>();
const detailCache = new Map<string, CacheEntry<YtVideoDetail>>();
const streamCache = new Map<string, CacheEntry<{ url: string; contentType: string } | null>>();

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): T | undefined {
  const hit = map.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expiresAt) {
    map.delete(key);
    return undefined;
  }
  return hit.data;
}

function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, data: T, ttlMs: number): void {
  if (map.size > 180) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractText(node: unknown): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node !== 'object') return '';
  const obj = node as Record<string, unknown>;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (typeof obj.content === 'string') return obj.content;
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string' ? (r as Record<string, unknown>).text : ''))
      .join('');
  }
  return '';
}

function findAllByKey(root: unknown, key: string, out: Record<string, unknown>[] = [], depth = 0): Record<string, unknown>[] {
  if (!root || typeof root !== 'object' || depth > 24) return out;
  if (Array.isArray(root)) {
    for (const item of root) findAllByKey(item, key, out, depth + 1);
    return out;
  }
  const obj = root as Record<string, unknown>;
  if (key in obj && obj[key] && typeof obj[key] === 'object') {
    out.push(obj[key] as Record<string, unknown>);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      findAllByKey(val, key, out, depth + 1);
    }
  }
  return out;
}

function parseStandardVideoNode(node: Record<string, unknown>): YtVideoItem | null {
  const id = typeof node.videoId === 'string' ? node.videoId.trim() : '';
  if (!YT_ID_RE.test(id)) return null;
  const title = extractText(node.title).trim();
  if (!title) return null;
  const channel = (
    extractText(node.ownerText) ||
    extractText(node.longBylineText) ||
    extractText(node.shortBylineText)
  ).trim();
  const views = (
    extractText(node.shortViewCountText) ||
    extractText(node.viewCountText)
  ).trim();
  const published = extractText(node.publishedTimeText).trim();
  const duration = extractText(node.lengthText).trim();
  return { id, title, channel, views, published, duration };
}

function parseLockupNode(node: Record<string, unknown>): YtVideoItem | null {
  let id = typeof node.contentId === 'string' ? node.contentId.trim() : '';
  if (!YT_ID_RE.test(id)) {
    const sourcesList = findAllByKey(node.contentImage, 'sources');
    for (const s of sourcesList) {
      const items = Array.isArray(s) ? s : Object.values(s);
      for (const item of items) {
        if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).url === 'string') {
          const m = ((item as Record<string, unknown>).url as string).match(/\/vi\/([a-zA-Z0-9_-]{11})\//);
          if (m) {
            id = m[1];
            break;
          }
        }
      }
      if (YT_ID_RE.test(id)) break;
    }
  }
  if (!YT_ID_RE.test(id)) {
    const badges = findAllByKey(node.contentImage, 'thumbnailBadgeViewModel');
    for (const b of badges) {
      if (typeof b.animationActivationTargetId === 'string' && YT_ID_RE.test(b.animationActivationTargetId)) {
        id = b.animationActivationTargetId;
        break;
      }
    }
  }
  if (!YT_ID_RE.test(id)) return null;

  const metaRoot = (node.metadata as Record<string, unknown> | undefined)?.lockupMetadataViewModel as
    | Record<string, unknown>
    | undefined;
  const title = extractText(metaRoot?.title).trim();
  if (!title) return null;

  let channel = '';
  let views = '';
  let published = '';
  const rows = (
    (metaRoot?.metadata as Record<string, unknown> | undefined)?.contentMetadataViewModel as
      | Record<string, unknown>
      | undefined
  )?.metadataRows;
  if (Array.isArray(rows)) {
    const flatParts: string[] = [];
    for (const row of rows) {
      const parts = (row as Record<string, unknown>)?.metadataParts;
      if (Array.isArray(parts)) {
        for (const part of parts) {
          const txt = extractText((part as Record<string, unknown>)?.text).trim();
          if (txt) flatParts.push(txt);
        }
      }
    }
    if (flatParts.length > 0) channel = flatParts[0];
    if (flatParts.length > 1) views = flatParts[1];
    if (flatParts.length > 2) published = flatParts[2];
  }

  let duration = '';
  const badges = findAllByKey(node.contentImage, 'thumbnailBadgeViewModel');
  for (const b of badges) {
    if (typeof b.text === 'string' && /^[\d:]+$/.test(b.text.trim())) {
      duration = b.text.trim();
      break;
    }
  }

  return { id, title, channel, views, published, duration };
}

function dedupeVideos(items: YtVideoItem[], limit = 36): YtVideoItem[] {
  const seen = new Set<string>();
  const out: YtVideoItem[] = [];
  for (const v of items) {
    if (!YT_ID_RE.test(v.id) || seen.has(v.id)) continue;
    seen.add(v.id);
    out.push(v);
    if (out.length >= limit) break;
  }
  return out;
}

export function extractYoutubeVideoId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (YT_ID_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
      return YT_ID_RE.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'www.youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v') || '';
      if (YT_ID_RE.test(vParam)) return vParam;
      const m = parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})(?:[/?#]|$)/);
      if (m) return m[1];
    }
  } catch {
    // Not a URL
  }
  return null;
}

const YOUTUBE_PAGE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const YOUTUBE_ASSET_PREFIXES = [
  '/youtubei/',
  '/s/',
  '/yts/',
  '/api/',
  '/generate_204',
  '/ptracking',
  '/pcs/',
  '/pagead/',
  '/sw.js',
  '/manifest',
  '/s/desktop/',
  '/s/player/',
  '/favicon',
  '/oembed',
  '/get_video_info',
];

export function resolveYoutubeInterceptRedirect(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();

    // If Google /sorry bot-check page is trying to return to YouTube, bypass it straight to /api/yt
    if ((host === 'www.google.com' || host === 'google.com') && parsed.pathname.startsWith('/sorry')) {
      const cont = parsed.searchParams.get('continue') || '';
      if (cont) {
        const redirected = resolveYoutubeInterceptRedirect(cont);
        if (redirected) return redirected;
      }
      return null;
    }

    if (!YOUTUBE_PAGE_HOSTS.has(host)) return null;
    if (parsed.searchParams.get('raw_proxy') === '1') return null;

    const pathLower = parsed.pathname.toLowerCase();
    if (YOUTUBE_ASSET_PREFIXES.some((p) => pathLower.startsWith(p))) return null;
    if (/\.(?:js|css|json|xml|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|map|mp4|webm|m3u8)$/i.test(pathLower)) {
      return null;
    }

    const vid = extractYoutubeVideoId(rawUrl);
    if (vid) {
      return `/api/yt?v=${encodeURIComponent(vid)}`;
    }

    if (pathLower === '/results') {
      const q = (parsed.searchParams.get('search_query') || parsed.searchParams.get('q') || '').trim();
      return q ? `/api/yt?q=${encodeURIComponent(q)}` : '/api/yt';
    }

    const handleMatch = parsed.pathname.match(/^\/@([^/?#]+)/);
    if (handleMatch && handleMatch[1]) {
      return `/api/yt?q=${encodeURIComponent(decodeURIComponent(handleMatch[1]))}`;
    }

    const channelMatch = parsed.pathname.match(/^\/(?:c|user)\/([^/?#]+)/i);
    if (channelMatch && channelMatch[1]) {
      return `/api/yt?q=${encodeURIComponent(decodeURIComponent(channelMatch[1]))}`;
    }

    return '/api/yt';
  } catch {
    return null;
  }
}

async function fetchYoutubeSearch(query: string): Promise<YtVideoItem[]> {
  const cleanQ = query.trim().slice(0, 160);
  if (!cleanQ) return [];
  const cacheKey = cleanQ.toLowerCase();
  const cached = getCached(searchCache, cacheKey);
  if (cached) return cached;

  const resp = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': WEB_UA,
      'Accept-Language': 'en-US,en;q=0.9',
    },
    body: JSON.stringify({ query: cleanQ, context: WEB_CONTEXT }),
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`YouTube search HTTP ${resp.status}`);
  const data = (await resp.json()) as Record<string, unknown>;

  const videos: YtVideoItem[] = [];
  for (const node of findAllByKey(data, 'videoRenderer')) {
    const parsed = parseStandardVideoNode(node);
    if (parsed) videos.push(parsed);
  }
  for (const node of findAllByKey(data, 'lockupViewModel')) {
    const parsed = parseLockupNode(node);
    if (parsed) videos.push(parsed);
  }
  const deduped = dedupeVideos(videos, 36);
  setCached(searchCache, cacheKey, deduped, 60_000);
  return deduped;
}

const CATEGORY_QUERIES: Record<string, string> = {
  gaming: 'trending gaming videos',
  music: 'top music videos',
  minecraft: 'minecraft gameplay',
  sports: 'sports highlights',
  tech: 'tech reviews gadgets',
  comedy: 'funny comedy videos',
  education: 'science explained documentary',
};

async function fetchYoutubeHome(category = 'home'): Promise<YtVideoItem[]> {
  const cat = (category || 'home').toLowerCase().trim();
  const cached = getCached(homeCache, cat);
  if (cached) return cached;

  if (cat !== 'home' && CATEGORY_QUERIES[cat]) {
    const items = await fetchYoutubeSearch(CATEGORY_QUERIES[cat]);
    setCached(homeCache, cat, items, 90_000);
    return items;
  }

  try {
    const resp = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': ANDROID_VR_UA,
        'Accept-Language': 'en-US,en;q=0.9',
      },
      body: JSON.stringify({ browseId: 'FEwhat_to_watch', context: ANDROID_VR_CONTEXT }),
      signal: AbortSignal.timeout(10000),
    });
    if (resp.ok) {
      const data = (await resp.json()) as Record<string, unknown>;
      const videos: YtVideoItem[] = [];
      for (const key of ['compactVideoRenderer', 'videoRenderer', 'gridVideoRenderer']) {
        for (const node of findAllByKey(data, key)) {
          const parsed = parseStandardVideoNode(node);
          if (parsed) videos.push(parsed);
        }
      }
      for (const node of findAllByKey(data, 'lockupViewModel')) {
        const parsed = parseLockupNode(node);
        if (parsed) videos.push(parsed);
      }
      const deduped = dedupeVideos(videos, 36);
      if (deduped.length > 0) {
        setCached(homeCache, cat, deduped, 90_000);
        return deduped;
      }
    }
  } catch {
    // Fall back to popular search feed
  }

  const fallback = await fetchYoutubeSearch('popular videos today');
  setCached(homeCache, cat, fallback, 90_000);
  return fallback;
}

async function fetchYoutubeVideoDetail(videoId: string): Promise<YtVideoDetail> {
  const cached = getCached(detailCache, videoId);
  if (cached) return cached;

  let title = '';
  let channel = '';
  let subscribers = '';
  let views = '';
  let date = '';
  let description = '';
  const related: YtVideoItem[] = [];

  try {
    const resp = await fetch('https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': WEB_UA,
        'Accept-Language': 'en-US,en;q=0.9',
      },
      body: JSON.stringify({ videoId, context: WEB_CONTEXT }),
      signal: AbortSignal.timeout(10000),
    });
    if (resp.ok) {
      const data = (await resp.json()) as Record<string, unknown>;
      const prim = findAllByKey(data, 'videoPrimaryInfoRenderer')[0];
      if (prim) {
        title = extractText(prim.title).trim();
        date = extractText(prim.dateText).trim();
        const vcObj = (prim.viewCount as Record<string, unknown> | undefined)?.videoViewCountRenderer as
          | Record<string, unknown>
          | undefined;
        views = extractText(vcObj?.viewCount).trim() || extractText(vcObj?.shortViewCount).trim();
      }
      const sec = findAllByKey(data, 'videoSecondaryInfoRenderer')[0];
      if (sec) {
        const owner = (sec.owner as Record<string, unknown> | undefined)?.videoOwnerRenderer as
          | Record<string, unknown>
          | undefined;
        channel = extractText(owner?.title).trim();
        subscribers = extractText(owner?.subscriberCountText).trim();
        const attrDesc = (sec.attributedDescription as Record<string, unknown> | undefined)?.content;
        description =
          (typeof attrDesc === 'string' ? attrDesc : extractText(sec.description)).trim().slice(0, 2500);
      }
      for (const node of findAllByKey(data, 'lockupViewModel')) {
        const parsed = parseLockupNode(node);
        if (parsed && parsed.id !== videoId) related.push(parsed);
      }
      for (const node of findAllByKey(data, 'compactVideoRenderer')) {
        const parsed = parseStandardVideoNode(node);
        if (parsed && parsed.id !== videoId) related.push(parsed);
      }
    }
  } catch {
    // Fall back to oEmbed below
  }

  if (!title) {
    try {
      const oeResp = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
        { headers: { 'User-Agent': WEB_UA }, signal: AbortSignal.timeout(6000) }
      );
      if (oeResp.ok) {
        const oe = (await oeResp.json()) as { title?: string; author_name?: string };
        title = (oe.title || '').trim();
        if (!channel) channel = (oe.author_name || '').trim();
      }
    } catch {
      // Ignore oEmbed failure
    }
  }

  const detail: YtVideoDetail = {
    id: videoId,
    title: title || 'YouTube Video',
    channel: channel || 'YouTube',
    subscribers,
    views,
    date,
    description,
    related: dedupeVideos(related, 20),
  };
  setCached(detailCache, videoId, detail, 120_000);
  return detail;
}

async function resolveDirectStreamUrl(
  videoId: string
): Promise<{ url: string; contentType: string } | null> {
  const cached = getCached(streamCache, videoId);
  if (cached !== undefined) return cached;

  try {
    const resp = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': ANDROID_VR_UA,
        'Accept-Language': 'en-US,en;q=0.9',
      },
      body: JSON.stringify({ videoId, context: ANDROID_VR_CONTEXT }),
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      setCached(streamCache, videoId, null, 60_000);
      return null;
    }
    const data = (await resp.json()) as {
      playabilityStatus?: { status?: string };
      streamingData?: { formats?: Array<{ itag?: number; url?: string; mimeType?: string }> };
    };
    if (data.playabilityStatus?.status !== 'OK') {
      setCached(streamCache, videoId, null, 60_000);
      return null;
    }
    const formats = data.streamingData?.formats || [];
    const preferred =
      formats.find((f) => f.itag === 22 && typeof f.url === 'string') ||
      formats.find((f) => f.itag === 18 && typeof f.url === 'string') ||
      formats.find((f) => typeof f.url === 'string' && f.mimeType?.startsWith('video/mp4'));

    if (preferred?.url) {
      const parsed = new URL(preferred.url);
      if (parsed.protocol === 'https:' && parsed.hostname.toLowerCase().endsWith('.googlevideo.com')) {
        const result = {
          url: parsed.toString(),
          contentType: (preferred.mimeType || 'video/mp4').split(';')[0],
        };
        setCached(streamCache, videoId, result, 300_000);
        return result;
      }
    }
  } catch {
    // Ignore and return null
  }
  setCached(streamCache, videoId, null, 60_000);
  return null;
}

function renderYoutubeAppHtml(initialState: {
  v: string;
  q: string;
  cat: string;
}): string {
  const safeStateJson = JSON.stringify(initialState).replace(/</g, '\\u003c');
  const pageTitle = initialState.q
    ? `${escapeHtml(initialState.q)} - YouTube`
    : 'YouTube';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="referrer" content="strict-origin-when-cross-origin" />
  <title>${pageTitle}</title>
  <style>
    :root {
      --bg: #0b0d12;
      --surface: #131720;
      --surface-2: #1b202d;
      --border: rgba(255,255,255,0.08);
      --text: #f4f4f5;
      --muted: #a1a1aa;
      --accent: #ef4444;
      --accent-soft: rgba(239,68,68,0.16);
      --green: #10b981;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--text);
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      min-height: 100vh;
    }
    a { color: inherit; text-decoration: none; }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 40;
      background: rgba(11,13,18,0.94);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
      padding: 10px 18px;
      display: flex;
      align-items: center;
      gap: 14px;
      flex-wrap: wrap;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-weight: 700;
      font-size: 16px;
      letter-spacing: -0.02em;
      cursor: pointer;
      flex-shrink: 0;
    }
    .brand-icon {
      width: 30px;
      height: 22px;
      border-radius: 6px;
      background: var(--accent);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .brand-icon svg { width: 12px; height: 12px; fill: #fff; margin-left: 1px; }
    .search-wrap {
      position: relative;
      flex: 1;
      max-width: 620px;
      min-width: 220px;
      margin: 0 auto;
    }
    .search-form {
      display: flex;
      width: 100%;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 999px;
      overflow: hidden;
      transition: border-color 0.15s;
    }
    .search-form:focus-within { border-color: rgba(239,68,68,0.65); }
    .search-input {
      flex: 1;
      background: transparent;
      border: 0;
      color: var(--text);
      padding: 9px 16px;
      font-size: 14px;
      outline: none;
    }
    .search-input::placeholder { color: #71717a; }
    .search-btn {
      background: var(--surface-2);
      color: var(--text);
      border: 0;
      border-left: 1px solid var(--border);
      padding: 0 18px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .search-btn:hover { background: #262d3d; }
    .suggest-box {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      background: #151923;
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 12px 32px rgba(0,0,0,0.55);
      display: none;
      z-index: 60;
    }
    .suggest-box.open { display: block; }
    .suggest-item {
      display: block;
      width: 100%;
      text-align: left;
      background: transparent;
      border: 0;
      color: var(--text);
      padding: 9px 14px;
      font-size: 13px;
      cursor: pointer;
    }
    .suggest-item:hover { background: rgba(255,255,255,0.06); }
    .chips {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 18px;
      overflow-x: auto;
      border-bottom: 1px solid var(--border);
      background: #0e1118;
    }
    .chip {
      background: var(--surface-2);
      color: #d4d4d8;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 6px 12px;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.15s, color 0.15s;
    }
    .chip:hover { background: #262d3e; color: #fff; }
    .chip.active { background: #f4f4f5; color: #09090b; border-color: #f4f4f5; font-weight: 600; }
    .main {
      max-width: 1480px;
      margin: 0 auto;
      padding: 18px;
    }
    .status-line {
      font-size: 13px;
      color: var(--muted);
      margin-bottom: 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(265px, 1fr));
      gap: 18px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
      cursor: pointer;
      transition: transform 0.14s ease, border-color 0.14s ease;
      display: flex;
      flex-direction: column;
    }
    .card:hover { transform: translateY(-2px); border-color: rgba(255,255,255,0.18); }
    .thumb-wrap {
      position: relative;
      width: 100%;
      aspect-ratio: 16 / 9;
      background: #07090d;
      overflow: hidden;
    }
    .thumb-wrap img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .dur {
      position: absolute;
      right: 7px;
      bottom: 7px;
      background: rgba(0,0,0,0.84);
      color: #fff;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 5px;
      font-variant-numeric: tabular-nums;
    }
    .card-body { padding: 11px 12px 13px; display: flex; flex-direction: column; gap: 5px; }
    .card-title {
      font-size: 14px;
      font-weight: 600;
      line-height: 1.35;
      color: #fafafa;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .card-meta { font-size: 12px; color: var(--muted); line-height: 1.4; }
    .watch-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 360px;
      gap: 20px;
      align-items: start;
    }
    .watch-layout.theater { grid-template-columns: 1fr; }
    @media (max-width: 1020px) {
      .watch-layout { grid-template-columns: 1fr; }
    }
    .player-stage {
      width: 100%;
      aspect-ratio: 16 / 9;
      background: #000;
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid var(--border);
      position: relative;
    }
    .player-stage iframe,
    .player-stage video {
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
      background: #000;
    }
    .player-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-top: 12px;
      padding: 10px 12px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 11px;
    }
    .mode-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .mode-btn {
      background: var(--surface-2);
      color: #d4d4d8;
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 6px 11px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .mode-btn:hover { background: #262e40; color: #fff; }
    .mode-btn.active { background: var(--accent); color: #fff; border-color: var(--accent); }
    .player-notice {
      margin-top: 10px;
      padding: 10px 13px;
      background: rgba(245,158,11,0.12);
      border: 1px solid rgba(245,158,11,0.3);
      border-radius: 10px;
      font-size: 12.5px;
      color: #fde68a;
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .player-notice.show { display: flex; }
    .video-title {
      margin: 14px 0 8px;
      font-size: 20px;
      font-weight: 700;
      line-height: 1.3;
    }
    .video-sub {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--border);
      font-size: 13px;
      color: var(--muted);
    }
    .channel-name { font-weight: 600; color: #f4f4f5; font-size: 14px; }
    .desc-box {
      margin-top: 12px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 11px;
      padding: 12px 14px;
      font-size: 13px;
      color: #d4d4d8;
      line-height: 1.55;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .desc-box.collapsed { max-height: 110px; overflow: hidden; }
    .desc-toggle {
      margin-top: 8px;
      background: transparent;
      border: 0;
      color: #60a5fa;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      padding: 0;
    }
    .upnext-heading {
      font-size: 14px;
      font-weight: 700;
      margin: 0 0 12px;
      color: #f4f4f5;
    }
    .upnext-list { display: flex; flex-direction: column; gap: 10px; }
    .upnext-item {
      display: grid;
      grid-template-columns: 148px minmax(0, 1fr);
      gap: 10px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 7px;
      cursor: pointer;
      transition: border-color 0.14s ease;
    }
    .upnext-item:hover { border-color: rgba(255,255,255,0.2); }
    .upnext-thumb {
      position: relative;
      width: 148px;
      aspect-ratio: 16 / 9;
      border-radius: 7px;
      overflow: hidden;
      background: #07090d;
    }
    .upnext-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .upnext-title {
      font-size: 13px;
      font-weight: 600;
      line-height: 1.3;
      color: #fafafa;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      margin-bottom: 4px;
    }
    .upnext-meta { font-size: 11.5px; color: var(--muted); line-height: 1.35; }
    .empty-state {
      text-align: center;
      padding: 48px 20px;
      color: var(--muted);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
    }
    .spinner {
      width: 28px;
      height: 28px;
      border: 3px solid rgba(255,255,255,0.12);
      border-top-color: var(--accent);
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
      margin: 0 auto 12px;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  </style>
</head>
<body>
  <header class="topbar">
    <a class="brand" id="brandHome" href="/api/yt">
      <span class="brand-icon"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
      <span>YouTube</span>
    </a>
    <div class="search-wrap">
      <form class="search-form" id="searchForm" autocomplete="off">
        <input class="search-input" id="searchInput" type="search" placeholder="Search YouTube or paste a video link..." />
        <button class="search-btn" type="submit">Search</button>
      </form>
      <div class="suggest-box" id="suggestBox"></div>
    </div>
  </header>

  <nav class="chips" id="chipBar"></nav>
  <main class="main" id="appRoot"></main>

  <script>
  (function(){
    var INITIAL = ${safeStateJson};
    var CATEGORIES = [
      { id: 'home', label: 'Home' },
      { id: 'gaming', label: 'Gaming' },
      { id: 'music', label: 'Music' },
      { id: 'minecraft', label: 'Minecraft' },
      { id: 'sports', label: 'Sports' },
      { id: 'tech', label: 'Tech' },
      { id: 'comedy', label: 'Comedy' },
      { id: 'education', label: 'Education' }
    ];

    var state = {
      v: INITIAL.v || '',
      q: INITIAL.q || '',
      cat: INITIAL.cat || 'home',
      mode: 'nocookie',
      theater: false
    };

    var appRoot = document.getElementById('appRoot');
    var chipBar = document.getElementById('chipBar');
    var searchForm = document.getElementById('searchForm');
    var searchInput = document.getElementById('searchInput');
    var suggestBox = document.getElementById('suggestBox');
    var brandHome = document.getElementById('brandHome');
    var suggestTimer = null;

    function extractVid(raw) {
      var s = String(raw || '').trim();
      if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
      try {
        var u = new URL(/^https?:\\/\\//i.test(s) ? s : ('https://' + s));
        var h = u.hostname.toLowerCase();
        if (h === 'youtu.be') {
          var seg = u.pathname.replace(/^\\/+/, '').split('/')[0] || '';
          return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
        }
        if (h.indexOf('youtube.com') !== -1 || h.indexOf('youtube-nocookie.com') !== -1) {
          var vp = u.searchParams.get('v') || '';
          if (/^[a-zA-Z0-9_-]{11}$/.test(vp)) return vp;
          var m = u.pathname.match(/^\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})(?:[\\/?#]|$)/);
          if (m) return m[1];
        }
      } catch(e){}
      return null;
    }

    function syncUrl(push) {
      var params = new URLSearchParams();
      if (state.v) params.set('v', state.v);
      else if (state.q) params.set('q', state.q);
      else if (state.cat && state.cat !== 'home') params.set('cat', state.cat);
      var qs = params.toString();
      var nextUrl = '/api/yt' + (qs ? ('?' + qs) : '');
      try {
        if (push) history.pushState(Object.assign({}, state), '', nextUrl);
        else history.replaceState(Object.assign({}, state), '', nextUrl);
      } catch(e){}
    }

    function renderChips() {
      chipBar.textContent = '';
      CATEGORIES.forEach(function(c){
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip' + (!state.v && !state.q && state.cat === c.id ? ' active' : '');
        btn.textContent = c.label;
        btn.addEventListener('click', function(){
          state.v = '';
          state.q = '';
          state.cat = c.id;
          searchInput.value = '';
          syncUrl(true);
          renderView();
        });
        chipBar.appendChild(btn);
      });
    }

    function showLoading(msg) {
      appRoot.textContent = '';
      var box = document.createElement('div');
      box.className = 'empty-state';
      var sp = document.createElement('div');
      sp.className = 'spinner';
      var p = document.createElement('div');
      p.textContent = msg || 'Loading YouTube...';
      box.appendChild(sp);
      box.appendChild(p);
      appRoot.appendChild(box);
    }

    function openVideo(id) {
      if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) return;
      state.v = id;
      state.mode = 'nocookie';
      syncUrl(true);
      window.scrollTo(0, 0);
      renderView();
    }

    function buildCard(v) {
      var card = document.createElement('article');
      card.className = 'card';
      card.addEventListener('click', function(){ openVideo(v.id); });

      var tw = document.createElement('div');
      tw.className = 'thumb-wrap';
      var img = document.createElement('img');
      img.loading = 'lazy';
      img.alt = v.title || 'Video thumbnail';
      img.src = '/api/yt/thumb/' + encodeURIComponent(v.id);
      tw.appendChild(img);
      if (v.duration) {
        var dur = document.createElement('span');
        dur.className = 'dur';
        dur.textContent = v.duration;
        tw.appendChild(dur);
      }

      var body = document.createElement('div');
      body.className = 'card-body';
      var titleEl = document.createElement('div');
      titleEl.className = 'card-title';
      titleEl.textContent = v.title || 'Untitled video';
      body.appendChild(titleEl);

      var chEl = document.createElement('div');
      chEl.className = 'card-meta';
      chEl.textContent = v.channel || '';
      body.appendChild(chEl);

      var stats = [v.views, v.published].filter(Boolean).join(' • ');
      if (stats) {
        var stEl = document.createElement('div');
        stEl.className = 'card-meta';
        stEl.textContent = stats;
        body.appendChild(stEl);
      }

      card.appendChild(tw);
      card.appendChild(body);
      return card;
    }

    function renderGrid(items, headingText) {
      appRoot.textContent = '';
      var statusLine = document.createElement('div');
      statusLine.className = 'status-line';
      var label = document.createElement('span');
      label.textContent = headingText;
      statusLine.appendChild(label);
      appRoot.appendChild(statusLine);

      if (!items || items.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No videos found. Try another search term or paste a YouTube video link.';
        appRoot.appendChild(empty);
        return;
      }

      var grid = document.createElement('div');
      grid.className = 'grid';
      items.forEach(function(v){ grid.appendChild(buildCard(v)); });
      appRoot.appendChild(grid);
    }

    function mountPlayer(stageEl, noticeEl, videoId) {
      stageEl.textContent = '';
      noticeEl.className = 'player-notice';
      noticeEl.textContent = '';

      if (state.mode === 'proxy') {
        var vid = document.createElement('video');
        vid.controls = true;
        vid.autoplay = true;
        vid.playsInline = true;
        vid.src = '/api/yt/stream?v=' + encodeURIComponent(videoId);
        vid.addEventListener('error', function(){
          noticeEl.className = 'player-notice show';
          var txt = document.createElement('span');
          txt.textContent = 'Direct proxy stream is restricted for this video. Switch to No-Cookie HD for instant playback.';
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mode-btn active';
          btn.textContent = 'Use No-Cookie HD';
          btn.addEventListener('click', function(){
            state.mode = 'nocookie';
            renderView();
          });
          noticeEl.appendChild(txt);
          noticeEl.appendChild(btn);
        });
        stageEl.appendChild(vid);
        return;
      }

      var iframe = document.createElement('iframe');
      var host = state.mode === 'embed' ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com';
      iframe.src = host + '/embed/' + encodeURIComponent(videoId) + '?autoplay=1&rel=0&modestbranding=1&playsinline=1';
      iframe.allowFullscreen = true;
      iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen');
      iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      stageEl.appendChild(iframe);
    }

    function renderWatch(videoId) {
      showLoading('Loading video...');
      fetch('/api/yt/api/video?v=' + encodeURIComponent(videoId))
        .then(function(r){ return r.json(); })
        .then(function(data){
          if (state.v !== videoId) return;
          document.title = (data.title || 'YouTube Video') + ' - YouTube';
          appRoot.textContent = '';

          var layout = document.createElement('div');
          layout.className = 'watch-layout' + (state.theater ? ' theater' : '');

          var leftCol = document.createElement('div');
          var stage = document.createElement('div');
          stage.className = 'player-stage';
          leftCol.appendChild(stage);

          var notice = document.createElement('div');
          notice.className = 'player-notice';
          leftCol.appendChild(notice);

          var bar = document.createElement('div');
          bar.className = 'player-bar';
          var modes = document.createElement('div');
          modes.className = 'mode-group';

          [
            { id: 'nocookie', label: 'No-Cookie HD' },
            { id: 'embed', label: 'YouTube Embed' },
            { id: 'proxy', label: 'Proxy Stream' }
          ].forEach(function(m){
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'mode-btn' + (state.mode === m.id ? ' active' : '');
            b.textContent = m.label;
            b.addEventListener('click', function(){
              state.mode = m.id;
              modes.querySelectorAll('.mode-btn').forEach(function(el){ el.classList.remove('active'); });
              b.classList.add('active');
              mountPlayer(stage, notice, videoId);
            });
            modes.appendChild(b);
          });

          var rightBtns = document.createElement('div');
          rightBtns.className = 'mode-group';
          var theaterBtn = document.createElement('button');
          theaterBtn.type = 'button';
          theaterBtn.className = 'mode-btn' + (state.theater ? ' active' : '');
          theaterBtn.textContent = state.theater ? 'Exit Theater' : 'Theater';
          theaterBtn.addEventListener('click', function(){
            state.theater = !state.theater;
            layout.className = 'watch-layout' + (state.theater ? ' theater' : '');
            theaterBtn.className = 'mode-btn' + (state.theater ? ' active' : '');
            theaterBtn.textContent = state.theater ? 'Exit Theater' : 'Theater';
          });
          var backBtn = document.createElement('button');
          backBtn.type = 'button';
          backBtn.className = 'mode-btn';
          backBtn.textContent = 'Back to Feed';
          backBtn.addEventListener('click', function(){
            state.v = '';
            syncUrl(true);
            renderView();
          });
          rightBtns.appendChild(theaterBtn);
          rightBtns.appendChild(backBtn);

          bar.appendChild(modes);
          bar.appendChild(rightBtns);
          leftCol.appendChild(bar);

          var titleEl = document.createElement('h1');
          titleEl.className = 'video-title';
          titleEl.textContent = data.title || 'YouTube Video';
          leftCol.appendChild(titleEl);

          var sub = document.createElement('div');
          sub.className = 'video-sub';
          var chWrap = document.createElement('div');
          var chName = document.createElement('span');
          chName.className = 'channel-name';
          chName.textContent = data.channel || 'YouTube';
          chWrap.appendChild(chName);
          if (data.subscribers) {
            var subCnt = document.createElement('span');
            subCnt.textContent = '  •  ' + data.subscribers;
            chWrap.appendChild(subCnt);
          }
          var metaWrap = document.createElement('div');
          metaWrap.textContent = [data.views, data.date].filter(Boolean).join('  •  ');
          sub.appendChild(chWrap);
          sub.appendChild(metaWrap);
          leftCol.appendChild(sub);

          if (data.description) {
            var desc = document.createElement('div');
            desc.className = 'desc-box collapsed';
            desc.textContent = data.description;
            leftCol.appendChild(desc);

            if (data.description.length > 220) {
              var toggle = document.createElement('button');
              toggle.type = 'button';
              toggle.className = 'desc-toggle';
              toggle.textContent = 'Show more';
              toggle.addEventListener('click', function(){
                var isCol = desc.classList.toggle('collapsed');
                toggle.textContent = isCol ? 'Show more' : 'Show less';
              });
              leftCol.appendChild(toggle);
            }
          }

          var rightCol = document.createElement('aside');
          var heading = document.createElement('h2');
          heading.className = 'upnext-heading';
          heading.textContent = 'Up Next';
          rightCol.appendChild(heading);

          var list = document.createElement('div');
          list.className = 'upnext-list';
          (data.related || []).forEach(function(rv){
            var item = document.createElement('div');
            item.className = 'upnext-item';
            item.addEventListener('click', function(){ openVideo(rv.id); });

            var th = document.createElement('div');
            th.className = 'upnext-thumb';
            var im = document.createElement('img');
            im.loading = 'lazy';
            im.alt = rv.title || '';
            im.src = '/api/yt/thumb/' + encodeURIComponent(rv.id);
            th.appendChild(im);
            if (rv.duration) {
              var d = document.createElement('span');
              d.className = 'dur';
              d.textContent = rv.duration;
              th.appendChild(d);
            }

            var info = document.createElement('div');
            var t = document.createElement('div');
            t.className = 'upnext-title';
            t.textContent = rv.title || '';
            var m1 = document.createElement('div');
            m1.className = 'upnext-meta';
            m1.textContent = rv.channel || '';
            var m2 = document.createElement('div');
            m2.className = 'upnext-meta';
            m2.textContent = [rv.views, rv.published].filter(Boolean).join(' • ');
            info.appendChild(t);
            info.appendChild(m1);
            if (m2.textContent) info.appendChild(m2);

            item.appendChild(th);
            item.appendChild(info);
            list.appendChild(item);
          });
          rightCol.appendChild(list);

          layout.appendChild(leftCol);
          layout.appendChild(rightCol);
          appRoot.appendChild(layout);

          mountPlayer(stage, notice, videoId);
        })
        .catch(function(){
          if (state.v !== videoId) return;
          appRoot.textContent = '';
          var stage = document.createElement('div');
          stage.className = 'player-stage';
          var notice = document.createElement('div');
          notice.className = 'player-notice';
          appRoot.appendChild(stage);
          appRoot.appendChild(notice);
          mountPlayer(stage, notice, videoId);
        });
    }

    function renderView() {
      renderChips();
      suggestBox.classList.remove('open');
      if (state.v) {
        renderWatch(state.v);
        return;
      }
      if (state.q) {
        searchInput.value = state.q;
        document.title = state.q + ' - YouTube';
        showLoading('Searching YouTube for "' + state.q + '"...');
        fetch('/api/yt/api/search?q=' + encodeURIComponent(state.q))
          .then(function(r){ return r.json(); })
          .then(function(data){
            if (state.v || state.q !== data.query) return;
            if (data.blocked) {
              appRoot.textContent = '';
              var empty = document.createElement('div');
              empty.className = 'empty-state';
              empty.textContent = 'This search term is restricted in adamx.';
              appRoot.appendChild(empty);
              return;
            }
            renderGrid(data.videos || [], 'Search results for "' + state.q + '"');
          })
          .catch(function(){
            renderGrid([], 'Could not load search results. Please retry.');
          });
        return;
      }

      document.title = 'YouTube';
      var activeCat = state.cat || 'home';
      showLoading('Loading YouTube feed...');
      fetch('/api/yt/api/home?cat=' + encodeURIComponent(activeCat))
        .then(function(r){ return r.json(); })
        .then(function(data){
          if (state.v || state.q || state.cat !== activeCat) return;
          var catObj = CATEGORIES.find(function(c){ return c.id === activeCat; });
          renderGrid(data.videos || [], catObj && catObj.id !== 'home' ? (catObj.label + ' on YouTube') : 'Recommended on YouTube');
        })
        .catch(function(){
          renderGrid([], 'Could not load YouTube feed. Try searching above.');
        });
    }

    brandHome.addEventListener('click', function(e){
      e.preventDefault();
      state.v = '';
      state.q = '';
      state.cat = 'home';
      searchInput.value = '';
      syncUrl(true);
      renderView();
    });

    searchForm.addEventListener('submit', function(e){
      e.preventDefault();
      var raw = searchInput.value.trim();
      suggestBox.classList.remove('open');
      if (!raw) return;
      var directVid = extractVid(raw);
      if (directVid) {
        openVideo(directVid);
        return;
      }
      state.v = '';
      state.q = raw;
      syncUrl(true);
      renderView();
    });

    searchInput.addEventListener('input', function(){
      var val = searchInput.value.trim();
      if (suggestTimer) clearTimeout(suggestTimer);
      if (val.length < 2 || extractVid(val)) {
        suggestBox.classList.remove('open');
        return;
      }
      suggestTimer = setTimeout(function(){
        fetch('/api/yt/api/suggest?q=' + encodeURIComponent(val))
          .then(function(r){ return r.json(); })
          .then(function(data){
            var items = (data && data.suggestions) || [];
            if (!items.length || searchInput.value.trim() !== val) {
              suggestBox.classList.remove('open');
              return;
            }
            suggestBox.textContent = '';
            items.slice(0, 7).forEach(function(term){
              var btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'suggest-item';
              btn.textContent = term;
              btn.addEventListener('click', function(){
                searchInput.value = term;
                suggestBox.classList.remove('open');
                state.v = '';
                state.q = term;
                syncUrl(true);
                renderView();
              });
              suggestBox.appendChild(btn);
            });
            suggestBox.classList.add('open');
          })
          .catch(function(){ suggestBox.classList.remove('open'); });
      }, 180);
    });

    document.addEventListener('click', function(e){
      if (!suggestBox.contains(e.target) && e.target !== searchInput) {
        suggestBox.classList.remove('open');
      }
    });

    window.addEventListener('popstate', function(){
      var sp = new URLSearchParams(location.search);
      state.v = sp.get('v') || '';
      state.q = sp.get('q') || '';
      state.cat = sp.get('cat') || 'home';
      searchInput.value = state.q;
      renderView();
    });

    searchInput.value = state.q;
    renderView();
  })();
  </script>
</body>
</html>`;
}

export function registerYoutubeRoutes(
  app: Express,
  isRestrictedText?: (text: string) => boolean
): void {
  // 1. Main YouTube Hub page
  app.get('/api/yt', (req: Request, res: Response) => {
    const rawV = typeof req.query.v === 'string' ? req.query.v.trim() : '';
    const v = YT_ID_RE.test(rawV) ? rawV : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 160) : '';
    const cat = typeof req.query.cat === 'string' ? req.query.cat.trim().toLowerCase().slice(0, 32) : 'home';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.send(renderYoutubeAppHtml({ v, q, cat }));
  });

  // 2. Home / Category feed JSON
  app.get('/api/yt/api/home', async (req: Request, res: Response) => {
    const cat = typeof req.query.cat === 'string' ? req.query.cat.trim().toLowerCase().slice(0, 32) : 'home';
    try {
      const videos = await fetchYoutubeHome(cat);
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({ cat, videos });
    } catch {
      res.status(502).json({ cat, videos: [], error: 'Failed to load YouTube feed' });
    }
  });

  // 3. Search JSON
  app.get('/api/yt/api/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 160) : '';
    if (!q) {
      res.json({ query: '', videos: [] });
      return;
    }
    if (isRestrictedText && isRestrictedText(q)) {
      res.status(403).json({ query: q, videos: [], blocked: true });
      return;
    }
    try {
      const videos = await fetchYoutubeSearch(q);
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({ query: q, videos });
    } catch {
      res.status(502).json({ query: q, videos: [], error: 'Failed to search YouTube' });
    }
  });

  // 4. Autocomplete suggestions JSON
  app.get('/api/yt/api/suggest', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (!q || (isRestrictedText && isRestrictedText(q))) {
      res.json({ suggestions: [] });
      return;
    }
    try {
      const resp = await fetch(
        `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(q)}`,
        { headers: { 'User-Agent': WEB_UA }, signal: AbortSignal.timeout(4000) }
      );
      if (!resp.ok) {
        res.json({ suggestions: [] });
        return;
      }
      const parsed = (await resp.json()) as unknown;
      const list = Array.isArray(parsed) && Array.isArray(parsed[1])
        ? (parsed[1] as unknown[]).filter((s): s is string => typeof s === 'string').slice(0, 8)
        : [];
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({ suggestions: list });
    } catch {
      res.json({ suggestions: [] });
    }
  });

  // 5. Video details + related videos JSON
  app.get('/api/yt/api/video', async (req: Request, res: Response) => {
    const rawV = typeof req.query.v === 'string' ? req.query.v.trim() : '';
    if (!YT_ID_RE.test(rawV)) {
      res.status(400).json({ error: 'Invalid YouTube video ID' });
      return;
    }
    try {
      const detail = await fetchYoutubeVideoDetail(rawV);
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json(detail);
    } catch {
      res.status(502).json({ id: rawV, title: 'YouTube Video', channel: 'YouTube', subscribers: '', views: '', date: '', description: '', related: [] });
    }
  });

  // 6. Same-origin proxied YouTube thumbnails (strict 11-char ID -> fixed i.ytimg.com host)
  app.get('/api/yt/thumb/:videoId', async (req: Request, res: Response) => {
    const videoId = (req.params.videoId || '').trim();
    if (!YT_ID_RE.test(videoId)) {
      res.status(400).end();
      return;
    }
    try {
      const upstream = await fetch(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, {
        headers: { 'User-Agent': WEB_UA },
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        res.status(404).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // 7. Optional same-origin Range-streaming proxy endpoint for videos when ANDROID_VR direct stream is available
  app.get('/api/yt/stream', async (req: Request, res: Response) => {
    const rawV = typeof req.query.v === 'string' ? req.query.v.trim() : '';
    if (!YT_ID_RE.test(rawV)) {
      res.status(400).json({ error: 'Invalid YouTube video ID' });
      return;
    }
    const resolved = await resolveDirectStreamUrl(rawV);
    if (!resolved) {
      res.status(422).json({ error: 'Direct proxy stream unavailable for this video' });
      return;
    }
    try {
      const forwardHeaders: Record<string, string> = { 'User-Agent': ANDROID_VR_UA };
      const rawRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
      if (rawRange && RANGE_HEADER_RE.test(rawRange)) {
        forwardHeaders.Range = rawRange;
      }
      const upstream = await fetch(resolved.url, {
        headers: forwardHeaders,
        signal: AbortSignal.timeout(20000),
      });
      if (!upstream.ok && upstream.status !== 206) {
        streamCache.delete(rawV);
        res.status(502).end();
        return;
      }
      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || resolved.contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      const cl = upstream.headers.get('content-length');
      const cr = upstream.headers.get('content-range');
      if (cl) res.setHeader('Content-Length', cl);
      if (cr) res.setHeader('Content-Range', cr);

      if (upstream.body) {
        const reader = upstream.body.getReader();
        const pump = async () => {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!res.writableEnded) res.write(Buffer.from(value));
            }
          } finally {
            if (!res.writableEnded) res.end();
          }
        };
        req.on('close', () => {
          reader.cancel().catch(() => {});
        });
        await pump();
      } else {
        res.end();
      }
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    }
  });
}
