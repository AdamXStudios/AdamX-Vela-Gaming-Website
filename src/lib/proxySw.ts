export type ProxySwStatus = 'registering' | 'active' | 'fallback';

const SW_SCRIPT_URL = '/vela-sw.js';
const SW_SCOPE = '/p/';

async function cleanupLegacyRootServiceWorkers(): Promise<void> {
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    const targetPrefix = `${window.location.origin}${SW_SCOPE}`;
    await Promise.all(
      regs
        .filter((r) => !r.scope.startsWith(targetPrefix))
        .map((r) => r.unregister().catch(() => false))
    );
  } catch {
    // Ignore cleanup errors
  }
}

async function getVelaSwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  await cleanupLegacyRootServiceWorkers();
  try {
    const reg = await navigator.serviceWorker.register(SW_SCRIPT_URL, {
      scope: SW_SCOPE,
      updateViaCache: 'none',
    });
    reg.update().catch(() => {});
    return reg;
  } catch {
    return null;
  }
}

function postSwMessage(worker: ServiceWorker | null, payload: Record<string, unknown>): Promise<boolean> {
  return new Promise((resolve) => {
    if (!worker) {
      resolve(false);
      return;
    }
    try {
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => resolve(true), 500);
      channel.port1.onmessage = () => {
        window.clearTimeout(timer);
        resolve(true);
      };
      worker.postMessage(payload, [channel.port2]);
    } catch {
      resolve(false);
    }
  });
}

function waitForActiveWorker(reg: ServiceWorkerRegistration, timeoutMs = 1500): Promise<ServiceWorker | null> {
  if (reg.active) return Promise.resolve(reg.active);
  const candidate = reg.installing || reg.waiting;
  if (!candidate) return Promise.resolve(null);

  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(reg.active || null), timeoutMs);
    const onStateChange = () => {
      if (candidate.state === 'activated') {
        window.clearTimeout(timer);
        candidate.removeEventListener('statechange', onStateChange);
        resolve(reg.active || candidate);
      } else if (candidate.state === 'redundant') {
        window.clearTimeout(timer);
        candidate.removeEventListener('statechange', onStateChange);
        resolve(reg.active || null);
      }
    };
    candidate.addEventListener('statechange', onStateChange);
  });
}

export async function syncVelaServiceWorker(enabled: boolean): Promise<ProxySwStatus> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return 'fallback';
  }
  try {
    const reg = await getVelaSwRegistration();
    if (!reg) return 'fallback';
    const worker = await waitForActiveWorker(reg, 1500);
    if (!worker) return 'fallback';
    await postSwMessage(worker, { type: 'VELA_SW_CONFIG', enabled });
    return enabled ? 'active' : 'fallback';
  } catch {
    return 'fallback';
  }
}

export async function resetVelaProxySession(): Promise<boolean> {
  let serverOk = false;
  try {
    const resp = await fetch('/api/proxy-session/reset', {
      method: 'POST',
      credentials: 'same-origin',
    });
    serverOk = resp.ok;
  } catch {
    serverOk = false;
  }

  try {
    const reg = await getVelaSwRegistration();
    if (reg?.active) {
      await postSwMessage(reg.active, { type: 'VELA_SW_RESET' });
    }
  } catch {
    // Ignore SW cache clear failure
  }

  return serverOk;
}
