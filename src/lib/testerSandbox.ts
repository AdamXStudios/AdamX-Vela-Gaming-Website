export const TESTING_SANDBOX_EMAIL = 'testing@gmail.com';

export type TesterRoleMode = 'owner' | 'admin' | 'moderator' | 'viewer';

const TESTER_ROLE_KEY = 'adamx_tester_role_mode_v1';
const TESTER_SLS_PREVIEW_KEY = 'adamx_tester_sls_preview_v1';
export const TESTER_SANDBOX_EVENT = 'adamx:tester-sandbox-changed';

function normalize(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase();
}

export function isTestingSandboxEmail(email: string | null | undefined): boolean {
  return normalize(email) === TESTING_SANDBOX_EMAIL;
}

function notifyTesterSandboxChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent(TESTER_SANDBOX_EVENT));
  } catch {
    // Ignore dispatch errors
  }
}

export function readTesterRoleMode(): TesterRoleMode {
  try {
    const raw = window.localStorage.getItem(TESTER_ROLE_KEY);
    if (raw === 'owner' || raw === 'admin' || raw === 'moderator' || raw === 'viewer') {
      return raw;
    }
    return 'owner';
  } catch {
    return 'owner';
  }
}

export function writeTesterRoleMode(mode: TesterRoleMode): void {
  try {
    window.localStorage.setItem(TESTER_ROLE_KEY, mode);
  } catch {
    // Ignore storage errors
  }
  notifyTesterSandboxChanged();
}

export function readTesterSlsPreviewEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(TESTER_SLS_PREVIEW_KEY);
    // Default ON for testing@gmail.com so SLS VIP welcome message preview is immediately ready
    if (raw === null) return true;
    return raw === '1';
  } catch {
    return true;
  }
}

export function writeTesterSlsPreviewEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(TESTER_SLS_PREVIEW_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
  notifyTesterSandboxChanged();
}
