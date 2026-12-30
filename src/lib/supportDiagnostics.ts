import { domToJpeg } from 'modern-screenshot';

export type DiagnosticSeverity = 'critical' | 'warning' | 'info';

export interface CapturedScreenshot {
  id: string;
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
  source: 'workspace' | 'screen' | 'auto-error' | 'upload' | 'paste';
  capturedAt: number;
  label: string;
}

export interface RuntimeErrorEvent {
  id: string;
  kind: 'js_error' | 'promise_rejection' | 'console_error' | 'network_error' | 'resource_error';
  message: string;
  source?: string;
  status?: number;
  timestamp: number;
  autoScreenshot?: CapturedScreenshot | null;
}

export interface AutoDetectedProblem {
  id: string;
  severity: DiagnosticSeverity;
  title: string;
  detail: string;
  category:
    | 'proxy_site'
    | 'games'
    | 'account_whitelist'
    | 'stealth_setup'
    | 'chat_polls'
    | 'bug_report'
    | 'other';
  fixActionId?: SupportRepairActionId;
  fixLabel?: string;
  detectedAt: number;
}

export type SupportRepairActionId =
  | 'reset_proxy_session'
  | 'switch_proxy_direct'
  | 'switch_proxy_sw'
  | 'clear_stale_cache'
  | 'resync_access'
  | 'reset_ui_prefs'
  | 'open_browser'
  | 'open_games'
  | 'open_proxys'
  | 'open_chat'
  | 'open_settings'
  | 'start_tutorial'
  | 'toggle_theme'
  | 'reload_app';

export interface ClientDiagnosticsSnapshot {
  capturedAt: number;
  online: boolean;
  pathname: string;
  viewport: string;
  theme: 'dark' | 'light';
  proxyMode: string;
  serviceWorkerActive: boolean;
  localStorageKeys: number;
  localStorageApproxKb: number;
  connectionType: string;
  recentErrors: Array<{
    kind: RuntimeErrorEvent['kind'];
    message: string;
    source?: string;
    status?: number;
    timestamp: number;
  }>;
  detectedProblems: AutoDetectedProblem[];
}

const MAX_RECORDED_ERRORS = 25;
const AUTO_SNAP_COOLDOWN_MS = 20_000;

let initialized = false;
let lastAutoSnapAt = 0;
let latestAutoErrorShot: CapturedScreenshot | null = null;
const recordedErrors: RuntimeErrorEvent[] = [];
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeDiagnostics(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function shouldIgnoreNoise(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('vite') && lower.includes('websocket') ||
    lower.includes('hmr') ||
    lower.includes('resizeobserver loop') ||
    lower.includes('script error.') && message.trim().length <= 15 ||
    lower.includes('extension://')
  );
}

