import type { Request } from 'express';

const OCTET_RE = /^\d{1,3}$/;
const FALLBACK_NODE_OCTETS = ['34', '73', '104', '142', '66', '98', '24', '52'];

let cachedIpOctet: { value: string; expiresAt: number } | null = null;

interface StaticAssetEntry {
  body: Buffer;
  contentType: string;
  status: number;
  finalUrl: string;
  expiresAt: number;
}

const NOWGG_STATIC_CACHE = new Map<string, StaticAssetEntry>();
const NOWGG_STATIC_MAX_ENTRIES = 80;
const NOWGG_STATIC_MAX_TOTAL_BYTES = 24 * 1024 * 1024;
const NOWGG_STATIC_TTL_MS = 30 * 60 * 1000;
let nowggStaticTotalBytes = 0;

function encodeBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function isUsablePublicFirstOctet(octetStr: string): boolean {
  if (!OCTET_RE.test(octetStr)) return false;
  const n = Number(octetStr);
  if (n < 1 || n > 223) return false;
  if (n === 10 || n === 100 || n === 127 || n === 169 || n === 172 || n === 192) return false;
  return true;
}

function extractClientPublicOctet(req: Request): string | null {
  const candidates: string[] = [];
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string') {
    for (const part of xff.split(',')) {
      candidates.push(part.trim());
    }
  }
  if (typeof req.ip === 'string') {
    candidates.push(req.ip.trim());
  }
  for (const raw of candidates) {
    const cleaned = raw.replace(/^::ffff:/i, '');
    const m = cleaned.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (m && isUsablePublicFirstOctet(m[1])) {
      return String(Number(m[1]));
    }
  }
  return null;
}

async function resolveNowggIpOctet(req: Request): Promise<string> {
  const clientOctet = extractClientPublicOctet(req);
  if (clientOctet) return clientOctet;

  if (cachedIpOctet && Date.now() < cachedIpOctet.expiresAt) {
    return cachedIpOctet.value;
  }

  try {
    const resp = await fetch('https://nowgg.fun/ip', {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(2500),
    });
    if (resp.ok) {
      const txt = (await resp.text()).trim();
      if (OCTET_RE.test(txt) && Number(txt) >= 1 && Number(txt) <= 254) {
        cachedIpOctet = { value: txt, expiresAt: Date.now() + 10 * 60 * 1000 };
        return txt;
      }
    }
  } catch {
    // Fall back to deterministic healthy node octet
  }
  return FALLBACK_NODE_OCTETS[0];
}

/**
 * Bypass the heavy 3.5-second nowgg.fun Three.js/Vanta/STUN launcher page by jumping straight
 * to the regional `<octet>.ip.nowgg.fun` cloud gaming node with partner params pre-applied.
 */
export async function resolveNowggDirectJump(
  req: Request,
  rawTarget: string
): Promise<{ proxyPath: string; targetUrl: string } | null> {
  try {
    const parsed = new URL(rawTarget);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'nowgg.fun' && host !== 'www.nowgg.fun') return null;
    if (!parsed.pathname.startsWith('/apps/')) return null;
    if (parsed.searchParams.get('launcher') === '1') return null;

    const requestedPrefix = (parsed.searchParams.get('prefix') || '').trim();
    const octet =
      OCTET_RE.test(requestedPrefix) && Number(requestedPrefix) >= 1 && Number(requestedPrefix) <= 254
        ? requestedPrefix
        : await resolveNowggIpOctet(req);

    const nodeOrigin = `https://${octet}.ip.nowgg.fun`;
    const nextParams = new URLSearchParams(parsed.searchParams);
    nextParams.delete('prefix');
    if (!nextParams.has('utm_source')) nextParams.set('utm_source', 'now.gg-partner');
    if (!nextParams.has('utm_medium')) nextParams.set('utm_medium', 'bot');
    if (!nextParams.has('utm_campaign')) nextParams.set('utm_campaign', 'carl');

    const qs = nextParams.toString();
    const encodedOrigin = encodeBase64Url(nodeOrigin);
    const suffix = `${parsed.pathname}${qs ? `?${qs}` : ''}`;
    return {
      proxyPath: `/p/${encodedOrigin}${suffix}`,
      targetUrl: `${nodeOrigin}${suffix}`,
    };
  } catch {
    return null;
  }
}

