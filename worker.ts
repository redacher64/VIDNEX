import {
  onRequestGet as extractGet,
  onRequestPost as extractPost,
  onRequestOptions as extractOptions,
  type Env as ExtractEnv,
} from './functions/api/extract.ts';
import {
  onRequestGet as downloadGet,
  onRequestOptions as downloadOptions,
} from './functions/api/download.ts';
import {
  onRequestGet as storiesGet,
  onRequestPost as storiesPost,
  onRequestOptions as storiesOptions,
} from './functions/api/stories.ts';
import { onRequestGet as publicConfigGet } from './functions/api/public-config.ts';
import {
  onRequestGet as turnstileVerifyGet,
  onRequestPost as turnstileVerifyPost,
} from './functions/api/turnstile-verify.ts';
import {
  onRequestPost as visitPost,
  onRequestOptions as visitOptions,
} from './functions/api/visit.ts';
import {
  onRequestGet as adminLoginGet,
  onRequestPost as adminLoginPost,
} from './functions/api/admin/login.ts';
import { onRequestPost as adminLogoutPost } from './functions/api/admin/logout.ts';
import { onRequestGet as adminStatsGet } from './functions/api/admin/stats.ts';
import {
  onRequestGet as adminHealthGet,
  onRequestPost as adminHealthPost,
} from './functions/api/admin/health.ts';
import {
  onRequestGet as adminSettingsGet,
  onRequestPost as adminSettingsPost,
} from './functions/api/admin/settings.ts';
import {
  onRequestGet as adminBlocklistGet,
  onRequestPost as adminBlocklistPost,
  onRequestDelete as adminBlocklistDelete,
} from './functions/api/admin/blocklist.ts';
import {
  onRequestGet as adminBlockedIpsGet,
  onRequestDelete as adminBlockedIpsDelete,
} from './functions/api/admin/blocked-ips.ts';
import {
  onRequestPost as contactPost,
  onRequestOptions as contactOptions,
} from './functions/api/contact.ts';
import {
  onRequestPost as dmcaPost,
  onRequestOptions as dmcaOptions,
} from './functions/api/dmca.ts';
import { onRequestGet as adminActivityGet } from './functions/api/admin/activity.ts';
import { onRequestGet as adminSuccessLogGet } from './functions/api/admin/success-log.ts';
import {
  onRequestGet as adminUsersGet,
  onRequestPost as adminUsersPost,
  onRequestDelete as adminUsersDelete,
} from './functions/api/admin/users.ts';
import {
  onRequestGet as adminAccountGet,
  onRequestPost as adminAccountPost,
} from './functions/api/admin/account.ts';
import {
  onRequestGet as adminBlogGet,
  onRequestPost as adminBlogPost,
  onRequestPut as adminBlogPut,
  onRequestDelete as adminBlogDelete,
} from './functions/api/admin/blog.ts';
import { onRequestPost as adminBlogUploadPost } from './functions/api/admin/blog-upload.ts';
import { serveBlogMediaById } from './functions/media/blog/[id].ts';
import { onRequestGet as publicBlogGet } from './functions/api/blog.ts';
import { onRequestGet as adminVisitorsGet } from './functions/api/admin/visitors.ts';
import { onRequest as adminMiddleware } from './functions/_middleware.ts';
import {
  getDb,
  type ExecutionContextLike,
} from './functions/_lib/db.ts';
import {
  buildDynamicLocaleSitemapXml,
  buildDynamicSitemapIndexXml,
  hasD1OverlayChanges,
  loadPublicD1BlogOverlay,
  lookupD1BlogRedirect,
  rewriteHtmlHeadForBlogRoute,
} from './functions/_lib/blogPublic.ts';
import {
  clearDynamicBlogData,
  getPublishedArticleBySlug,
  isBlogHubLocale,
  setDynamicBlogData,
  type BlogLocale,
} from './src/data/blogArticles.ts';
import {
  resolveBlogRedirectPath,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from './src/i18n/config.ts';
import { buildApiCorsHeaders } from './functions/_lib/cors.ts';

export interface WorkerEnv extends ExtractEnv {
  ASSETS?: {
    fetch: (request: Request) => Promise<Response>;
  };
  [key: string]: unknown;
}

async function routeInner(
  request: Request,
  env: WorkerEnv,
  ctx?: ExecutionContextLike
): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (pathname === '/api/extract') {
    if (request.method === 'OPTIONS') return extractOptions({ request });
    if (request.method === 'GET') {
      return extractGet({ request, env, ctx });
    }
    if (request.method === 'POST') {
      return extractPost({ request, env, ctx });
    }
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/download') {
    if (request.method === 'OPTIONS') return downloadOptions({ request });
    if (request.method === 'GET' || request.method === 'HEAD') {
      return downloadGet({
        request,
        env,
        ctx,
      });
    }
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/stories') {
    if (request.method === 'OPTIONS') return storiesOptions({ request });
    if (request.method === 'GET') {
      return storiesGet({ request, env, ctx });
    }
    if (request.method === 'POST') {
      return storiesPost({ request, env, ctx });
    }
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/public-config') {
    if (request.method === 'GET') {
      return publicConfigGet({ request, env });
    }
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/turnstile-verify') {
    if (request.method === 'GET') {
      return turnstileVerifyGet({ request, env, ctx });
    }
    if (request.method === 'POST') {
      return turnstileVerifyPost({ request, env, ctx });
    }
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/visit') {
    if (request.method === 'OPTIONS') return visitOptions({ request });
    if (request.method === 'POST') return visitPost({ request, env, ctx });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/login') {
    if (request.method === 'GET') return adminLoginGet({ request, env });
    if (request.method === 'POST') return adminLoginPost({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/logout') {
    if (request.method === 'POST') return adminLogoutPost({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/stats') {
    if (request.method === 'GET') return adminStatsGet({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/health') {
    if (request.method === 'GET') return adminHealthGet({ request, env });
    if (request.method === 'POST') return adminHealthPost({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/settings') {
    if (request.method === 'GET') return adminSettingsGet({ request, env });
    if (request.method === 'POST') return adminSettingsPost({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/blocklist') {
    if (request.method === 'GET') return adminBlocklistGet({ request, env });
    if (request.method === 'POST') return adminBlocklistPost({ request, env });
    if (request.method === 'DELETE') return adminBlocklistDelete({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/blocked-ips') {
    if (request.method === 'GET') return adminBlockedIpsGet({ request, env });
    if (request.method === 'DELETE') return adminBlockedIpsDelete({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/contact') {
    if (request.method === 'OPTIONS') return contactOptions({ request });
    if (request.method === 'POST') return contactPost({ request, env, ctx });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/dmca') {
    if (request.method === 'OPTIONS') return dmcaOptions({ request });
    if (request.method === 'POST') return dmcaPost({ request, env, ctx });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/activity') {
    if (request.method === 'GET') return adminActivityGet({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/success-log') {
    if (request.method === 'GET') return adminSuccessLogGet({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/users') {
    if (request.method === 'GET') return adminUsersGet({ request, env });
    if (request.method === 'POST') return adminUsersPost({ request, env });
    if (request.method === 'DELETE') return adminUsersDelete({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/account') {
    if (request.method === 'GET') return adminAccountGet({ request, env });
    if (request.method === 'POST') return adminAccountPost({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/blog') {
    if (request.method === 'GET') return adminBlogGet({ request, env });
    if (request.method === 'POST') return adminBlogPost({ request, env });
    if (request.method === 'PUT') return adminBlogPut({ request, env });
    if (request.method === 'DELETE') return adminBlogDelete({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/blog/upload') {
    if (request.method === 'POST') return adminBlogUploadPost({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/blog') {
    if (request.method === 'GET') return publicBlogGet({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  const blogMediaMatch = pathname.match(/^\/media\/blog\/([a-zA-Z0-9_-]+)$/);
  if (blogMediaMatch) {
    if (request.method === 'GET' || request.method === 'HEAD') {
      return serveBlogMediaById(blogMediaMatch[1], request, env);
    }
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/visitors') {
    if (request.method === 'GET') return adminVisitorsGet({ request, env });
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/health') {
    return new Response(
      JSON.stringify({
        status: 'ok',
        platform: 'cloudflare-pages-functions',
        engines: ['tiktok_tikwm_and_html', 'instagram_embed_graphql_and_session'],
        igAccountConnected: Boolean(env.IG_SESSION_ID || env.IG_COOKIES),
        d1Connected: Boolean(env.DB),
      }),
      {
        headers: {
          ...buildApiCorsHeaders(request),
          'Content-Type': 'application/json',
        },
      }
    );
  }

  if (pathname === '/llms.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
    const { buildLlmsTxt } = await import('./src/i18n/config.ts');
    const { SITE_URL } = await import('./src/config/site.ts');
    const db = getDb(env);
    let bodyText: string;
    let hasLiveOverlay = false;
    if (db) {
      try {
        const overlay = await loadPublicD1BlogOverlay(db);
        hasLiveOverlay = hasD1OverlayChanges(overlay);
        setDynamicBlogData(overlay);
        try {
          bodyText = buildLlmsTxt(SITE_URL);
        } finally {
          clearDynamicBlogData();
        }
      } catch {
        bodyText = buildLlmsTxt(SITE_URL);
      }
    } else {
      bodyText = buildLlmsTxt(SITE_URL);
    }
    return new Response(request.method === 'HEAD' ? null : bodyText, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': hasLiveOverlay
          ? 'public, max-age=0, must-revalidate'
          : 'public, max-age=3600',
      },
    });
  }

  // Dynamic sitemaps reflecting live D1 blog publications, lastmod updates, and trashed exclusions
  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    (pathname === '/sitemap.xml' ||
      pathname === '/sitemap-index.xml' ||
      /^\/sitemap-([a-z]{2})\.xml$/i.test(pathname))
  ) {
    const db = getDb(env);
    if (db) {
      try {
        const overlay = await loadPublicD1BlogOverlay(db);
        if (hasD1OverlayChanges(overlay) || !env.ASSETS) {
          const { SITE_URL } = await import('./src/config/site.ts');
          let xml: string | null = null;
          setDynamicBlogData(overlay);
          try {
            if (pathname === '/sitemap.xml' || pathname === '/sitemap-index.xml') {
              xml = buildDynamicSitemapIndexXml(SITE_URL);
            } else {
              const locMatch = pathname.match(/^\/sitemap-([a-z]{2})\.xml$/i);
              const candidateLoc = locMatch ? (locMatch[1].toLowerCase() as SupportedLocale) : null;
              if (candidateLoc && SUPPORTED_LOCALES.includes(candidateLoc)) {
                xml = buildDynamicLocaleSitemapXml(SITE_URL, candidateLoc);
              }
            }
          } finally {
            clearDynamicBlogData();
          }
          if (xml !== null) {
            return new Response(request.method === 'HEAD' ? null : xml, {
              status: 200,
              headers: {
                'Content-Type': 'application/xml; charset=utf-8',
                'Cache-Control': 'public, max-age=0, must-revalidate',
              },
            });
          }
        }
      } catch {
        // Fall back gracefully to static sitemap assets
      }
    }
  }

  // Live D1 blog route serving: 301 redirects, true 404 for trashed/unpublished articles,
  // and live <head> + window.__VIDNEX_BLOG_D1__ hydration without redeploy
  const publicBlogRouteMatch = pathname.match(
    /^\/([a-z]{2})\/blog(?:\/([^/]+))?$/i
  );
  if (
    publicBlogRouteMatch &&
    (request.method === 'GET' || request.method === 'HEAD') &&
    isBlogHubLocale(publicBlogRouteMatch[1].toLowerCase())
  ) {
    const blogLoc = publicBlogRouteMatch[1].toLowerCase() as BlogLocale;
    const rawSlug = publicBlogRouteMatch[2] ? decodeURIComponent(publicBlogRouteMatch[2]) : null;
    const db = getDb(env);

    if (db) {
      try {
        if (rawSlug) {
          const redirect = await lookupD1BlogRedirect(db, blogLoc, rawSlug);
          if (redirect) {
            return new Response(null, {
              status: redirect.statusCode || 301,
              headers: {
                Location: `${url.origin}${redirect.targetPath}${url.search}`,
                'Cache-Control': 'public, max-age=3600',
              },
            });
          }
        }

        const overlay = await loadPublicD1BlogOverlay(db);
        if (hasD1OverlayChanges(overlay)) {
          let articleMissing = false;
          let headMeta: Awaited<
            ReturnType<typeof import('./src/i18n/hreflang.ts')['buildHeadMetadataForRoute']>
          > | null = null;

          const { buildHeadMetadataForRoute } = await import('./src/i18n/hreflang.ts');
          setDynamicBlogData(overlay);
          try {
            if (rawSlug) {
              const resolved = getPublishedArticleBySlug(blogLoc, rawSlug);
              if (!resolved) {
                articleMissing = true;
              } else {
                headMeta = buildHeadMetadataForRoute(blogLoc, 'blog_article', rawSlug);
              }
            } else {
              headMeta = buildHeadMetadataForRoute(blogLoc, 'blog', null);
            }
          } finally {
            clearDynamicBlogData();
          }

          if (articleMissing) {
            if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
              const notFoundRes = await env.ASSETS.fetch(
                new Request(new URL('/404.html', url.origin).toString(), request)
              );
              if (notFoundRes.ok) {
                const headers = new Headers(notFoundRes.headers);
                headers.set('X-Robots-Tag', 'noindex, nofollow');
                headers.set('Cache-Control', 'no-store');
                return new Response(
                  request.method === 'HEAD' ? null : notFoundRes.body,
                  { status: 404, headers }
                );
              }
            }
            return new Response(request.method === 'HEAD' ? null : 'Not Found', {
              status: 404,
              headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'X-Robots-Tag': 'noindex, nofollow',
                'Cache-Control': 'no-store',
              },
            });
          }

          if (headMeta && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
            const targetHtmlPath = `${pathname.replace(/\/+$/, '')}/index.html`;
            let baseRes = await env.ASSETS.fetch(
              new Request(new URL(targetHtmlPath, url.origin).toString(), {
                method: 'GET',
                headers: request.headers,
              })
            );
            if (!baseRes.ok) {
              baseRes = await env.ASSETS.fetch(
                new Request(new URL('/index.html', url.origin).toString(), {
                  method: 'GET',
                  headers: request.headers,
                })
              );
            }
            if (baseRes.ok) {
              const rawHtml = await baseRes.text();
              const rewrittenHtml = rewriteHtmlHeadForBlogRoute(
                rawHtml,
                headMeta,
                overlay
              );
              const headers = new Headers(baseRes.headers);
              headers.set('Content-Type', 'text/html; charset=utf-8');
              headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
              headers.delete('content-length');
              return new Response(
                request.method === 'HEAD' ? null : rewrittenHtml,
                {
                  status: 200,
                  headers,
                }
              );
            }
          }
        }
      } catch {
        // Fall through to static asset serving if D1 fails transiently
      }
    }
  }

  if (
    pathname === '/.well-known/ai-catalog.json' ||
    pathname === '/.well-known/ard.json' ||
    pathname.startsWith('/.well-known/')
  ) {
    return new Response(request.method === 'HEAD' ? null : 'Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }

  // Static assets via Cloudflare Workers Static Assets binding
  if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
    const response = await env.ASSETS.fetch(request);
    const isTrailingSlashAssetRedirect =
      request.method === 'GET' &&
      (response.status === 307 || response.status === 308) &&
      (() => {
        const loc = response.headers.get('location') || '';
        return loc === `${pathname}/` || loc === `${url.origin}${pathname}/`;
      })();

    if (
      !isTrailingSlashAssetRedirect &&
      (response.status !== 404 || request.method !== 'GET')
    ) {
      if (pathname.startsWith('/og/') && pathname.endsWith('.jpg')) {
        const headers = new Headers(response.headers);
        headers.set('Content-Type', 'image/jpeg');
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      }
      if (
        pathname === '/sitemap.xml' ||
        /^\/sitemap-[a-z0-9-]+\.xml$/i.test(pathname)
      ) {
        const headers = new Headers(response.headers);
        headers.set('Content-Type', 'application/xml; charset=utf-8');
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      }
      if (pathname === '/sitemap.css') {
        const headers = new Headers(response.headers);
        headers.set('Content-Type', 'text/css; charset=utf-8');
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      }
      if (pathname === '/robots.txt' || pathname === '/llms.txt') {
        const headers = new Headers(response.headers);
        headers.set('Content-Type', 'text/plain; charset=utf-8');
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      }
      return response;
    }

    const { resolveRouteFromPathname } = await import('./src/i18n/config.ts');
    const resolved = resolveRouteFromPathname(pathname);
    const { parsePathname } = await import('./src/utils/i18nRouting.ts');
    const parsed = parsePathname(pathname);

    // Try the route's own pre-rendered HTML first (e.g. /es/blog -> /es/blog/index.html)
    // so localized pages never fall back to the French root /index.html.
    if (!parsed.isNotFound && !parsed.isAdmin) {
      const targetDir =
        resolved.canonicalPath && resolved.canonicalPath !== '/'
          ? resolved.canonicalPath.replace(/\/+$/, '')
          : pathname.replace(/\/+$/, '');
      if (targetDir && targetDir !== '/') {
        const prerenderedUrl = new URL(`${targetDir}/index.html`, url.origin);
        const prerenderedRes = await env.ASSETS.fetch(
          new Request(prerenderedUrl.toString(), request)
        );
        if (prerenderedRes.ok) {
          return new Response(prerenderedRes.body, {
            status: 200,
            headers: prerenderedRes.headers,
          });
        }
      }
    }

    // Known SPA/Admin routes fall back to index.html with 200
    if (!parsed.isNotFound || parsed.isAdmin) {
      const fallbackUrl = new URL('/index.html', url.origin);
      const fallbackReq = new Request(fallbackUrl.toString(), request);
      const fallbackRes = await env.ASSETS.fetch(fallbackReq);
      if (fallbackRes.ok) {
        return new Response(fallbackRes.body, {
          status: 200,
          headers: fallbackRes.headers,
        });
      }
    }

    // Unknown route -> serve /404.html with true HTTP 404 status (no soft 404)
    const notFoundUrl = new URL('/404.html', url.origin);
    const notFoundReq = new Request(notFoundUrl.toString(), request);
    const notFoundRes = await env.ASSETS.fetch(notFoundReq);
    if (notFoundRes.ok) {
      const headers = new Headers(notFoundRes.headers);
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(notFoundRes.body, {
        status: 404,
        headers,
      });
    }

    return response;
  }

  return new Response('Not Found', { status: 404 });
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv = {},
    ctx?: ExecutionContextLike
  ): Promise<Response> {
    const url = new URL(request.url);
    const isWww = url.hostname.toLowerCase() === 'www.vidnex.space';
    const hasTrailingSlash =
      url.pathname !== '/' &&
      url.pathname.endsWith('/') &&
      (request.method === 'GET' || request.method === 'HEAD');

    if (isWww || hasTrailingSlash) {
      const cleanPathname = hasTrailingSlash
        ? url.pathname.replace(/\/+$/, '') || '/'
        : url.pathname;
      const finalPathname =
        resolveBlogRedirectPath(cleanPathname) || cleanPathname;
      const targetHost = isWww ? 'vidnex.space' : url.host;
      const targetProtocol = isWww ? 'https:' : url.protocol;
      const targetUrl = `${targetProtocol}//${targetHost}${finalPathname}${url.search}`;
      return new Response(null, {
        status: 301,
        headers: {
          Location: targetUrl,
          'Cache-Control': 'public, max-age=31536000',
        },
      });
    }

    return adminMiddleware({
      request,
      env,
      ctx,
      next: () => routeInner(request, env, ctx),
    });
  },
};
