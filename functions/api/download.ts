/**
 * Route Cloudflare Pages Function : `GET /api/download`
 * Proxy de streaming haute performance avec zero-buffering (aucune mise en mémoire).
 *
 * Sécurité & Fiabilité (Étape 3) :
 * - Suivi manuel des redirections (`redirect: 'manual'`, max 4 sauts) en vérifiant que chaque
 *   URL `Location` cible appartient bien à l'allowlist anti-SSRF (`isAllowedMediaHost`).
 * - Adaptation dynamique des headers (`User-Agent`, `Referer` adapté au CDN cible :
 *   `https://www.instagram.com/` ou `https://www.tiktok.com/`).
 * - Limite stricte de taille : rejette tout flux dont `Content-Length` dépasse 250 Mo avec HTTP 413.
 * - Auto-Heal : en cas d'expiration de lien signé (403), bascule sur `alt` ou régénère le flux via `src`.
 */

import { isAllowedMediaHost } from '../_lib/allowlist.ts';
import { BROWSER_USER_AGENT } from '../_lib/http.ts';
import { detectUrl } from '../_lib/detect.ts';
import { extractTikTok } from '../_lib/tiktok.ts';
import { extractInstagram } from '../_lib/instagram.ts';
import { extractX } from '../_lib/x.ts';
import { extractFacebook } from '../_lib/facebook.ts';
import {
  extractLinkedIn,
  detectImageMagicBytes,
  isLinkedInImageUrlExpired,
} from '../_lib/linkedin.ts';
import {
  type AdminEnv,
  type ExecutionContextLike,
  getRawClientIp,
  hashIpAddress,
} from '../_lib/db.ts';
import { getSystemSettings } from '../_lib/settings.ts';
import { checkD1DownloadRateLimit } from '../_lib/ratelimit.ts';
import {
  incrementDailyMetrics,
  logDownloadSuccess,
  type MetricPlatform,
} from '../_lib/logger.ts';
import { buildApiCorsHeaders } from '../_lib/cors.ts';
import { verifySignedDownloadRequest } from '../_lib/downloadToken.ts';

export interface PagesContext {
  request: Request;
  env: AdminEnv;
  ctx?: ExecutionContextLike;
  waitUntil?: (promise: Promise<unknown>) => void;
}

function scheduleBackground(context: PagesContext, promise: Promise<unknown>): void {
  if (typeof context.waitUntil === 'function') {
    context.waitUntil(promise);
  } else if (context.ctx && typeof context.ctx.waitUntil === 'function') {
    context.ctx.waitUntil(promise);
  } else {
    promise.catch(() => {});
  }
}

export function inferDownloadPlatform(
  sourcePageUrl: string,
  rawTargetUrl: string,
  safeFilename: string
): MetricPlatform {
  if (sourcePageUrl) {
    const det = detectUrl(sourcePageUrl);
    if (det.isValid && det.platform) {
      if (det.platform === 'instagram' && det.kind === 'profile') {
        return 'instagram_profile';
      }
      return det.platform;
    }
  }

  const lowerFile = safeFilename.toLowerCase();
  if (lowerFile.startsWith('linkedin_')) return 'linkedin';
  if (lowerFile.startsWith('instagram_') && lowerFile.includes('profile')) {
    return 'instagram_profile';
  }
  if (lowerFile.startsWith('instagram_') || lowerFile.includes('_ig_')) return 'instagram';
  if (lowerFile.startsWith('x_') || lowerFile.startsWith('twitter_')) return 'x';
  if (lowerFile.startsWith('facebook_') || lowerFile.startsWith('fb_')) return 'facebook';
  if (lowerFile.startsWith('tiktok_')) return 'tiktok';

  const lowerUrl = rawTargetUrl.toLowerCase();
  if (lowerUrl.includes('licdn.com') || lowerUrl.includes('linkedin.com')) return 'linkedin';
  if (lowerUrl.includes('twimg.com')) return 'x';
  if (lowerUrl.includes('cdninstagram.com')) return 'instagram';
  if (lowerUrl.includes('fbcdn.net')) {
    return lowerUrl.includes('video') ? 'facebook' : 'instagram';
  }
  if (
    lowerUrl.includes('tiktokcdn') ||
    lowerUrl.includes('tikwm.com') ||
    lowerUrl.includes('musical.ly')
  ) {
    return 'tiktok';
  }

  return 'unknown';
}