const BLOAT_TRACKER_HOSTS = new Set([
  'cmp.inmobi.com',
  'www.googletagmanager.com',
  'googletagmanager.com',
  'www.google-analytics.com',
  'google-analytics.com',
  'cdn.requestmetrics.com',
  'securepubads.g.doubleclick.net',
  'pagead2.googlesyndication.com',
  'tpc.googlesyndication.com',
]);

/**
 * Short-circuit heavy/blocking non-essential downloads for nowgg.fun sessions
 * (e.g. 17.6 MB uncached /loading.mp4 background video, GTM, InMobi GDPR consent wall, and ad networks).
 */
export function shouldShortCircuitNowggBloat(
  rawTarget: string,
  refererOrigin: string | null
): { status: number; contentType?: string; body?: string } | null {
  try {
    const parsed = new URL(rawTarget);
    const host = parsed.hostname.toLowerCase();
    const isNowggHost = /(?:^|\.)nowgg\.fun$/i.test(host);
    const isNowggReferer = Boolean(refererOrigin && /(?:^|\.)nowgg\.fun$/i.test(new URL(refererOrigin).hostname));

    if (isNowggHost && parsed.pathname.toLowerCase() === '/loading.mp4') {
      return { status: 204 };
    }
    if ((isNowggHost || isNowggReferer) && BLOAT_TRACKER_HOSTS.has(host)) {
      if (/\.js(?:$|\?)/i.test(parsed.pathname) || parsed.pathname.includes('gtm.js') || parsed.pathname.includes('gtag')) {
        return { status: 200, contentType: 'application/javascript; charset=utf-8', body: '/* trimmed */' };
      }
      return { status: 204 };
    }
  } catch {
    // Ignore parse failure
  }
  return null;
}

export function isCacheableNowggStaticAsset(rawTarget: string): boolean {
  try {
    const parsed = new URL(rawTarget);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;
    if (/\.ip\.nowgg\.fun$/i.test(host)) {
      return /\/_next\/static\/(?:chunks|css|media)\//i.test(path);
    }
    if (host === 'cdn.now.gg') {
      return /\.(?:css|js|woff2?|ttf|png|jpe?g|webp|svg|ico)$/i.test(path);
    }
  } catch {
    // Ignore
  }
  return false;
}

export function getCachedNowggAsset(cacheKey: string): StaticAssetEntry | null {
  const hit = NOWGG_STATIC_CACHE.get(cacheKey);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    NOWGG_STATIC_CACHE.delete(cacheKey);
    nowggStaticTotalBytes = Math.max(0, nowggStaticTotalBytes - hit.body.length);
    return null;
  }
  // Refresh LRU order
  NOWGG_STATIC_CACHE.delete(cacheKey);
  NOWGG_STATIC_CACHE.set(cacheKey, hit);
  return hit;
}

export function setCachedNowggAsset(
  cacheKey: string,
  entry: Omit<StaticAssetEntry, 'expiresAt'>
): void {
  if (entry.body.length > 2 * 1024 * 1024) return;
  const existing = NOWGG_STATIC_CACHE.get(cacheKey);
  if (existing) {
    nowggStaticTotalBytes = Math.max(0, nowggStaticTotalBytes - existing.body.length);
    NOWGG_STATIC_CACHE.delete(cacheKey);
  }
  while (
    NOWGG_STATIC_CACHE.size >= NOWGG_STATIC_MAX_ENTRIES ||
    nowggStaticTotalBytes + entry.body.length > NOWGG_STATIC_MAX_TOTAL_BYTES
  ) {
    const oldestKey = NOWGG_STATIC_CACHE.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = NOWGG_STATIC_CACHE.get(oldestKey);
    NOWGG_STATIC_CACHE.delete(oldestKey);
    if (oldest) {
      nowggStaticTotalBytes = Math.max(0, nowggStaticTotalBytes - oldest.body.length);
    }
  }
  NOWGG_STATIC_CACHE.set(cacheKey, {
    ...entry,
    expiresAt: Date.now() + NOWGG_STATIC_TTL_MS,
  });
  nowggStaticTotalBytes += entry.body.length;
}

