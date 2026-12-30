import crypto from 'node:crypto';
import type { Request } from 'express';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const IDENTITY_TOOLKIT_LOOKUP_URL =
  'https://identitytoolkit.googleapis.com/v1/accounts:lookup';

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  signInProvider: string;
  expMs: number;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
  lastFetchedAt: number;
}

let certCache: CertCache | null = null;
let inflightCertFetch: Promise<Record<string, string> | null> | null = null;

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const sec = Number(match[1]);
  if (!Number.isFinite(sec) || sec < 60) return 60;
  return Math.min(sec, 6 * 3600);
}

async function fetchGooglePublicCerts(
  forceRefresh = false
): Promise<Record<string, string> | null> {
  const now = Date.now();
  if (!forceRefresh && certCache && now < certCache.expiresAt) {
    return certCache.certs;
  }
  if (forceRefresh && certCache && now - certCache.lastFetchedAt < 10_000) {
    return certCache.certs;
  }
  if (inflightCertFetch) {
    return inflightCertFetch;
  }

  inflightCertFetch = (async () => {
    try {
      const resp = await fetch(GOOGLE_CERTS_URL, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        return certCache?.certs ?? null;
      }
      const json = (await resp.json()) as Record<string, unknown>;
      const certs: Record<string, string> = {};
      for (const [k, v] of Object.entries(json)) {
        if (typeof v === 'string' && v.includes('BEGIN CERTIFICATE')) {
          certs[k] = v;
        }
      }
      if (Object.keys(certs).length === 0) {
        return certCache?.certs ?? null;
      }
      const maxAgeSec = parseMaxAgeSeconds(resp.headers.get('cache-control'));
      certCache = {
        certs,
        expiresAt: Date.now() + maxAgeSec * 1000,
        lastFetchedAt: Date.now(),
      };
      return certs;
    } catch {
      return certCache?.certs ?? null;
    } finally {
      inflightCertFetch = null;
    }
  })();

  return inflightCertFetch;
}