const MAX_REDIRECTS = 4;
export const MAX_CONTENT_LENGTH_BYTES = 250 * 1024 * 1024; // 250 Mo

function resolveMaxDownloadBytes(env?: AdminEnv): number {
  const raw = Number((env as Record<string, unknown> | undefined)?.DOWNLOAD_MAX_BYTES_OVERRIDE);
  if (Number.isFinite(raw) && raw >= 1 && raw <= MAX_CONTENT_LENGTH_BYTES) {
    return Math.floor(raw);
  }
  return MAX_CONTENT_LENGTH_BYTES;
}

/**
 * TransformStream comptabilisant les octets réellement streamés
 * et coupant immédiatement le flux au-delà de `maxBytes` (250 Mo par défaut),
 * même en l'absence d'en-tête `Content-Length`.
 */
export function createByteLimitTransformStream(
  maxBytes: number = MAX_CONTENT_LENGTH_BYTES,
  onComplete?: () => void
): TransformStream<Uint8Array, Uint8Array> {
  let streamedBytes = 0;
  return new TransformStream<Uint8Array, Uint8Array>(
    {
      transform(chunk, controller) {
        streamedBytes += chunk.byteLength;
        if (streamedBytes > maxBytes) {
          controller.error(new Error('MAX_STREAM_BYTES_EXCEEDED'));
          return;
        }
        controller.enqueue(chunk);
      },
      flush() {
        onComplete?.();
      },
    },
    new CountQueuingStrategy({ highWaterMark: 16 })
  );
}