function makeShotId(): string {
  return `shot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

async function maybeCaptureAutoErrorShot(reason: string): Promise<CapturedScreenshot | null> {
  if (typeof document === 'undefined' || !document.body) return null;
  const now = Date.now();
  if (now - lastAutoSnapAt < AUTO_SNAP_COOLDOWN_MS) {
    return latestAutoErrorShot;
  }
  lastAutoSnapAt = now;
  try {
    const shot = await captureWorkspaceScreenshot({
      source: 'auto-error',
      label: `Auto-captured on error: ${reason.slice(0, 48)}`,
      quality: 0.68,
      maxWidth: 1024,
    });
    latestAutoErrorShot = shot;
    notifyListeners();
    return shot;
  } catch {
    return null;
  }
}

function recordError(
  event: Omit<RuntimeErrorEvent, 'id' | 'timestamp'>,
  captureSnapshotOnSevere = false
) {
  const cleanMessage = String(event.message || '').trim().slice(0, 400);
  if (!cleanMessage || shouldIgnoreNoise(cleanMessage)) return;

  // Deduplicate identical errors within 4 seconds
  const now = Date.now();
  const prev = recordedErrors[0];
  if (
    prev &&
    prev.kind === event.kind &&
    prev.message === cleanMessage &&
    now - prev.timestamp < 4000
  ) {
    return;
  }

  const entry: RuntimeErrorEvent = {
    id: `err_${now}_${Math.random().toString(36).slice(2, 6)}`,
    kind: event.kind,
    message: cleanMessage,
    source: event.source ? String(event.source).slice(0, 180) : undefined,
    status: event.status,
    timestamp: now,
    autoScreenshot: null,
  };

  recordedErrors.unshift(entry);
  if (recordedErrors.length > MAX_RECORDED_ERRORS) {
    recordedErrors.length = MAX_RECORDED_ERRORS;
  }
  notifyListeners();

  if (captureSnapshotOnSevere) {
    void maybeCaptureAutoErrorShot(cleanMessage).then((shot) => {
      if (shot) {
        entry.autoScreenshot = shot;
        notifyListeners();
      }
    });
  }
}

export function initSupportDiagnostics(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener(
    'error',
    (evt) => {
      if (evt instanceof ErrorEvent && evt.message) {
        const loc = evt.filename
          ? `${evt.filename.split('/').pop()}:${evt.lineno || 0}`
          : undefined;
        recordError(
          {
            kind: 'js_error',
            message: evt.message,
            source: loc,
          },
          true
        );
        return;
      }
      const target = evt.target as HTMLElement | null;
      if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK' || target.tagName === 'IFRAME')) {
        const src =
          (target as HTMLScriptElement).src ||
          (target as HTMLLinkElement).href ||
          (target as HTMLIFrameElement).src ||
          '';
        if (src && !src.startsWith('chrome-extension://')) {
          recordError(
            {
              kind: 'resource_error',
              message: `Failed to load ${target.tagName.toLowerCase()} resource`,
              source: src.slice(0, 160),
            },
            false
          );
        }
      }
    },
    true
  );

  window.addEventListener('unhandledrejection', (evt) => {
    const reason = evt.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
        ? reason
        : 'Unhandled promise rejection';
    recordError(
      {
        kind: 'promise_rejection',
        message: msg,
      },
      true
    );
  });

  try {
    const origConsoleError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
      origConsoleError(...args);
      try {
        const joined = args
          .map((a) => {
            if (a instanceof Error) return a.message;
            if (typeof a === 'string') return a;
            try {
              return JSON.stringify(a);
            } catch {
              return String(a);
            }
          })
          .join(' ')
          .trim();
        if (joined) {
          recordError(
            {
              kind: 'console_error',
              message: joined.slice(0, 320),
            },
            false
          );
        }
      } catch {
        // Never break console.error
      }
    };
  } catch {
    // Ignore if console.error is non-writable in this environment
  }

  let fetchPatched = false;
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    const wrappedFetch = async (
      input: RequestInfo | URL,
      init?: RequestInit
    ): Promise<Response> => {
      const urlStr =
        typeof input === 'string'
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;
      const shouldTrack =
        urlStr.startsWith('/api/') || urlStr.startsWith(`${window.location.origin}/api/`);
      const isDiagSelf =
        urlStr.includes('/api/helpdesk/diagnostics') ||
        urlStr.includes('/api/game-diag') ||
        urlStr.includes('/api/tnmn-diag');

      try {
        const resp = await origFetch(input, init);
        if (shouldTrack && !isDiagSelf && resp.status >= 400) {
          // Skip expected 401/403 staff verification probes on public routes
          const isAuthProbe =
            (resp.status === 401 || resp.status === 403) &&
            (urlStr.includes('/api/staff/') || urlStr.includes('/api/admin/'));
          if (!isAuthProbe) {
            const cleanUrl = urlStr.replace(window.location.origin, '').split('?')[0];
            recordError(
              {
                kind: 'network_error',
                message: `API request failed (HTTP ${resp.status}) on ${cleanUrl}`,
                source: cleanUrl,
                status: resp.status,
              },
              resp.status >= 500
            );
          }
        }
        return resp;
      } catch (err) {
        if (shouldTrack && !isDiagSelf) {
          const isAbort = err instanceof DOMException && err.name === 'AbortError';
          if (!isAbort) {
            const cleanUrl = urlStr.replace(window.location.origin, '').split('?')[0];
            recordError(
              {
                kind: 'network_error',
                message: `Network error calling ${cleanUrl}: ${
                  err instanceof Error ? err.message : 'Connection failed'
                }`,
                source: cleanUrl,
              },
              false
            );
          }
        }
        throw err;
      }
    };

    try {
      const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
      const canAssignDirectly =
        !desc || (desc.writable === true && !desc.get) || typeof desc.set === 'function';
      if (canAssignDirectly) {
        window.fetch = wrappedFetch;
        fetchPatched = true;
      } else if (desc.configurable) {
        Object.defineProperty(window, 'fetch', {
          value: wrappedFetch,
          writable: true,
          configurable: true,
        });
        fetchPatched = true;
      }
    } catch {
      fetchPatched = false;
    }
  }

  // Fallback for sandboxed/iframe runtimes where window.fetch is getter-only and non-configurable
  if (!fetchPatched && typeof PerformanceObserver !== 'undefined') {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const res = entry as PerformanceResourceTiming & { responseStatus?: number };
          const status = typeof res.responseStatus === 'number' ? res.responseStatus : 0;
          if (status < 400) continue;
          const urlStr = String(res.name || '');
          const isApi = urlStr.startsWith(`${window.location.origin}/api/`);
          if (!isApi) continue;
          const isDiagSelf =
            urlStr.includes('/api/helpdesk/diagnostics') ||
            urlStr.includes('/api/game-diag') ||
            urlStr.includes('/api/tnmn-diag');
          if (isDiagSelf) continue;
          const isAuthProbe =
            (status === 401 || status === 403) &&
            (urlStr.includes('/api/staff/') || urlStr.includes('/api/admin/'));
          if (isAuthProbe) continue;

          const cleanUrl = urlStr.replace(window.location.origin, '').split('?')[0];
          recordError(
            {
              kind: 'network_error',
              message: `API request failed (HTTP ${status}) on ${cleanUrl}`,
              source: cleanUrl,
              status,
            },
            status >= 500
          );
        }
      });
      observer.observe({ type: 'resource', buffered: false });
    } catch {
      // Ignore if PerformanceObserver resource monitoring is unavailable
    }
  }

  window.addEventListener('online', notifyListeners);
  window.addEventListener('offline', notifyListeners);
}

export function getRecordedErrors(): RuntimeErrorEvent[] {
  return [...recordedErrors];
}

export function getLatestAutoErrorScreenshot(): CapturedScreenshot | null {
  return latestAutoErrorShot;
}

export function clearRecordedErrors(): void {
  recordedErrors.length = 0;
  latestAutoErrorShot = null;
  notifyListeners();
}

function resizeDataUrlToJpeg(
  sourceDataUrl: string,
  maxWidth: number,
  quality: number
): Promise<{ dataUrl: string; base64: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#0A0C10';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const base64 = dataUrl.split(',')[1] || '';
      resolve({ dataUrl, base64, width: w, height: h });
    };
    img.onerror = () => reject(new Error('Failed to decode screenshot image'));
    img.src = sourceDataUrl;
  });
}

export async function captureWorkspaceScreenshot(opts?: {
  source?: CapturedScreenshot['source'];
  label?: string;
  quality?: number;
  maxWidth?: number;
  targetElement?: HTMLElement | null;
}): Promise<CapturedScreenshot> {
  const target = opts?.targetElement || document.getElementById('root') || document.body;
  if (!target) {
    throw new Error('Could not find workspace viewport to capture.');
  }

  const rawDataUrl = await domToJpeg(target, {
    quality: opts?.quality ?? 0.8,
    scale: Math.min(window.devicePixelRatio || 1, 1.5),
    backgroundColor: document.documentElement.classList.contains('dark')
      ? '#0A0C10'
      : '#FAFAFA',
    filter: (node) => {
      if (node instanceof HTMLElement && node.dataset.screenshotIgnore === 'true') {
        return false;
      }
      return true;
    },
  });

  const resized = await resizeDataUrlToJpeg(
    rawDataUrl,
    opts?.maxWidth ?? 1280,
    opts?.quality ?? 0.78
  );

  return {
    id: makeShotId(),
    dataUrl: resized.dataUrl,
    base64: resized.base64,
    mimeType: 'image/jpeg',
    width: resized.width,
    height: resized.height,
    source: opts?.source ?? 'workspace',
    capturedAt: Date.now(),
    label: opts?.label ?? 'Workspace Error Snapshot',
  };
}

export async function captureScreenOrTabScreenshot(): Promise<CapturedScreenshot> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
    throw new Error(
      'Screen capture is blocked by this browser. Use "Snap App Screen" or paste a screenshot with Ctrl+V.'
    );
  }

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 15 },
    audio: false,
  });

  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();

    // Wait a brief moment for the first decoded frame
    await new Promise((r) => window.setTimeout(r, 180));

    const srcW = video.videoWidth || 1280;
    const srcH = video.videoHeight || 720;
    const scale = srcW > 1440 ? 1440 / srcW : 1;
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas capture unavailable.');
    ctx.drawImage(video, 0, 0, w, h);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const base64 = dataUrl.split(',')[1] || '';

    return {
      id: makeShotId(),
      dataUrl,
      base64,
      mimeType: 'image/jpeg',
      width: w,
      height: h,
      source: 'screen',
      capturedAt: Date.now(),
      label: 'Live Tab / Screen Capture',
    };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

export async function screenshotFromFileOrBlob(
  blob: Blob,
  source: 'upload' | 'paste' = 'upload',
  label?: string
): Promise<CapturedScreenshot> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(blob);
  });

  const resized = await resizeDataUrlToJpeg(rawUrl, 1440, 0.82);
  return {
    id: makeShotId(),
    dataUrl: resized.dataUrl,
    base64: resized.base64,
    mimeType: 'image/jpeg',
    width: resized.width,
    height: resized.height,
    source,
    capturedAt: Date.now(),
    label: label || (source === 'paste' ? 'Pasted Screenshot' : 'Uploaded Error Screenshot'),
  };
}

function estimateLocalStorageStats(): { keys: number; approxKb: number; proxyMode: string } {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { keys: 0, approxKb: 0, proxyMode: 'unknown' };
  }
  let chars = 0;
  let proxyMode = 'direct';
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i) || '';
      const v = window.localStorage.getItem(k) || '';
      chars += k.length + v.length;
      if (k.includes('proxy') && (v.includes('sw') || v.includes('direct'))) {
        proxyMode = v.includes('sw') ? 'service-worker' : 'direct';
      }
    }
    const prefsRaw = window.localStorage.getItem('vela_preferences');
    if (prefsRaw) {
      const parsed = JSON.parse(prefsRaw) as { proxyMode?: string; transport?: string };
      if (parsed.proxyMode) proxyMode = parsed.proxyMode;
      else if (parsed.transport) proxyMode = parsed.transport;
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    keys: window.localStorage.length,
    approxKb: Math.round((chars * 2) / 1024),
    proxyMode,
  };
}

export function collectClientDiagnostics(): ClientDiagnosticsSnapshot {
  const now = Date.now();
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const theme: 'dark' | 'light' =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light';
  const serviceWorkerActive = Boolean(
    typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      navigator.serviceWorker.controller
  );
  const storage = estimateLocalStorageStats();
  const navConn = (
    navigator as Navigator & {
      connection?: { effectiveType?: string; downlink?: number };
    }
  ).connection;
  const connectionType = navConn?.effectiveType
    ? `${navConn.effectiveType}${navConn.downlink ? ` (${navConn.downlink} Mbps)` : ''}`
    : online
    ? 'online'
    : 'offline';

  const problems: AutoDetectedProblem[] = [];

  if (!online) {
    problems.push({
      id: 'prob_offline',
      severity: 'critical',
      title: 'Browser is offline',
      detail: 'No active internet connection detected. Proxy, Chat, Games, and Support require network access.',
      category: 'proxy_site',
      detectedAt: now,
    });
  }

  // Group recent errors from the last 10 minutes
  const recentWindow = recordedErrors.filter((e) => now - e.timestamp < 10 * 60_000);
  const networkErrors = recentWindow.filter((e) => e.kind === 'network_error');
  const runtimeErrors = recentWindow.filter(
    (e) => e.kind === 'js_error' || e.kind === 'promise_rejection'
  );
  const resourceErrors = recentWindow.filter((e) => e.kind === 'resource_error');

  if (runtimeErrors.length > 0) {
    const latest = runtimeErrors[0];
    problems.push({
      id: `prob_runtime_${latest.id}`,
      severity: 'critical',
      title: `App runtime error detected (${runtimeErrors.length})`,
      detail: latest.message,
      category: 'bug_report',
      fixActionId: 'clear_stale_cache',
      fixLabel: 'Clear Stale Cache',
      detectedAt: latest.timestamp,
    });
  }

  if (networkErrors.length > 0) {
    const latest = networkErrors[0];
    const isProxy = (latest.source || '').includes('proxy');
    const isChat = (latest.source || '').includes('chat');
    const isGames = (latest.source || '').includes('game') || (latest.source || '').includes('zone');
    problems.push({
      id: `prob_net_${latest.id}`,
      severity: (latest.status ?? 500) >= 500 ? 'critical' : 'warning',
      title: `Failed server request (${latest.status ? `HTTP ${latest.status}` : 'Network'})`,
      detail: latest.message,
      category: isProxy ? 'proxy_site' : isChat ? 'chat_polls' : isGames ? 'games' : 'bug_report',
      fixActionId: isProxy ? 'reset_proxy_session' : 'resync_access',
      fixLabel: isProxy ? 'Reset Proxy Session' : 'Re-Sync Connection',
      detectedAt: latest.timestamp,
    });
  }

  if (resourceErrors.length > 0) {
    const latest = resourceErrors[0];
    problems.push({
      id: `prob_res_${latest.id}`,
      severity: 'warning',
      title: `Blocked or missing page resource (${resourceErrors.length})`,
      detail: `${latest.message}${latest.source ? ` (${latest.source})` : ''}`,
      category: 'proxy_site',
      fixActionId: 'switch_proxy_direct',
      fixLabel: 'Switch to Direct Proxy',
      detectedAt: latest.timestamp,
    });
  }

  if (storage.approxKb > 3500) {
    problems.push({
      id: 'prob_storage_heavy',
      severity: 'warning',
      title: `Browser storage nearly full (${storage.approxKb} KB)`,
      detail: 'Heavy cached data can cause game saves or settings to fail silently.',
      category: 'games',
      fixActionId: 'clear_stale_cache',
      fixLabel: 'Clean Stale Cache',
      detectedAt: now,
    });
  }

  return {
    capturedAt: now,
    online,
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
    viewport:
      typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
    theme,
    proxyMode: storage.proxyMode,
    serviceWorkerActive,
    localStorageKeys: storage.keys,
    localStorageApproxKb: storage.approxKb,
    connectionType,
    recentErrors: recordedErrors.slice(0, 12).map((e) => ({
      kind: e.kind,
      message: e.message,
      source: e.source,
      status: e.status,
      timestamp: e.timestamp,
    })),
    detectedProblems: problems,
  };
}

export function buildDiagnosticReportText(params: {
  userEmail: string;
  userName: string;
  client: ClientDiagnosticsSnapshot;
  serverSummary?: string;
  triageSummary?: string;
}): string {
  const lines: string[] = [
    '=== adamx Support Diagnostic Report ===',
    `Generated: ${new Date(params.client.capturedAt).toLocaleString()}`,
    `User: ${params.userName} (${params.userEmail})`,
    `Network: ${params.client.online ? 'Online' : 'Offline'} · ${params.client.connectionType}`,
    `Viewport / Theme: ${params.client.viewport} · ${params.client.theme}`,
    `Proxy Mode: ${params.client.proxyMode} · SW Active: ${params.client.serviceWorkerActive ? 'Yes' : 'No'}`,
    `Local Storage: ${params.client.localStorageKeys} keys (~${params.client.localStorageApproxKb} KB)`,
  ];

  if (params.triageSummary) {
    lines.push('', '--- Issue Summary ---', params.triageSummary);
  }
  if (params.serverSummary) {
    lines.push('', '--- Server Health Probe ---', params.serverSummary);
  }
  if (params.client.detectedProblems.length > 0) {
    lines.push('', `--- Auto-Detected Problems (${params.client.detectedProblems.length}) ---`);
    for (const p of params.client.detectedProblems) {
      lines.push(`[${p.severity.toUpperCase()}] ${p.title}: ${p.detail}`);
    }
  } else {
    lines.push('', '--- Auto-Detected Problems ---', 'No client errors detected.');
  }
  if (params.client.recentErrors.length > 0) {
    lines.push('', `--- Recent Runtime / Network Log (${params.client.recentErrors.length}) ---`);
    for (const e of params.client.recentErrors.slice(0, 10)) {
      const t = new Date(e.timestamp).toLocaleTimeString();
      lines.push(`[${t}] (${e.kind}) ${e.message}${e.source ? ` @ ${e.source}` : ''}`);
    }
  }
  return lines.join('\n');
}
