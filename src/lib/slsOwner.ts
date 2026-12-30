export const SLS_OWNER_EMAIL = '500705@bsd48.org';
export const SLS_BADGE_IMAGE_URL = '/assets/aistudio/image_b44aa639.png';

const SLS_PREVIEW_KEY = 'adamx_sls_owner_preview_v1';
const SLS_BADGE_KEY_PREFIX = 'adamx_sls_badge_equipped_v1:';
const SLS_WELCOME_SEEN_PREFIX = 'adamx_sls_welcome_seen_v1:';
export const SLS_STATE_EVENT = 'adamx:sls-state-changed';

function normalize(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase();
}

export function isPermanentSlsOwnerEmail(email: string | null | undefined): boolean {
  return normalize(email) === SLS_OWNER_EMAIL;
}

function notifySlsStateChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent(SLS_STATE_EVENT));
  } catch {
    // Ignore SSR/sandbox dispatch errors
  }
}

export function readSlsOwnerPreviewEnabled(): boolean {
  try {
    return window.localStorage.getItem(SLS_PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeSlsOwnerPreviewEnabled(enabled: boolean): void {
  try {
    if (enabled) {
      window.localStorage.setItem(SLS_PREVIEW_KEY, '1');
    } else {
      window.localStorage.removeItem(SLS_PREVIEW_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  notifySlsStateChanged();
}

export function readSlsBadgeEquipped(email: string | null | undefined): boolean {
  const key = normalize(email);
  if (!key) return true;
  try {
    const raw = window.localStorage.getItem(`${SLS_BADGE_KEY_PREFIX}${key}`);
    if (raw === null) return true;
    return raw === '1';
  } catch {
    return true;
  }
}

export function writeSlsBadgeEquipped(
  email: string | null | undefined,
  equipped: boolean
): void {
  const key = normalize(email);
  if (!key) return;
  try {
    window.localStorage.setItem(`${SLS_BADGE_KEY_PREFIX}${key}`, equipped ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
  notifySlsStateChanged();
}

export function hasSeenSlsWelcome(email: string | null | undefined): boolean {
  const key = normalize(email);
  if (!key) return false;
  try {
    return window.localStorage.getItem(`${SLS_WELCOME_SEEN_PREFIX}${key}`) === '1';
  } catch {
    return false;
  }
}

export function markSlsWelcomeSeen(email: string | null | undefined): void {
  const key = normalize(email);
  if (!key) return;
  try {
    window.localStorage.setItem(`${SLS_WELCOME_SEEN_PREFIX}${key}`, '1');
  } catch {
    // Ignore storage errors
  }
}

export function resetSlsWelcomeSeen(email: string | null | undefined): void {
  const key = normalize(email);
  if (!key) return;
  try {
    window.localStorage.removeItem(`${SLS_WELCOME_SEEN_PREFIX}${key}`);
  } catch {
    // Ignore storage errors
  }
}