export function sanitizeFilename(raw: string | null): string {
  const cleaned = String(raw || 'VIDNEX_media.mp4')
    .replace(/\.{2,}/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_');
  return cleaned || 'VIDNEX_media.mp4';
}

function inferMimeType(
  filename: string,
  upstreamType: string | null,
  isInline: boolean
): string {
  if (
    upstreamType &&
    !upstreamType.includes('text/html') &&
    !upstreamType.includes('text/plain') &&
    !upstreamType.includes('application/json')
  ) {
    return upstreamType;
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.zip')) return 'application/zip';
  return isInline ? 'image/jpeg' : 'video/mp4';
}

export function inferRefererForHost(hostname: string, isFacebookHint = false): string {
  const lower = hostname.toLowerCase();
  if (lower.includes('licdn.com') || lower.includes('linkedin.com')) {
    return 'https://www.linkedin.com/';
  }
  if (
    isFacebookHint ||
    (lower.includes('fbcdn') && (lower.includes('video') || lower.startsWith('fb')))
  ) {
    return 'https://www.facebook.com/';
  }
  if (
    lower.includes('cdninstagram') ||
    lower.includes('fbcdn') ||
    lower.includes('fbsbx') ||
    lower.includes('instagram')
  ) {
    return 'https://www.instagram.com/';
  }
  if (lower.includes('twimg.com') || lower.includes('twitter') || lower === 'x.com') {
    return 'https://x.com/';
  }
  if (lower.includes('tikwm')) {
    return 'https://www.tikwm.com/';
  }
  return 'https://www.tiktok.com/';
}

interface StreamAttemptResult {
  response: Response | null;
  forbiddenHost?: string;
  tooLarge?: boolean;
  invalidMedia?: boolean;
  httpStatus?: number;
}

/**
 * Exécute la requête vers le CDN média avec suivi manuel des redirections (jusqu'à 4 sauts max)
 * et validation anti-SSRF de chaque `Location` cible.
 */
async function fetchMediaStreamWithManualRedirects(
  initialTargetUrl: string,
  method: string,
  isInline: boolean,
  rangeHeader: string | null,
  cookieHeader?: string,
  allowThirdParty = true,
  maxBytes = MAX_CONTENT_LENGTH_BYTES
): Promise<StreamAttemptResult> {
  let currentUrlStr = initialTargetUrl.trim();
  if (currentUrlStr.startsWith('//')) {
    currentUrlStr = `https:${currentUrlStr}`;
  } else if (currentUrlStr.startsWith('/')) {
    if (!allowThirdParty) {
      return { response: null, forbiddenHost: 'www.tikwm.com' };
    }
    currentUrlStr = `https://www.tikwm.com${currentUrlStr}`;
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrlStr);
    } catch {
      return { response: null };
    }

    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !isAllowedMediaHost(parsed.hostname, allowThirdParty)
    ) {
      return { response: null, forbiddenHost: parsed.hostname };
    }

    const referer = inferRefererForHost(parsed.hostname);
    const headers = new Headers({
      'User-Agent': BROWSER_USER_AGENT,
      Accept: isInline ? 'image/avif,image/webp,image/*,*/*;q=0.8' : '*/*',
      Referer: referer,
    });

    if (cookieHeader) {
      headers.set('Cookie', cookieHeader);
    }
    if (rangeHeader) {
      headers.set('Range', rangeHeader);
    }

    try {
      const res = await fetch(parsed.toString(), {
        method: method === 'HEAD' ? 'HEAD' : 'GET',
        headers,
        redirect: 'manual',
      });

      // Suivi manuel des redirections 301 / 302 / 303 / 307 / 308
      if (
        res.status === 301 ||
        res.status === 302 ||
        res.status === 303 ||
        res.status === 307 ||
        res.status === 308
      ) {
        const location = res.headers.get('Location');
        if (!location) {
          return { response: null, httpStatus: res.status };
        }
        try {
          const nextUrl = new URL(location, parsed);
          if (!isAllowedMediaHost(nextUrl.hostname, allowThirdParty)) {
            return { response: null, forbiddenHost: nextUrl.hostname, httpStatus: res.status };
          }
          currentUrlStr = nextUrl.toString();
          continue;
        } catch {
          return { response: null, httpStatus: res.status };
        }
      }

      if (res.ok || res.status === 206) {
        const upstreamCt = (res.headers.get('Content-Type') || '').toLowerCase();
        if (
          upstreamCt.includes('text/html') ||
          upstreamCt.includes('application/xhtml')
        ) {
          try {
            await res.body?.cancel();
          } catch {
            // Ignorer
          }
          return { response: null, invalidMedia: true, httpStatus: res.status };
        }

        const lenStr = res.headers.get('Content-Length');
        if (lenStr) {
          const byteLen = Number(lenStr);
          if (Number.isFinite(byteLen) && byteLen > maxBytes) {
            try {
              await res.body?.cancel();
            } catch {
              // Ignorer
            }
            return { response: null, tooLarge: true, httpStatus: res.status };
          }
        }
        return { response: res, httpStatus: res.status };
      }

      // En cas de 403, réessayer une fois avec l'en-tête Origin explicite
      if (res.status === 403) {
        headers.set('Origin', referer.replace(/\/$/, ''));
        const retryRes = await fetch(parsed.toString(), {
          method: method === 'HEAD' ? 'HEAD' : 'GET',
          headers,
          redirect: 'manual',
        });
        if (retryRes.ok || retryRes.status === 206) {
          const retryCt = (retryRes.headers.get('Content-Type') || '').toLowerCase();
          if (
            retryCt.includes('text/html') ||
            retryCt.includes('application/xhtml')
          ) {
            try {
              await retryRes.body?.cancel();
            } catch {
              // Ignorer
            }
            return { response: null, invalidMedia: true, httpStatus: retryRes.status };
          }
          const lenStr = retryRes.headers.get('Content-Length');
          if (lenStr && Number(lenStr) > maxBytes) {
            try {
              await retryRes.body?.cancel();
            } catch {
              // Ignorer
            }
            return { response: null, tooLarge: true, httpStatus: retryRes.status };
          }
          return { response: retryRes, httpStatus: retryRes.status };
        }
        return { response: null, httpStatus: retryRes.status };
      }

      return { response: null, httpStatus: res.status };
    } catch {
      return { response: null };
    }
  }

  return { response: null };
}

export const onRequestOptions = async (
  context?: { request?: Request }
): Promise<Response> => {
  return new Response(null, {
    status: 204,
    headers: buildApiCorsHeaders(context?.request, {
      methods: 'GET, HEAD, OPTIONS',
      headers: 'Range, Content-Type, Accept',
      maxAge: '86400',
    }),
  });
};