const NOWGG_TURBO_CSS = `<style data-vela-nowgg-css="1">
  html, body {
    background: #0a0c10 !important;
    margin: 0 !important;
    padding: 0 !important;
  }
  header,
  #div-ad-app-page-leaderboard-container,
  .sc-978a7a9c-0,
  .sc-99639c35-0,
  .sc-f453a444-1,
  .sc-f453a444-2,
  .sc-5778dd3f-10,
  .sc-4e159119-0,
  [id*="div-gpt-ad"],
  [id*="inmobi"],
  .qc-cmp2-container {
    display: none !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }
  #__vela_ngg_bar {
    position: fixed;
    top: 10px;
    right: 10px;
    z-index: 2147483640;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
  }
  #__vela_ngg_toggle {
    background: rgba(11, 14, 20, 0.78);
    color: #e4e4e7;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 999px;
    padding: 5px 11px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    backdrop-filter: blur(10px);
    opacity: 0.55;
    transition: opacity 0.15s ease, background 0.15s ease;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  #__vela_ngg_toggle:hover,
  #__vela_ngg_bar.open #__vela_ngg_toggle {
    opacity: 1;
    background: rgba(15, 20, 29, 0.96);
  }
  #__vela_ngg_dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #10b981;
    display: inline-block;
  }
  #__vela_ngg_panel {
    display: none;
    background: rgba(11, 14, 20, 0.95);
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 12px;
    padding: 10px;
    width: 224px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(14px);
    color: #f4f4f5;
  }
  #__vela_ngg_bar.open #__vela_ngg_panel {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .vngg-label {
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #9ca3af;
    font-weight: 700;
    margin-top: 2px;
  }
  .vngg-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .vngg-btn {
    background: #1b2230;
    color: #f4f4f5;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 8px;
    padding: 6px 8px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    text-align: center;
  }
  .vngg-btn:hover {
    background: #273144;
    border-color: rgba(16, 185, 129, 0.5);
  }
  .vngg-btn.primary {
    background: #059669;
    border-color: #10b981;
    color: #fff;
  }
  .vngg-btn.primary:hover {
    background: #10b981;
  }
</style>`;

