/**
 * HMAC-SHA256 download link signing & verification (`10 min` TTL)
 * + server-side cookie binding so upstream cookies are NEVER passed via `?ck=`.
 *
 * Token format (`token` query param):
 *   `dl1.<expMs>.<cid>.<hmacHex>`
 * where:
 *   - `expMs` is Unix epoch milliseconds (`nowMs + 10 * 60 * 1000`)
 *   - `cid` is `'0'` when no upstream cookie is attached, or a 24-hex random ID
 *     referencing the cookie stored server-side in D1 `download_tokens` (with in-memory fallback)
 *   - `hmacHex` is HMAC-SHA256 over `dl1\n<expMs>\n<cid>\n<url>\n<filename>\n<alt>\n<src>`
 */

import { constantTimeEqual } from './auth.ts';
import { type AdminEnv, ensureD1Schema, getDb } from './db.ts';

export const DOWNLOAD_TOKEN_VERSION = 'dl1';
export const DOWNLOAD_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const DOWNLOAD_TOKEN_PARAM = 'token';

const memoryCookieStore = new Map<string, { cookie: string; expiresAt: number }>();

let processEphemeralSecret: string | null = null;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getProcessFallbackSecret(): string {
  if (!processEphemeralSecret) {
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    processEphemeralSecret = bytesToHex(raw);
  }
  return processEphemeralSecret;
}

function resolveDownloadSigningSecret(env?: AdminEnv): string {
  const configured = String(
    env?.DOWNLOAD_TOKEN_SECRET ||
      env?.SESSION_SECRET ||
      env?.IP_HASH_SALT ||
      env?.ADMIN_PASSWORD ||
      ''
  ).trim();
  const base = configured || getProcessFallbackSecret();
  return `vidnex-download-token-v1:${base}`;
}

async function computeHmacHex(payload: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return bytesToHex(new Uint8Array(sig));
}

function buildCanonicalPayload(fields: {
  expMs: number;
  cid: string;
  url: string;
  filename: string;
  alt: string;
  src: string;
}): string {
  return [
    DOWNLOAD_TOKEN_VERSION,
    String(fields.expMs),
    fields.cid,
    fields.url,
    fields.filename,
    fields.alt,
    fields.src,
  ].join('\n');
}

function generateCookieTokenId(): string {
  const raw = new Uint8Array(12);
  crypto.getRandomValues(raw);
  return bytesToHex(raw);
}

function pruneMemoryCookieStore(nowMs: number): void {
  if (memoryCookieStore.size < 64) return;
  for (const [k, v] of memoryCookieStore.entries()) {
    if (v.expiresAt <= nowMs) {
      memoryCookieStore.delete(k);
    }
  }
}

async function storeServerSideCookie(
  env: AdminEnv | undefined,
  cookieValue: string,
  expiresAt: number,
  nowMs: number
): Promise<string> {
  const cid = generateCookieTokenId();
  pruneMemoryCookieStore(nowMs);
  memoryCookieStore.set(cid, { cookie: cookieValue, expiresAt });

  const db = getDb(env);
  if (db) {
    try {
      await ensureD1Schema(db);
      await db
        .prepare(
          `INSERT OR REPLACE INTO download_tokens (token_id, cookie_value, expires_at)
           VALUES (?, ?, ?)`
        )
        .bind(cid, cookieValue, expiresAt)
        .run();
      if (Math.random() < 0.05) {
        await db
          .prepare('DELETE FROM download_tokens WHERE expires_at <= ?')
          .bind(nowMs)
          .run()
          .catch(() => {});
      }
    } catch {
      // Memory fallback already populated
    }
  }
  return cid;
}

async function loadServerSideCookie(
  env: AdminEnv | undefined,
  cid: string,
  nowMs: number
): Promise<string> {
  if (!cid || cid === '0') return '';

  const mem = memoryCookieStore.get(cid);
  if (mem) {
    if (mem.expiresAt >= nowMs) {
      return mem.cookie;
    }
    memoryCookieStore.delete(cid);
  }

  const db = getDb(env);
  if (db) {
    try {
      await ensureD1Schema(db);
      const row = await db
        .prepare(
          'SELECT cookie_value, expires_at FROM download_tokens WHERE token_id = ?'
        )
        .bind(cid)
        .first<{ cookie_value: string; expires_at: number }>();
      if (row && Number(row.expires_at) >= nowMs && row.cookie_value) {
        return row.cookie_value;
      }
    } catch {
      // Ignore transient D1 errors
    }
  }

  return '';
}

export interface SignDownloadLinkInput {
  url: string;
  filename: string;
  inline?: boolean;
  story?: boolean;
  ext?: string;
  backupUrl?: string;
  sourceUrl?: string;
  cookie?: string;
  contentKind?: string | null;
  engineFn?: string | null;
  engineStage?: string | null;
  nowMs?: number;
  ttlMs?: number;
}