export const onRequestGet = async (context: PagesContext): Promise<Response> => {
  const startedAt = Date.now();
  const reqUrl = new URL(context.request.url);
  const rawTargetUrl = (reqUrl.searchParams.get('url') || '').trim();
  const altTargetUrl = (reqUrl.searchParams.get('alt') || '').trim();
  const sourcePageUrl = (reqUrl.searchParams.get('src') || '').trim();
  const safeFilename = sanitizeFilename(reqUrl.searchParams.get('filename'));
  const isInline = reqUrl.searchParams.get('inline') === '1';
  const isManualTest =
    reqUrl.searchParams.get('test') === '1' ||
    context.request.headers.get('X-Admin-Test') === '1';
  const cfIpCountryRaw = (context.request.headers.get('cf-ipcountry') || '')
    .trim()
    .toUpperCase();
  const downloadCountry =
    /^[A-Z]{2}$/.test(cfIpCountryRaw) &&
    cfIpCountryRaw !== 'T1' &&
    cfIpCountryRaw !== 'XX'
      ? cfIpCountryRaw
      : null;
  const rangeHeader = context.request.headers.get('Range');
  const method = context.request.method;
  const corsHeaders = buildApiCorsHeaders(context.request);
  const maxBytes = resolveMaxDownloadBytes(context.env);

  const rawIp = getRawClientIp(context.request);
  const ipHash = await hashIpAddress(rawIp, context.env?.IP_HASH_SALT);
  const settings = await getSystemSettings(context.env);
  const baseFileKey = rawTargetUrl || safeFilename || reqUrl.pathname;
  const fileKey = isInline ? `inline:${baseFileKey}` : baseFileKey;
  const rate = await checkD1DownloadRateLimit(
    context.env,
    ipHash,
    fileKey,
    settings.download_limit_per_min
  );

  if (!rate.allowed) {
    return new Response(
      JSON.stringify({
        error: `Trop de téléchargements simultanés. Veuillez réessayer dans ${rate.retryAfterSec}s.`,
      }),
      {
        status: 429,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Retry-After': String(rate.retryAfterSec),
        },
      }
    );
  }

  if (!rawTargetUrl) {
    return new Response(
      JSON.stringify({ error: 'Paramètre "url" manquant.' }),
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    );
  }

  // Vérification obligatoire de la signature HMAC + expiration (10 min) et résolution du cookie côté serveur
  const tokenCheck = await verifySignedDownloadRequest(reqUrl, context.env);
  if (!tokenCheck.valid) {
    const isExpired = tokenCheck.reason === 'expired';
    return new Response(
      JSON.stringify({
        errorCode: isExpired ? 'DOWNLOAD_TOKEN_EXPIRED' : 'DOWNLOAD_TOKEN_INVALID',
        error: isExpired
          ? 'Le lien de téléchargement signé a expiré (validité 10 min). Veuillez relancer l’extraction.'
          : 'Lien de téléchargement non signé ou invalide.',
      }),
      {
        status: 403,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
  const serverCookie = tokenCheck.cookie || '';

  const allowThirdParty = settings.allow_third_party !== false;

  // Validation initiale de l'URL cible avant tout appel réseau
  let initialParsed: URL;
  try {
    const normalizedInitial = rawTargetUrl.startsWith('//')
      ? `https:${rawTargetUrl}`
      : rawTargetUrl.startsWith('/')
      ? `https://www.tikwm.com${rawTargetUrl}`
      : rawTargetUrl;
    initialParsed = new URL(normalizedInitial);
  } catch {
    return new Response(
      JSON.stringify({ error: 'URL cible malformée.' }),
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    );
  }

  if (
    (initialParsed.protocol !== 'https:' && initialParsed.protocol !== 'http:') ||
    !isAllowedMediaHost(initialParsed.hostname, allowThirdParty)
  ) {
    return new Response(
      JSON.stringify({
        error: `Domaine média non autorisé : ${initialParsed.hostname}. Le proxy est réservé aux CDNs officiels.`,
      }),
      {
        status: 403,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    );
  }

  // 1. Tentative sur l'URL principale (avec suivi manuel des redirections)
  let attempt = await fetchMediaStreamWithManualRedirects(
    rawTargetUrl,
    method,
    isInline,
    rangeHeader,
    serverCookie,
    allowThirdParty,
    maxBytes
  );

  if (attempt.tooLarge) {
    return new Response(
      JSON.stringify({
        error: 'Le fichier média dépasse la limite maximale autorisée de 250 Mo.',
      }),
      {
        status: 413,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    );
  }

  if (attempt.forbiddenHost) {
    return new Response(
      JSON.stringify({
        error: `Redirection bloquée vers un domaine non autorisé : ${attempt.forbiddenHost}.`,
      }),
      {
        status: 403,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    );
  }

  // 2. Tentative sur l'URL de secours (`alt`) si l'URL principale a échoué
  if (!attempt.response && altTargetUrl) {
    attempt = await fetchMediaStreamWithManualRedirects(
      altTargetUrl,
      method,
      isInline,
      rangeHeader,
      serverCookie,
      allowThirdParty,
      maxBytes
    );
    if (attempt.tooLarge) {
      return new Response(
        JSON.stringify({
          error: 'Le fichier média dépasse la limite maximale autorisée de 250 Mo.',
        }),
        {
          status: 413,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        }
      );
    }
  }

  // 3. Auto-Heal : Si le flux CDN signé a expiré ou renvoyé 403 et qu'on a l'URL source (`src`),
  //    on régénère un flux frais à la volée
  if (!attempt.response && sourcePageUrl) {
    try {
      const extractorEnv = {
        ...context.env,
        allow_third_party: allowThirdParty,
      };
      const detection = detectUrl(sourcePageUrl);
      if (detection.isValid && detection.platform === 'tiktok') {
        const fresh = await extractTikTok(
          detection.cleanUrl,
          extractorEnv,
          detection.kind === 'profile' ? 'profile' : 'video',
          detection.identifier,
          allowThirdParty
        );
        if (fresh.ok && fresh.items?.length) {
          const lowerFilename = safeFilename.toLowerCase();
          const wantAudio =
            lowerFilename.endsWith('.mp3') || lowerFilename.endsWith('.m4a');
          const freshItem =
            fresh.items.find((it) =>
              wantAudio ? it.kind === 'audio' : it.kind === 'video'
            ) || fresh.items[0];
          if (freshItem?.url) {
            attempt = await fetchMediaStreamWithManualRedirects(
              freshItem.url,
              method,
              isInline,
              rangeHeader,
              freshItem.cookie || fresh.cookie,
              allowThirdParty,
              maxBytes
            );
          }
        }
      } else if (detection.isValid && detection.platform === 'instagram') {
        const fresh = await extractInstagram(
          detection.identifier || '',
          extractorEnv,
          detection.kind === 'profile' ? 'profile' : 'post',
          undefined,
          allowThirdParty
        );
        if (fresh.ok && fresh.items?.length) {
          const freshItem = fresh.items[0];
          if (freshItem?.url) {
            attempt = await fetchMediaStreamWithManualRedirects(
              freshItem.url,
              method,
              isInline,
              rangeHeader,
              freshItem.cookie || fresh.cookie,
              allowThirdParty,
              maxBytes
            );
          }
        }
      } else if (detection.isValid && detection.platform === 'x') {
        const fresh = await extractX(detection.identifier || '');
        if (fresh.ok && fresh.items?.length) {
          const freshItem = fresh.items[0];
          if (freshItem?.url) {
            attempt = await fetchMediaStreamWithManualRedirects(
              freshItem.url,
              method,
              isInline,
              rangeHeader,
              undefined,
              allowThirdParty,
              maxBytes
            );
          }
        }
      } else if (detection.isValid && detection.platform === 'facebook') {
        const fresh = await extractFacebook(detection.cleanUrl, detection.identifier);
        if (fresh.ok && fresh.items?.length) {
          const freshItem = fresh.items[0];
          if (freshItem?.url) {
            attempt = await fetchMediaStreamWithManualRedirects(
              freshItem.url,
              method,
              isInline,
              rangeHeader,
              undefined,
              allowThirdParty,
              maxBytes
            );
          }
        }
      } else if (detection.isValid && detection.platform === 'linkedin') {
        const fresh = await extractLinkedIn(detection.identifier || '', {
          bypassCache: true,
        });
        if (fresh.ok && fresh.items?.length) {
          const freshItem = fresh.items[0];
          if (freshItem?.url) {
            attempt = await fetchMediaStreamWithManualRedirects(
              freshItem.url,
              method,
              isInline,
              rangeHeader,
              undefined,
              allowThirdParty,
              maxBytes
            );
          }
        }
      }
    } catch {
      // Ignorer si l'auto-heal échoue
    }
  }

  const downloadPlatform = inferDownloadPlatform(
    sourcePageUrl,
    rawTargetUrl,
    safeFilename
  );

  const upstreamRes = attempt.response;
  if (!upstreamRes) {
    if (attempt.invalidMedia) {
      return new Response(
        JSON.stringify({
          errorCode: 'INVALID_IMAGE',
          error:
            'Le serveur distant a renvoyé une page HTML au lieu d’un fichier image valide.',
        }),
        {
          status: 422,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        }
      );
    }

    const isExpiredLinkedInUrl =
      downloadPlatform === 'linkedin' &&
      (isLinkedInImageUrlExpired(rawTargetUrl) ||
        attempt.httpStatus === 401 ||
        attempt.httpStatus === 403 ||
        attempt.httpStatus === 410);

    if (isExpiredLinkedInUrl) {
      return new Response(
        JSON.stringify({
          errorCode: 'IMAGE_EXPIRED',
          error:
            'Le lien signé de la photo de profil LinkedIn a expiré. Veuillez relancer l\'extraction.',
        }),
        {
          status: 410,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        }
      );
    }

    return new Response(
      JSON.stringify({
        error:
          'Le flux média distant a expiré ou est temporairement indisponible. Veuillez relancer l\'extraction.',
      }),
      {
        status: 502,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    );
  }

  let contentType = inferMimeType(
    safeFilename,
    upstreamRes.headers.get('Content-Type'),
    isInline
  );

  let verifiedBodyStream: ReadableStream<Uint8Array> | null = upstreamRes.body;

  // Pour les images LinkedIn (ou tout flux image/* LinkedIn), vérifier les magic bytes du premier bloc avant d'envoyer 200 OK
  if (
    downloadPlatform === 'linkedin' &&
    method !== 'HEAD' &&
    !rangeHeader &&
    upstreamRes.body
  ) {
    const reader = upstreamRes.body.getReader();
    const headChunks: Uint8Array[] = [];
    let headLen = 0;

    while (headLen < 16) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        headChunks.push(value);
        headLen += value.byteLength;
      }
    }

    const headBuffer = new Uint8Array(headLen);
    let offset = 0;
    for (const c of headChunks) {
      headBuffer.set(c, offset);
      offset += c.byteLength;
    }

    const detectedMagic = detectImageMagicBytes(headBuffer);
    if (!detectedMagic) {
      try {
        await reader.cancel();
      } catch {
        // Ignorer
      }
      return new Response(
        JSON.stringify({
          errorCode: 'INVALID_IMAGE',
          error:
            'Le fichier récupéré depuis le CDN n’est pas une image valide (signature binaire invalide).',
        }),
        {
          status: 422,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        }
      );
    }

    contentType =
      detectedMagic === 'png'
        ? 'image/png'
        : detectedMagic === 'webp'
        ? 'image/webp'
        : detectedMagic === 'gif'
        ? 'image/gif'
        : 'image/jpeg';

    verifiedBodyStream = new ReadableStream<Uint8Array>({
      start(controller) {
        if (headBuffer.byteLength > 0) {
          controller.enqueue(headBuffer);
        }
      },
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        if (value) {
          controller.enqueue(value);
        }
      },
      async cancel() {
        try {
          await reader.cancel();
        } catch {
          // Ignorer
        }
      },
    });
  }

  const responseHeaders = new Headers({
    ...buildApiCorsHeaders(context.request, {
      exposeHeaders:
        'Content-Disposition, Content-Length, Content-Range, Accept-Ranges',
    }),
    'Content-Type': contentType,
    'Cache-Control': isInline ? 'public, max-age=3600' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });

  let finalFilename = safeFilename;
  const requestedExt = (reqUrl.searchParams.get('ext') || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (
    requestedExt &&
    !/\.[a-z0-9]{2,5}$/i.test(finalFilename)
  ) {
    finalFilename = `${finalFilename}.${requestedExt}`;
  } else if (
    contentType.startsWith('image/') &&
    !/\.(?:jpg|jpeg|png|webp|gif)$/i.test(finalFilename)
  ) {
    const inferredExt = contentType.includes('png')
      ? 'png'
      : contentType.includes('webp')
      ? 'webp'
      : contentType.includes('gif')
      ? 'gif'
      : 'jpg';
    finalFilename = `${finalFilename}.${inferredExt}`;
  }

  if (isInline) {
    responseHeaders.set(
      'Content-Disposition',
      `inline; filename="${finalFilename}"`
    );
  } else {
    responseHeaders.set(
      'Content-Disposition',
      `attachment; filename="${finalFilename}"`
    );
  }

  const contentLength = upstreamRes.headers.get('Content-Length');
  if (contentLength) {
    responseHeaders.set('Content-Length', contentLength);
  }

  const contentRange = upstreamRes.headers.get('Content-Range');
  if (contentRange) {
    responseHeaders.set('Content-Range', contentRange);
  }

  const acceptRanges = upstreamRes.headers.get('Accept-Ranges');
  if (acceptRanges) {
    responseHeaders.set('Accept-Ranges', acceptRanges);
  } else if (
    !isInline ||
    contentType.startsWith('video/') ||
    contentType.startsWith('audio/')
  ) {
    responseHeaders.set('Accept-Ranges', 'bytes');
  }

  const shouldTrackDownloadMetric =
    !isInline &&
    !isManualTest &&
    method !== 'HEAD' &&
    rate.firstRequestForFile !== false;
  const isSelectionDownload = reqUrl.searchParams.get('sel') === '1';
  const isStoryDownload = reqUrl.searchParams.get('story') === '1';
  const trackedSuccessPlatform = isStoryDownload ? 'instagram' : downloadPlatform;
  const explicitKind = (reqUrl.searchParams.get('ckind') || '').trim();
  const downloadContentKind =
    explicitKind ||
    (isStoryDownload
      ? 'story'
      : safeFilename.toLowerCase().includes('_profile.')
      ? 'profile'
      : contentType.startsWith('video/')
      ? 'video'
      : contentType.startsWith('audio/')
      ? 'audio'
      : contentType.startsWith('image/')
      ? 'image'
      : null);
  const downloadEngineFn =
    (reqUrl.searchParams.get('efn') || '').trim() ||
    (isStoryDownload ? 'instagram.story' : null);
  const downloadEngineStage =
    (reqUrl.searchParams.get('estage') || '').trim() || null;

  if (shouldTrackDownloadMetric) {
    const startEvents: Array<
      'download_started' | 'selection_download' | 'story_download'
    > = ['download_started'];
    if (isSelectionDownload) startEvents.push('selection_download');
    if (isStoryDownload) startEvents.push('story_download');

    scheduleBackground(
      context,
      incrementDailyMetrics(context.env, trackedSuccessPlatform, startEvents)
    );
  }

  const recordCompletedDownload = (): void => {
    if (!shouldTrackDownloadMetric) return;
    scheduleBackground(
      context,
      incrementDailyMetrics(context.env, downloadPlatform, ['download_success'])
    );
    scheduleBackground(
      context,
      logDownloadSuccess(context.env, {
        platform: trackedSuccessPlatform,
        contentKind: downloadContentKind,
        engineFn: downloadEngineFn,
        engineStage: downloadEngineStage,
        durationMs: Math.max(0, Date.now() - startedAt),
        country: downloadCountry,
      })
    );
  };

  if (verifiedBodyStream && method !== 'HEAD') {
    const limitedStream = verifiedBodyStream.pipeThrough(
      createByteLimitTransformStream(maxBytes, () => {
        recordCompletedDownload();
      })
    );

    return new Response(limitedStream, {
      status: upstreamRes.status,
      headers: responseHeaders,
    });
  }

  recordCompletedDownload();

  return new Response(method === 'HEAD' ? null : verifiedBodyStream, {
    status: upstreamRes.status,
    headers: responseHeaders,
  });
};
