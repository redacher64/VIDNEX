import { SITE_URL } from '../src/config/site.ts';
import { resolveBlogRedirectPath } from '../src/i18n/config.ts';
import {
  type AdminEnv,
  type ExecutionContextLike,
  getRawClientIp,
  hashIpAddress,
} from './_lib/db.ts';
import {
  requirePermission,
  resolveAdminRoutePermission,
} from './_lib/auth.ts';
import {
  isIpBlockedInTable,
  recordRejectedRequest,
} from './_lib/security.ts';
import { buildApiCorsHeaders, resolveAllowedCorsOrigin } from './_lib/cors.ts';

export interface MiddlewareContext {
  request: Request;
  env?: AdminEnv;
  ctx?: ExecutionContextLike;
  waitUntil?: (promise: Promise<unknown>) => void;
  next: () => Promise<Response>;
}

/**
 * Checks if the request hostname is a preview or secondary subdomain
 * (.pages.dev, .workers.dev, redacher64.vidnex.space, or any non-www subdomain of SITE_URL)
 * while SITE_URL is a custom production domain, to prevent duplicate indexing (ÉTAPE 5).
 */
export function isPreviewHostRequiringNoindex(
  requestHost: string,
  siteUrl: string = SITE_URL
): boolean {
  const cleanHost = (requestHost || '').split(':')[0].toLowerCase();
  if (!cleanHost) return false;

  let canonicalHost = 'vidnex.space';
  try {
    canonicalHost = new URL(siteUrl).hostname.toLowerCase();
  } catch {
    // Keep default canonical host
  }

  if (cleanHost === canonicalHost || cleanHost === `www.${canonicalHost}`) {
    return false;
  }

  if (
    cleanHost === 'redacher64.vidnex.space' ||
    cleanHost.endsWith(`.${canonicalHost}`) ||
    cleanHost.endsWith('.pages.dev') ||
    cleanHost.endsWith('.workers.dev')
  ) {
    return true;
  }

  return false;
}

/**
 * Cloudflare Pages / Worker Middleware:
 * - Redirects /blog and /blog/{slug} (plus legacy blog slugs) with HTTP 301 to /en/blog and /en/blog/{slug}.
 * - Protects all /api/admin/* routes (except /api/admin/login and OPTIONS) by verifying the signed HMAC session cookie,
 *   re-reading D1 user permissions/session_version, and enforcing `requirePermission` with default = deny (owner only).
 * - Adds X-Robots-Tag: noindex, nofollow on /admin, /api/*, and .pages.dev / .workers.dev preview domains.
 * - Passes all other public routes through with zero overhead.
 */
export async function onRequest(context: MiddlewareContext): Promise<Response> {
  const { request, env = {}, next } = context;
  const ctx: ExecutionContextLike | undefined =
    context.ctx || (context.waitUntil ? { waitUntil: context.waitUntil } : undefined);
  const url = new URL(request.url);
  const pathname = url.pathname;

  // Vérification prioritaire : table D1 `blocked_ips` (blocage automatique 24h)
  const rawIp = getRawClientIp(request);
  const ipHash = await hashIpAddress(rawIp, env.IP_HASH_SALT);
  const nowMs = Date.now();
  const ipBlock = await isIpBlockedInTable(env, ipHash, nowMs);
  if (ipBlock.blocked) {
    await recordRejectedRequest(env, ctx, nowMs);
    const retryAfter = String(ipBlock.retryAfterSec || 86400);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: {
            code: 'IP_BLOCKED',
            message:
              'Votre adresse IP a été temporairement bloquée pendant 24h suite à des requêtes excessives.',
          },
        }),
        {
          status: 403,
          headers: {
            ...buildApiCorsHeaders(request),
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Retry-After': retryAfter,
            'X-Robots-Tag': 'noindex, nofollow',
          },
        }
      );
    }
    return new Response(
      'Accès temporairement bloqué (24h) suite à des requêtes excessives.',
      {
        status: 403,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'Retry-After': retryAfter,
          'X-Robots-Tag': 'noindex, nofollow',
        },
      }
    );
  }

  const blogRedirectTarget = resolveBlogRedirectPath(pathname);
  if (blogRedirectTarget) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: `${url.origin}${blogRedirectTarget}${url.search}`,
        'Cache-Control': 'public, max-age=31536000',
      },
    });
  }

  // Trailing slash 301 redirection on non-root paths (GET & HEAD)
  if (
    pathname !== '/' &&
    pathname.endsWith('/') &&
    (request.method === 'GET' || request.method === 'HEAD')
  ) {
    const cleanPathname = pathname.replace(/\/+$/, '') || '/';
    const isWww = url.hostname.toLowerCase() === 'www.vidnex.space';
    const targetOrigin = isWww ? SITE_URL : url.origin;
    return new Response(null, {
      status: 301,
      headers: {
        Location: `${targetOrigin}${cleanPathname}${url.search}`,
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }

  const isAdminPage = pathname === '/admin' || pathname.startsWith('/admin/');
  const isAdminApi =
    pathname === '/api/admin' || pathname.startsWith('/api/admin/');
  const isAnyApi = pathname === '/api' || pathname.startsWith('/api/');
  const isPreviewHost = isPreviewHostRequiringNoindex(url.hostname, SITE_URL);

  // Enforce authentication and RBAC permissions on /api/admin/* (except /api/admin/login and preflight OPTIONS)
  if (
    isAdminApi &&
    pathname !== '/api/admin/login' &&
    request.method !== 'OPTIONS'
  ) {
    const routePerm = resolveAdminRoutePermission(pathname, request.method);
    const authResult = await requirePermission(request, env, routePerm.perm, {
      allowMustChangePassword: routePerm.allowMustChangePassword,
    });
    if (!authResult.ok) {
      return authResult.response;
    }
  }

  const response = await next();

  const isOgAsset = pathname.startsWith('/og/');

  if (!isOgAsset && (isAdminPage || isAnyApi || isPreviewHost)) {
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    if (isAnyApi && headers.get('Access-Control-Allow-Origin') === '*') {
      headers.set('Access-Control-Allow-Origin', resolveAllowedCorsOrigin(request));
      headers.append('Vary', 'Origin');
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  return response;
}
