export const RAINBOW_OWNER_EMAILS = [
  'adamfavipad@gmail.com',
  '516749@bsd48.org',
] as const;

const RAINBOW_OWNER_EMAIL_SET = new Set<string>(RAINBOW_OWNER_EMAILS);
const RAINBOW_OWNER_KEY_SET = new Set<string>(
  RAINBOW_OWNER_EMAILS.map((e) => e.replace(/[^a-z0-9]/g, '_'))
);

export function isRainbowOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  return RAINBOW_OWNER_EMAIL_SET.has(String(email).trim().toLowerCase());
}

export function isRainbowOwnerIdentity(
  email?: string | null,
  userKey?: string | null
): boolean {
  if (isRainbowOwnerEmail(email)) return true;
  if (!userKey) return false;
  const key = String(userKey).trim().toLowerCase();
  return RAINBOW_OWNER_KEY_SET.has(key);
}