const NOWGG_TURBO_SCRIPT = `<script data-vela-nowgg-turbo="1">(function(){
  'use strict';
  if (window.__velaNowggTurboInit) return;
  window.__velaNowggTurboInit = 1;

  // 1. Preserve now.gg embedded partner session flags + zero-lag rewarded ad stub
  try {
    if (!sessionStorage.getItem('isEmbeddedFrame')) {
      sessionStorage.setItem('isEmbeddedFrame', 'skool');
      sessionStorage.setItem('partnerName', 'skool');
    }
  } catch(e){}

  var rectFn = function(){ return { width: 1280, height: 720 }; };
  var tudeStub = {
    cmd: { push: function(fn){ try { if (typeof fn === 'function') fn(); } catch(e){} return 1; } },
    setIdProfile: function(){},
    setPageTargeting: function(){},
    refreshAdsViaDivMappings: function(){},
    initCustomRewarded: function(opts){
      opts = opts || {};
      setTimeout(function(){ try { if (opts.onOpen) opts.onOpen({ target: { getBoundingClientRect: rectFn } }); } catch(e){} }, 120);
      setTimeout(function(){ try { if (opts.onRewardGranted) opts.onRewardGranted(); } catch(e){} }, 500);
      setTimeout(function(){ try { if (opts.onClose) opts.onClose({}); } catch(e){} }, 850);
      return Promise.resolve();
    }
  };
  try { window.tude = window.tude || tudeStub; } catch(e){}
  window.googletag = window.googletag || { cmd: [] };
  window.alert = function(){};

  // 2. Lightweight debounced DOM cleanup (replaces upstream 100ms/250ms full-DOM polling & TypeError spam)
  var lastClickAt = 0;
  var cleanupQueued = false;
  var proxyRetried = false;

  function runCleanup(){
    cleanupQueued = false;
    try {
      var logoutBtn = document.getElementById('ng-logout');
      if (logoutBtn) logoutBtn.remove();

      var headers = document.querySelectorAll('header');
      for (var h = 0; h < headers.length; h++) headers[h].remove();

      var h6s = document.querySelectorAll('h6');
      for (var i = 0; i < h6s.length; i++) {
        var btn = h6s[i].closest && h6s[i].closest('button');
        if (btn && /remove ads|upgrade|premium|ad-free/i.test(btn.textContent || '')) {
          btn.style.display = 'none';
        }
      }

      var now = Date.now();
      var actionEls = document.querySelectorAll('button, [role="button"]');
      for (var j = 0; j < actionEls.length; j++) {
        var el = actionEls[j];
        var txt = (el.textContent || '').trim();
        if (!txt || txt.length > 36) continue;
        if (/^(get more time|add more time|watch ad|continue playing)$/i.test(txt)) {
          if (now - lastClickAt > 4000) {
            lastClickAt = now;
            try { el.click(); } catch(e){}
          }
          el.style.display = 'none';
        } else if (/watch1ad|remove ads/i.test(txt)) {
          el.style.display = 'none';
        }
      }

      if (!proxyRetried) {
        var bodyTxt = document.body ? (document.body.innerText || '') : '';
        if (bodyTxt.indexOf('Unofficial proxy detected!') !== -1) {
          proxyRetried = true;
          var cur = location.href;
          var sep = cur.indexOf('?') === -1 ? '?' : '&';
          if (cur.indexOf('utm_source=now.gg-partner') === -1) {
            location.replace(cur + sep + 'utm_source=now.gg-partner&utm_medium=bot&utm_campaign=carl');
          } else {
            switchCloudNode();
          }
        }
      }
    } catch(e){}
  }

  function scheduleCleanup(){
    if (cleanupQueued) return;
    cleanupQueued = true;
    setTimeout(runCleanup, 450);
  }

  // 3. Node rotation & quality presets
  var NODE_OCTETS = ['34', '73', '104', '142', '66', '98', '24', '52'];
  function getCurrentNodeOctet(){
    try {
      var seg = location.pathname.split('/')[2] || '';
      var pad = seg.replace(/-/g, '+').replace(/_/g, '/');
      while (pad.length % 4) pad += '=';
      var orig = atob(pad);
      var m = orig.match(/^https?:\\/\\/(\\d{1,3})\\.ip\\.nowgg\\.fun$/i);
      return m ? m[1] : '34';
    } catch(e){ return '34'; }
  }
  function encodeB64Url(str){
    return btoa(str).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
  }
  function navigateNode(octet, extraParams){
    var parts = location.pathname.split('/');
    var restPath = '/' + parts.slice(3).join('/');
    if (!restPath || restPath === '/') restPath = '/apps/a/19900/b.html';
    var sp = new URLSearchParams(location.search);
    sp.set('utm_source', 'now.gg-partner');
    sp.set('utm_medium', 'bot');
    sp.set('utm_campaign', 'carl');
    if (extraParams) {
      Object.keys(extraParams).forEach(function(k){
        if (extraParams[k] === null) sp.delete(k);
        else sp.set(k, String(extraParams[k]));
      });
    }
    var nextOrigin = 'https://' + octet + '.ip.nowgg.fun';
    location.href = '/p/' + encodeB64Url(nextOrigin) + restPath + '?' + sp.toString();
  }
  function switchCloudNode(){
    var cur = getCurrentNodeOctet();
    var idx = NODE_OCTETS.indexOf(cur);
    var next = NODE_OCTETS[(idx + 1) % NODE_OCTETS.length];
    navigateNode(next, null);
  }

  // 4. Prevent accidental scrolling when playing with keyboard
  window.addEventListener('keydown', function(e){
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      if (document.querySelector('video, canvas')) {
        e.preventDefault();
      }
    }
  }, { passive: false });

  // 5. Sleek collapsible Turbo Controls pill
  function mountTurboControls(){
    if (!document.body || document.getElementById('__vela_ngg_bar')) return;
    var bar = document.createElement('div');
    bar.id = '__vela_ngg_bar';

    var toggle = document.createElement('button');
    toggle.id = '__vela_ngg_toggle';
    toggle.type = 'button';
    var dot = document.createElement('span');
    dot.id = '__vela_ngg_dot';
    var label = document.createElement('span');
    label.textContent = 'Node ' + getCurrentNodeOctet();
    toggle.appendChild(dot);
    toggle.appendChild(label);
    toggle.addEventListener('click', function(){ bar.classList.toggle('open'); });

    var panel = document.createElement('div');
    panel.id = '__vela_ngg_panel';

    function addLabel(txt){
      var l = document.createElement('div');
      l.className = 'vngg-label';
      l.textContent = txt;
      panel.appendChild(l);
    }
    function makeBtn(txt, cls, onClick){
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'vngg-btn' + (cls ? ' ' + cls : '');
      b.textContent = txt;
      b.addEventListener('click', onClick);
      return b;
    }

    addLabel('Stream Quality');
    var qRow1 = document.createElement('div');
    qRow1.className = 'vngg-row';
    qRow1.appendChild(makeBtn('720p 60fps', '', function(){
      navigateNode(getCurrentNodeOctet(), { maxFps: 60, framebufferSizeWidth: 1280, framebufferSizeHeight: 720 });
    }));
    qRow1.appendChild(makeBtn('720p 30fps', '', function(){
      navigateNode(getCurrentNodeOctet(), { maxFps: 30, framebufferSizeWidth: 1280, framebufferSizeHeight: 720 });
    }));
    panel.appendChild(qRow1);

    var qRow2 = document.createElement('div');
    qRow2.className = 'vngg-row';
    qRow2.appendChild(makeBtn('480p Fast', '', function(){
      navigateNode(getCurrentNodeOctet(), { maxFps: 30, framebufferSizeWidth: 854, framebufferSizeHeight: 480 });
    }));
    qRow2.appendChild(makeBtn('Auto', '', function(){
      navigateNode(getCurrentNodeOctet(), { maxFps: null, framebufferSizeWidth: null, framebufferSizeHeight: null });
    }));
    panel.appendChild(qRow2);

    addLabel('Cloud Session');
    var sRow = document.createElement('div');
    sRow.className = 'vngg-row';
    sRow.appendChild(makeBtn('Switch Node', 'primary', switchCloudNode));
    sRow.appendChild(makeBtn('Reload', '', function(){ location.reload(); }));
    panel.appendChild(sRow);

    panel.appendChild(makeBtn('Fullscreen', '', function(){
      bar.classList.remove('open');
      try {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen();
        else document.exitFullscreen();
      } catch(e){}
    }));

    bar.appendChild(toggle);
    bar.appendChild(panel);
    document.body.appendChild(bar);
  }

  function boot(){
    runCleanup();
    mountTurboControls();
    if (typeof MutationObserver !== 'undefined' && document.body) {
      var obs = new MutationObserver(scheduleCleanup);
      obs.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();</script>`;

