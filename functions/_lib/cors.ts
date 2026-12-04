/**
 * Centralised CORS policy for all `/api/*` endpoints.
 * Restricts `Access-Control-Allow-Origin` strictly to `https://vidnex.space`
 * and `https://www.vidnex.space` (never `*`, never reflects untrusted origins).
 */

export const CANONICAL_CORS_ORIGIN = 'https://vidnex.space';

export const ALLOWED_CORS_ORIGINS = new Set<string>([
  'https://vidnex.space',
  'https://www.vidnex.space',
]);

/**
 * Resolves the allowed `Access-Control-Allow-Origin` value for an incoming request.
 * Returns `https://www.vidnex.space` only when that exact Origin header is sent;
 * otherwise returns the canonical `https://vidnex.space`.
 */
export function resolveAllowedCorsOrigin(request?: Request | null): string {
  const originHeader = (request?.headers.get('Origin') || '').trim();
  if (originHeader && ALLOWED_CORS_ORIGINS.has(originHeader)) {
    return originHeader;
  }
  return CANONICAL_CORS_ORIGIN;
}

/**
 * Builds standard CORS headers with `Vary: Origin` so caches never mix apex & www headers.
 */
export function buildApiCorsHeaders(
  request?: Request | null,
  options?: {
    methods?: string;
    headers?: string;
    exposeHeaders?: string;
    maxAge?: string;
  }
): Record<string, string> {
  const out: Record<string, string> = {
    'Access-Control-Allow-Origin': resolveAllowedCorsOrigin(request),
    Vary: 'Origin',
  };
  if (options?.methods) {
    out['Access-Control-Allow-Methods'] = options.methods;
  }
  if (options?.headers) {
    out['Access-Control-Allow-Headers'] = options.headers;
  }
  if (options?.exposeHeaders) {
    out['Access-Control-Expose-Headers'] = options.exposeHeaders;
  }
  if (options?.maxAge) {
    out['Access-Control-Max-Age'] = options.maxAge;
  }
  return out;
}