async function verifyViaIdentityToolkit(
  idToken: string,
  apiKey: string,
  expectedUid: string,
  expectedEmail: string,
  expMs: number,
  fallbackName: string,
  fallbackProvider: string
): Promise<VerifiedFirebaseToken | null> {
  if (!apiKey) return null;
  try {
    const resp = await fetch(
      `${IDENTITY_TOOLKIT_LOOKUP_URL}?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        disabled?: boolean;
        providerUserInfo?: Array<{ providerId?: string; email?: string }>;
      }>;
    };
    const user = Array.isArray(json.users) ? json.users[0] : null;
    if (!user || user.disabled) return null;
    const uid = String(user.localId || '');
    const email = normalizeEmail(String(user.email || ''));
    const hasGoogleProvider =
      Array.isArray(user.providerUserInfo) &&
      user.providerUserInfo.some((p) => p?.providerId === 'google.com');
    const emailVerified = Boolean(user.emailVerified) || hasGoogleProvider;
    if (!uid || !email || !emailVerified) return null;
    if (uid !== expectedUid || email !== expectedEmail) return null;

    return {
      uid,
      email,
      name: String(user.displayName || fallbackName || ''),
      emailVerified: true,
      signInProvider: hasGoogleProvider ? 'google.com' : fallbackProvider,
      expMs,
    };
  } catch {
    return null;
  }
}

/**
 * Extracts a Firebase ID token or delegated staff token from an Express request.
 * Checks `X-Firebase-Token` first (immune to upstream proxy Authorization rewriting),
 * then falls back to standard `Authorization: Bearer <token>`.
 */
export function extractAuthTokenFromRequest(req: Request): string {
  const customHeader = req.headers['x-firebase-token'];
  if (typeof customHeader === 'string' && customHeader.trim().length > 0) {
    return customHeader.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return '';
}

/**
 * Cryptographically verifies a Firebase Auth ID token using Google's official RS256 x509
 * public certificates, with fallback to Google Identity Toolkit `accounts:lookup` if
 * certificate fetch is temporarily unreachable.
 *
 * Never trusts unverified JWT payloads.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  opts: { projectId: string; apiKey?: string }
): Promise<VerifiedFirebaseToken | null> {
  const token = String(idToken || '').trim();
  if (!token || token.startsWith('dlg.') || token.length < 40 || !opts.projectId) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(
      Buffer.from(headerB64, 'base64url').toString('utf-8')
    ) as Record<string, unknown>;
    payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf-8')
    ) as Record<string, unknown>;
  } catch {
    return null;
  }

  const alg = String(header.alg || '');
  const kid = String(header.kid || '');
  if (alg !== 'RS256' || !kid) {
    console.warn('[firebaseAuthServer] Rejected token: unsupported alg/kid');
    return null;
  }

  const aud = String(payload.aud || '');
  const iss = String(payload.iss || '');
  const expectedIss = `https://securetoken.google.com/${opts.projectId}`;
  if (aud !== opts.projectId || iss !== expectedIss) {
    console.warn('[firebaseAuthServer] Rejected token: audience/issuer mismatch');
    return null;
  }

  const sub = String(payload.sub || '');
  const userId = payload.user_id !== undefined ? String(payload.user_id) : sub;
  if (!sub || sub.length > 128 || userId !== sub) {
    console.warn('[firebaseAuthServer] Rejected token: invalid subject');
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = Number(payload.exp || 0);
  const iatSec = Number(payload.iat || 0);
  if (!Number.isFinite(expSec) || expSec <= nowSec - 60) {
    console.warn('[firebaseAuthServer] Rejected token: expired');
    return null;
  }
  if (!Number.isFinite(iatSec) || iatSec > nowSec + 300) {
    console.warn('[firebaseAuthServer] Rejected token: invalid iat');
    return null;
  }

  const email = normalizeEmail(String(payload.email || ''));
  const name = String(payload.name || '');
  const firebaseClaim =
    payload.firebase && typeof payload.firebase === 'object'
      ? (payload.firebase as Record<string, unknown>)
      : null;
  const signInProvider =
    firebaseClaim && typeof firebaseClaim.sign_in_provider === 'string'
      ? firebaseClaim.sign_in_provider
      : '';
  const emailVerified =
    payload.email_verified === true || signInProvider === 'google.com';

  if (!email || !emailVerified) {
    console.warn('[firebaseAuthServer] Rejected token: unverified email');
    return null;
  }

  // Step 1: Verify RS256 cryptographic signature against Google's official x509 public certs
  let certs = await fetchGooglePublicCerts(false);
  if (certs && !certs[kid]) {
    certs = await fetchGooglePublicCerts(true);
  }

  const certPem = certs?.[kid];
  if (certPem) {
    try {
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${headerB64}.${payloadB64}`);
      verifier.end();
      const sigBuf = Buffer.from(sigB64, 'base64url');
      const isValid = verifier.verify(certPem, sigBuf);
      if (!isValid) {
        console.warn('[firebaseAuthServer] Rejected token: invalid RS256 signature');
        return null;
      }
      return {
        uid: sub,
        email,
        name,
        emailVerified: true,
        signInProvider,
        expMs: expSec * 1000,
      };
    } catch {
      console.warn('[firebaseAuthServer] Rejected token: signature verification error');
      return null;
    }
  }

  // Step 2: Only if Google's public cert map could not be fetched/matched, verify via Identity Toolkit API
  if (opts.apiKey) {
    const lookedUp = await verifyViaIdentityToolkit(
      token,
      opts.apiKey,
      sub,
      email,
      expSec * 1000,
      name,
      signInProvider
    );
    if (lookedUp) return lookedUp;
  }

  console.warn('[firebaseAuthServer] Rejected token: unable to verify against Google certs or Identity Toolkit');
  return null;
}