/**
 * Signs a `/api/download` URL with a 10-minute HMAC-SHA256 token covering
 * `url`, `filename`, `alt`, `src`, expiration, and optional server-side cookie ID.
 * Never embeds cookies in the URL (`?ck=` is completely eliminated).
 */
export async function buildSignedDownloadUrl(
  input: SignDownloadLinkInput,
  env?: AdminEnv
): Promise<string> {
  const rawUrl = (input.url || '').trim();
  if (!rawUrl || rawUrl.startsWith('/api/download')) return rawUrl;

  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = input.ttlMs ?? DOWNLOAD_TOKEN_TTL_MS;
  const expMs = nowMs + ttlMs;
  const filename = (input.filename || '').trim();
  const alt = (input.backupUrl || '').trim();
  const src = (input.sourceUrl || '').trim();
  const cleanCookie = (input.cookie || '').trim();

  const cid = cleanCookie
    ? await storeServerSideCookie(env, cleanCookie, expMs, nowMs)
    : '0';

  const secret = resolveDownloadSigningSecret(env);
  const payload = buildCanonicalPayload({
    expMs,
    cid,
    url: rawUrl,
    filename,
    alt,
    src,
  });
  const sig = await computeHmacHex(payload, secret);
  const token = `${DOWNLOAD_TOKEN_VERSION}.${expMs}.${cid}.${sig}`;

  const params = new URLSearchParams({
    url: rawUrl,
    filename,
  });
  if (input.inline) {
    params.set('inline', '1');
  }
  if (input.story) {
    params.set('story', '1');
  }
  if (input.ext) {
    params.set('ext', input.ext);
  }
  if (alt) {
    params.set('alt', alt);
  }
  if (src) {
    params.set('src', src);
  }
  if (!input.inline) {
    const cleanKind = (input.contentKind || '').trim();
    const cleanFn = (input.engineFn || '').trim();
    const cleanStage = (input.engineStage || '').trim();
    if (cleanKind) params.set('ckind', cleanKind);
    if (cleanFn) params.set('efn', cleanFn);
    if (cleanStage) params.set('estage', cleanStage);
  }
  params.set(DOWNLOAD_TOKEN_PARAM, token);

  return `/api/download?${params.toString()}`;
}

export interface VerifyDownloadTokenResult {
  valid: boolean;
  reason?: 'missing' | 'malformed' | 'expired' | 'invalid_signature';
  cookie?: string;
  expMs?: number;
}

/**
 * Verifies the HMAC-SHA256 download token on an incoming `/api/download` request
 * and resolves any bound server-side cookie.
 */
export async function verifySignedDownloadRequest(
  reqUrl: URL,
  env?: AdminEnv,
  nowMs: number = Date.now()
): Promise<VerifyDownloadTokenResult> {
  const rawToken = (reqUrl.searchParams.get(DOWNLOAD_TOKEN_PARAM) || '').trim();
  if (!rawToken) {
    return { valid: false, reason: 'missing' };
  }

  const parts = rawToken.split('.');
  if (parts.length !== 4) {
    return { valid: false, reason: 'malformed' };
  }

  const [version, expStr, cid, providedSig] = parts;
  if (
    version !== DOWNLOAD_TOKEN_VERSION ||
    !expStr ||
    !cid ||
    !/^(0|[a-f0-9]{24})$/.test(cid) ||
    !/^[a-f0-9]{64}$/.test(providedSig)
  ) {
    return { valid: false, reason: 'malformed' };
  }

  const expMs = Number(expStr);
  if (!Number.isFinite(expMs) || expMs <= 0) {
    return { valid: false, reason: 'malformed' };
  }

  if (nowMs > expMs) {
    return { valid: false, reason: 'expired', expMs };
  }

  const url = (reqUrl.searchParams.get('url') || '').trim();
  const filename = (reqUrl.searchParams.get('filename') || '').trim();
  const alt = (reqUrl.searchParams.get('alt') || '').trim();
  const src = (reqUrl.searchParams.get('src') || '').trim();

  const secret = resolveDownloadSigningSecret(env);
  const payload = buildCanonicalPayload({
    expMs,
    cid,
    url,
    filename,
    alt,
    src,
  });
  const expectedSig = await computeHmacHex(payload, secret);
  const ok = await constantTimeEqual(providedSig, expectedSig);
  if (!ok) {
    return { valid: false, reason: 'invalid_signature' };
  }

  const cookie =
    cid !== '0' ? await loadServerSideCookie(env, cid, nowMs) : '';

  return {
    valid: true,
    cookie,
    expMs,
  };
}

export function resetDownloadTokenMemoryStore(): void {
  memoryCookieStore.clear();
}
