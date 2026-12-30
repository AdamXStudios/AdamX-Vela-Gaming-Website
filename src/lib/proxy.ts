import type { BookmarkItem, CloakPreset, SearchEngineId, SearchEngineOption } from '../types';

export const SEARCH_ENGINES: SearchEngineOption[] = [
  {
    id: 'vela',
    name: 'Vela Search',
    description: 'Built-in CAPTCHA-free web search with direct proxy links (Recommended)',
    buildUrl: (q) => `/api/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'bing',
    name: 'Bing',
    description: 'Full Microsoft web search results through the Vela proxy',
    buildUrl: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'wikipedia',
    name: 'Wikipedia',
    description: 'Direct encyclopedia lookup and article browsing',
    buildUrl: (q) => `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}`,
  },
  {
    id: 'google',
    name: 'Google',
    description: 'Standard Google web search query',
    buildUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    description: 'DuckDuckGo HTML search endpoint',
    buildUrl: (q) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'brave',
    name: 'Brave Search',
    description: 'Independent privacy-first web index',
    buildUrl: (q) => `https://search.brave.com/search?q=${encodeURIComponent(q)}`,
  },
];

export function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const YT_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

function resolveYoutubeToLocalHub(targetUrl: string): string | null {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host !== 'youtube.com' &&
      host !== 'www.youtube.com' &&
      host !== 'm.youtube.com' &&
      host !== 'youtu.be'
    ) {
      return null;
    }
    if (parsed.searchParams.get('raw_proxy') === '1') return null;

    const vid =
      host === 'youtu.be'
        ? parsed.pathname.replace(/^\/+/, '').split('/')[0] || ''
        : parsed.searchParams.get('v') ||
          parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})(?:[/?#]|$)/)?.[1] ||
          '';
    if (YT_VIDEO_ID_RE.test(vid)) {
      return `/api/yt?v=${encodeURIComponent(vid)}`;
    }
    if (parsed.pathname.toLowerCase() === '/results') {
      const q = (parsed.searchParams.get('search_query') || parsed.searchParams.get('q') || '').trim();
      return q ? `/api/yt?q=${encodeURIComponent(q)}` : '/api/yt';
    }
    const handleMatch = parsed.pathname.match(/^\/@([^/?#]+)/);
    if (handleMatch?.[1]) {
      return `/api/yt?q=${encodeURIComponent(decodeURIComponent(handleMatch[1]))}`;
    }
    return '/api/yt';
  } catch {
    return null;
  }
}

export function buildProxyFrameUrl(targetUrl: string): string {
  if (targetUrl.startsWith('/api/search') || targetUrl.startsWith('/api/yt')) {
    return targetUrl;
  }
  const ytLocal = resolveYoutubeToLocalHub(targetUrl);
  if (ytLocal) {
    return ytLocal;
  }
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return `/api/proxy?u=${encodeBase64Url(targetUrl)}`;
    }
    const encodedOrigin = encodeBase64Url(parsed.origin);
    const pathname = parsed.pathname.startsWith('/')
      ? parsed.pathname
      : `/${parsed.pathname}`;
    return `/p/${encodedOrigin}${pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return `/api/proxy?u=${encodeBase64Url(targetUrl)}`;
  }
}

export function resolveInputToUrl(rawInput: string, engineId: SearchEngineId): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('/api/search') || trimmed.startsWith('/api/yt')) {
    return trimmed;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  // Domain-like pattern without spaces (e.g., example.com, news.ycombinator.com/newest)
  if (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  const engine = SEARCH_ENGINES.find((e) => e.id === engineId) ?? SEARCH_ENGINES[0];
  return engine.buildUrl(trimmed);
}

export function extractDisplayDomain(url: string): string {
  if (!url) return 'New Tab';
  if (url.startsWith('/api/search')) {
    try {
      const parsed = new URL(url, 'https://vela.local');
      const q = parsed.searchParams.get('q');
      return q ? `Search: ${q}` : 'Vela Search';
    } catch {
      return 'Vela Search';
    }
  }
  if (url.startsWith('/api/yt')) {
    try {
      const parsed = new URL(url, 'https://vela.local');
      const q = parsed.searchParams.get('q');
      return q ? `YouTube: ${q}` : 'YouTube';
    } catch {
      return 'YouTube';
    }
  }
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const DEFAULT_BOOKMARKS: BookmarkItem[] = [
  {
    id: 'bm-bing',
    title: 'Bing Search',
    url: 'https://www.bing.com/',
    category: 'Search',
    description: 'Fast web search via proxy',
  },
  {
    id: 'bm-wiki',
    title: 'Wikipedia',
    url: 'https://en.wikipedia.org/wiki/Main_Page',
    category: 'Reference',
    description: 'Free global encyclopedia',
  },
  {
    id: 'bm-hn',
    title: 'Hacker News',
    url: 'https://news.ycombinator.com/',
    category: 'Tech',
    description: 'Engineering & startup discussions',
  },
  {
    id: 'bm-github',
    title: 'GitHub Explore',
    url: 'https://github.com/explore',
    category: 'Developer',
    description: 'Open-source repositories & code',
  },
  {
    id: 'bm-mdn',
    title: 'MDN Web Docs',
    url: 'https://developer.mozilla.org/en-US/',
    category: 'Developer',
    description: 'Web standards documentation',
  },
  {
    id: 'bm-gutenberg',
    title: 'Project Gutenberg',
    url: 'https://www.gutenberg.org/',
    category: 'Reference',
    description: '70,000+ free classic eBooks',
  },
];

export const CURATED_APPS: BookmarkItem[] = [
  {
    id: 'app-roblox-nowgg',
    title: 'Roblox (Cloud)',
    url: 'https://nowgg.fun/apps/a/19900/b.html',
    category: 'Gaming',
    description: 'Turbo-optimized Roblox cloud play with instant launch, ad cleanup, and node switching.',
  },
  {
    id: 'app-youtube',
    title: 'YouTube',
    url: 'https://www.youtube.com/',
    category: 'Media',
    description: 'CAPTCHA-free YouTube search, trending videos, and instant HD playback.',
  },
  {
    id: 'app-bing',
    title: 'Bing Search',
    url: 'https://www.bing.com/',
    category: 'Search',
    description: 'Fast, reliable web search routed directly through the Vela proxy.',
  },
  {
    id: 'app-wiki',
    title: 'Wikipedia',
    url: 'https://en.wikipedia.org/wiki/Main_Page',
    category: 'Reference',
    description: 'Full encyclopedia with clean article formatting and instant search.',
  },
  {
    id: 'app-wiktionary',
    title: 'Wiktionary',
    url: 'https://en.wiktionary.org/wiki/Wiktionary:Main_Page',
    category: 'Reference',
    description: 'Multilingual dictionary, etymology, and thesaurus reference.',
  },
  {
    id: 'app-hn',
    title: 'Hacker News',
    url: 'https://news.ycombinator.com/',
    category: 'Community',
    description: 'Daily technology news, launches, and engineering discussions.',
  },
  {
    id: 'app-lobsters',
    title: 'Lobsters',
    url: 'https://lobste.rs/',
    category: 'Community',
    description: 'Computing-focused link aggregation and technical commentary.',
  },
  {
    id: 'app-github',
    title: 'GitHub',
    url: 'https://github.com/trending',
    category: 'Developer',
    description: 'Browse trending repositories, READMEs, and open-source releases.',
  },
  {
    id: 'app-mdn',
    title: 'MDN Web Docs',
    url: 'https://developer.mozilla.org/en-US/',
    category: 'Developer',
    description: 'Complete HTML, CSS, JavaScript, and Web API references.',
  },
  {
    id: 'app-fern',
    title: 'Fern Docs',
    url: 'https://buildwithfern.com/learn',
    category: 'Developer',
    description: 'Modern API documentation and SDK developer guides.',
  },
  {
    id: 'app-arxiv',
    title: 'arXiv Research',
    url: 'https://arxiv.org/',
    category: 'Study',
    description: 'Open-access scholarly preprints in computer science, math, and physics.',
  },
  {
    id: 'app-gutenberg',
    title: 'Project Gutenberg',
    url: 'https://www.gutenberg.org/',
    category: 'Study',
    description: 'Public domain digital library of literature and reference works.',
  },
  {
    id: 'app-npr',
    title: 'NPR Text',
    url: 'https://text.npr.org/',
    category: 'News',
    description: 'Ultra-fast, distraction-free daily world and science news.',
  },
  {
    id: 'app-cnn-lite',
    title: 'CNN Lite',
    url: 'https://lite.cnn.com/',
    category: 'News',
    description: 'Low-bandwidth headline news feed with instant loading.',
  },
];

function svgToDataUri(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const CLOAK_PRESETS: CloakPreset[] = [
  {
    id: 'vela',
    label: 'Vela (Default)',
    title: 'Vela — Web Proxy & Arcade',
    faviconSvg: svgToDataUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0A0C10"/><path d="M9 9l7 15 7-15h-3.6L16 17.5 12.6 9H9z" fill="#10B981"/></svg>`
    ),
  },
  {
    id: 'classroom',
    label: 'Google Classroom',
    title: 'Classes',
    faviconSvg: svgToDataUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#1E8E3E"/><rect x="5" y="7" width="22" height="18" rx="2" fill="#0F9D58" stroke="#F4B400" stroke-width="2"/><circle cx="16" cy="14" r="3" fill="#fff"/><path d="M11 21c0-2.5 2.2-4 5-4s5 1.5 5 4" fill="#fff"/></svg>`
    ),
  },
  {
    id: 'drive',
    label: 'Google Drive',
    title: 'My Drive - Google Drive',
    faviconSvg: svgToDataUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#fff"/><path d="M11 6h10l7 12h-10z" fill="#FBBC04"/><path d="M4 18l7-12 5 9-7 11z" fill="#0F9D58"/><path d="M9 26l5-8h14l-5 8z" fill="#4285F4"/></svg>`
    ),
  },
  {
    id: 'docs',
    label: 'Google Docs',
    title: 'Untitled document - Google Docs',
    faviconSvg: svgToDataUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="6" y="3" width="20" height="26" rx="3" fill="#4285F4"/><rect x="10" y="11" width="12" height="2" rx="1" fill="#fff"/><rect x="10" y="16" width="12" height="2" rx="1" fill="#fff"/><rect x="10" y="21" width="8" height="2" rx="1" fill="#fff"/></svg>`
    ),
  },
  {
    id: 'canvas',
    label: 'Canvas LMS',
    title: 'Dashboard',
    faviconSvg: svgToDataUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#fff"/><circle cx="16" cy="16" r="10" fill="none" stroke="#E13F2B" stroke-width="4" stroke-dasharray="6 4"/></svg>`
    ),
  },
  {
    id: 'desmos',
    label: 'Desmos Graphing',
    title: 'Desmos | Graphing Calculator',
    faviconSvg: svgToDataUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#1F7A3E"/><path d="M7 22c4-10 8-10 10-4s4 6 8-8" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/></svg>`
    ),
  },
];

export const CHEMISTRY_DISGUISE_EMAIL = '462642@bsd48.org';

export function isChemistryDisguiseEmail(email?: string | null): boolean {
  return String(email || '').trim().toLowerCase() === CHEMISTRY_DISGUISE_EMAIL;
}

export const CHEMISTRY_CLOAK_FAVICON = svgToDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#0F766E"/><path d="M13 6h6v2h-1v5.2l5.8 9.6A2 2 0 0 1 22.1 26H9.9a2 2 0 0 1-1.7-3.2L14 13.2V8h-1V6z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M10.8 20.5h10.4l1.5 2.5a.8.8 0 0 1-.7 1.2H10a.8.8 0 0 1-.7-1.2l1.5-2.5z" fill="#5EEAD4"/></svg>`
);

export function applyTabCloak(title: string, faviconDataUri: string): void {
  document.title = title;
  let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.href = faviconDataUri;
}
