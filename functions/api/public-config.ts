import { type AdminEnv } from '../_lib/db.ts';
import { buildApiCorsHeaders } from '../_lib/cors.ts';
import { getSystemSettings } from '../_lib/settings.ts';
import {
  getTurnstileSiteKey,
  isTurnstileEnabled,
} from '../_lib/turnstile.ts';

export interface PagesContext {
  request: Request;
  env?: AdminEnv;
}

/**
 * GET /api/public-config
 * Returns non-sensitive runtime toggles for the public frontend:
 * - maintenance mode
 * - enabled platforms (tiktok, instagram)
 * - ads_enabled flag
 * Cached briefly (15s browser, 30s edge) and resilient to D1 downtime.
 */
export async function onRequestGet(context: PagesContext): Promise<Response> {
  const env = context.env || {};
  const settings = await getSystemSettings(env);
  const turnstileEnabled = isTurnstileEnabled(env);
  const turnstileSiteKey = turnstileEnabled ? getTurnstileSiteKey(env) : '';

  return new Response(
    JSON.stringify({
      ok: true,
      maintenance: settings.maintenance,
      platforms: {
        tiktok: settings.platform_tiktok,
        instagram: settings.platform_instagram,
        x: settings.platform_x,
        facebook: settings.platform_facebook,
        linkedin: settings.platform_linkedin,
      },
      ads_enabled: settings.ads_enabled,
      ads_adsterra_enabled: settings.ads_adsterra_enabled,
      feature_stories: settings.feature_stories,
      turnstile_enabled: turnstileEnabled,
      turnstile_site_key: turnstileSiteKey,
    }),
    {
      status: 200,
      headers: {
        ...buildApiCorsHeaders(context.request),
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=60',
      },
    }
  );
}