export function optimizeNowggGameHtml(html: string, parsedFinal: URL): string {
  if (!/\.ip\.nowgg\.fun$/i.test(parsedFinal.hostname)) {
    return html;
  }

  let out = html;

  // 1. Strip Google Tag Manager, gtag, and InMobi GDPR consent scripts
  out = out.replace(/<script\b[^>]*googletagmanager\.com[^>]*>[\s\S]*?<\/script>/gi, '');
  out = out.replace(/<noscript\b[^>]*>[\s\S]*?googletagmanager\.com[\s\S]*?<\/noscript>/gi, '');
  out = out.replace(/<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?cmp\.inmobi\.com(?:(?!<\/script>)[\s\S])*?<\/script>/gi, '');

  // 2. Strip the 2 CPU-thrashing upstream inline scripts (__nggTudeStub 250ms DOM poll & frogiesarcade 100ms TypeError loop)
  out = out.replace(
    /<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?__nggTudeStub(?:(?!<\/script>)[\s\S])*?<\/script>/gi,
    ''
  );
  out = out.replace(
    /<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?frogiesarcade\.net(?:(?!<\/script>)[\s\S])*?<\/script>/gi,
    ''
  );

  // 3. Remove 17.6 MB /loading.mp4 launch video reference inside __NEXT_DATA__ and hero <video> <source>
  out = out.replace(/"launchVideo"\s*:\s*"\/loading\.mp4"/g, '"launchVideo":""');
  out = out.replace(/<source\b[^>]*\/loading\.mp4[^>]*>/gi, '');

  // 4. Inject frame-0 anti-ad CSS + zero-error Turbo optimizer script
  const injection = `${NOWGG_TURBO_CSS}\n${NOWGG_TURBO_SCRIPT}`;
  if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, (m) => `${m}\n${injection}`);
  } else {
    out = `${injection}\n${out}`;
  }

  return out;
}
