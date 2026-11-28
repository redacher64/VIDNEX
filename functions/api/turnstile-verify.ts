/**
 * Endpoint `/api/turnstile-verify` :
 * - GET  : vérifie si le navigateur dispose déjà d'un cookie HMAC `vidnex_ts_pass` valide
 *          et si un captcha visible est requis (IP suspecte ou > 5 extractions / min).
 * - POST : valide un jeton Cloudflare Turnstile côté serveur (`siteverify`) et émet
 *          un cookie signé HMAC-SHA256 (`HttpOnly; Secure; SameSite=Lax; Max-Age=2700` = 45 min).
 */

import {
  type AdminEnv,
  type ExecutionContextLike,
  getRawClientIp,
  hashIpAddress,
} from '../_lib/db.ts';
import { checkD1RateLimit, getD1MinuteCount } from '../_lib/ratelimit.ts';
import {
  EXTRACT_CAPTCHA_BURST_THRESHOLD,
  isBotOrMissingUserAgent,
  isIpSuspectInTable,
  markIpSuspect,
  recordRejectedRequest,
} from '../_lib/security.ts';
import {
  buildTurnstilePassSetCookieHeader,
  createTurnstilePassCookieValue,
  extractTurnstileTokenFromRequest,
  isTurnstileEnabled,
  TURNSTILE_PASS_MAX_AGE_SEC,
  type TurnstileChallengeReason,
  verifyTurnstilePassCookie,
  verifyTurnstileToken,
} from '../_lib/turnstile.ts';

export interface PagesContext {
  request: Request;
  env?: AdminEnv;
  ctx?: ExecutionContextLike;
  waitUntil?: (promise: Promise<unknown>) => void;
}

function jsonNoStore(
  body: Record<string, unknown>,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
      'X-Robots-Tag': 'noindex, nofollow',
      ...(extraHeaders || {}),
    },
  });
}

function isSameOriginAllowed(request: Request): boolean {
  const originHeader = request.headers.get('Origin');
  if (!originHeader) return true;
  try {
    const reqUrl = new URL(request.url);
    const originUrl = new URL(originHeader);
    return originUrl.host === reqUrl.host;
  } catch {
    return false;
  }
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const { request, env = {} } = context;

  if (!isTurnstileEnabled(env)) {
    return jsonNoStore({
      ok: true,
      enabled: false,
      verified: true,
      challengeRequired: false,
    });
  }

  const nowMs = Date.now();
  const rawIp = getRawClientIp(request);
  const ipHash = await hashIpAddress(rawIp, env.IP_HASH_SALT);

  const [cookieCheck, suspectCheck, minuteCount] = await Promise.all([
    verifyTurnstilePassCookie(request, env, ipHash, nowMs),
    isIpSuspectInTable(env, ipHash, nowMs),
    getD1MinuteCount(env, ipHash, nowMs),
  ]);

  if (suspectCheck.suspect) {
    return jsonNoStore({
      ok: true,
      enabled: true,
      verified: false,
      challengeRequired: true,
      reason: 'suspect_ip' as TurnstileChallengeReason,
    });
  }

  if (minuteCount >= EXTRACT_CAPTCHA_BURST_THRESHOLD) {
    return jsonNoStore({
      ok: true,
      enabled: true,
      verified: false,
      challengeRequired: true,
      reason: 'rate_burst' as TurnstileChallengeReason,
    });
  }

  if (cookieCheck.valid) {
    return jsonNoStore({
      ok: true,
      enabled: true,
      verified: true,
      challengeRequired: false,
    });
  }

  return jsonNoStore({
    ok: true,
    enabled: true,
    verified: false,
    challengeRequired: false,
    reason: 'cookie_missing' as TurnstileChallengeReason,
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const { request, env = {} } = context;
  const ctx: ExecutionContextLike | undefined =
    context.ctx ||
    (context.waitUntil ? { waitUntil: context.waitUntil } : undefined);

  if (isBotOrMissingUserAgent(request)) {
    await recordRejectedRequest(env, ctx);
    return jsonNoStore(
      {
        ok: false,
        error: {
          code: 'BLOCKED',
          message: 'Requête refusée (User-Agent manquant ou automatisé).',
        },
      },
      403
    );
  }

  if (!isSameOriginAllowed(request)) {
    await recordRejectedRequest(env, ctx);
    return jsonNoStore(
      {
        ok: false,
        error: {
          code: 'BLOCKED',
          message: 'Origine non autorisée.',
        },
      },
      403
    );
  }

  if (!isTurnstileEnabled(env)) {
    return jsonNoStore({
      ok: true,
      enabled: false,
      verified: true,
      expiresInSec: TURNSTILE_PASS_MAX_AGE_SEC,
    });
  }

  const nowMs = Date.now();
  const rawIp = getRawClientIp(request);
  const ipHash = await hashIpAddress(rawIp, env.IP_HASH_SALT);

  const verifyRate = await checkD1RateLimit(env, `ts_verify:${ipHash}`, 20, nowMs);
  if (!verifyRate.allowed) {
    await recordRejectedRequest(env, ctx, nowMs);
    return jsonNoStore(
      {
        ok: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'Trop de tentatives de vérification. Veuillez patienter quelques secondes.',
        },
      },
      429,
      { 'Retry-After': String(verifyRate.retryAfterSec) }
    );
  }

  let parsedBody: Record<string, unknown> | null = null;
  try {
    const body = await request.json().catch(() => null);
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      parsedBody = body as Record<string, unknown>;
    }
  } catch {
    parsedBody = null;
  }

  const token = extractTurnstileTokenFromRequest(request, parsedBody);
  const check = await verifyTurnstileToken(request, env, token, 'extract');
  if (!check.ok) {
    if (check.errorCode === 'TURNSTILE_FAILED') {
      await markIpSuspect(env, ipHash, 'turnstile_failed', nowMs);
    }
    await recordRejectedRequest(env, ctx, nowMs);
    return jsonNoStore(
      {
        ok: false,
        verified: false,
        challengeRequired: true,
        error: {
          code: check.errorCode || 'TURNSTILE_FAILED',
          message: check.message || 'Vérification Turnstile échouée.',
        },
      },
      403
    );
  }

  const cookieValue = await createTurnstilePassCookieValue(env, ipHash, nowMs);
  if (!cookieValue) {
    return jsonNoStore(
      {
        ok: false,
        error: {
          code: 'TURNSTILE_FAILED',
          message: 'Impossible de signer le cookie de session Turnstile.',
        },
      },
      500
    );
  }

  return jsonNoStore(
    {
      ok: true,
      enabled: true,
      verified: true,
      expiresInSec: TURNSTILE_PASS_MAX_AGE_SEC,
    },
    200,
    {
      'Set-Cookie': buildTurnstilePassSetCookieHeader(cookieValue),
    }
  );
}
