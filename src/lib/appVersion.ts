export const CLIENT_APP_VERSION = '2026.12.19.8';

export function triggerCleanAppRefresh(): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('_r', String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}
