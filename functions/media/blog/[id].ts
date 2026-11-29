/**
 * Service public des photos du blog stockées en D1 (`blog_media`) :
 * GET /media/blog/<id>
 *
 * - Cache immuable 1 an (`public, max-age=31536000, immutable`)
 * - En-têtes de sécurité (`X-Content-Type-Options: nosniff`, `Content-Type: image/webp`)
 * - Validation stricte de l'identifiant (aucune injection, aucun chemin relatif)
 */

import { ensureD1Schema, getDb, type AdminEnv } from '../../_lib/db.ts';

const VALID_MEDIA_ID_REGEX = /^[a-z0-9_-]{8,64}$/i;

function toUint8Array(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  if (Array.isArray(raw)) {
    return new Uint8Array(raw as number[]);
  }
  return null;
}

export async function serveBlogMediaById(
  rawId: string,
  request: Request,
  env: AdminEnv
): Promise<Response> {
  const cleanId = String(rawId || '')
    .trim()
    .replace(/\.webp$/i, '');

  if (!VALID_MEDIA_ID_REGEX.test(cleanId)) {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const db = getDb(env);
  if (!db) {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  await ensureD1Schema(db);

  const row = await db
    .prepare(
      'SELECT id, mime_type, size_bytes, data FROM blog_media WHERE id = ? LIMIT 1'
    )
    .bind(cleanId)
    .first<{
      id: string;
      mime_type: string;
      size_bytes: number;
      data: unknown;
    }>();

  if (!row) {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const etag = `"blog-media-${row.id}"`;
  const ifNoneMatch = request.headers.get('If-None-Match');
  if (ifNoneMatch && ifNoneMatch.trim() === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const bytes = toUint8Array(row.data);
  if (!bytes || bytes.byteLength === 0) {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const mimeType =
    row.mime_type === 'image/webp' ? 'image/webp' : 'image/webp';
  const headers = new Headers({
    'Content-Type': mimeType,
    'Content-Length': String(bytes.byteLength),
    'Cache-Control': 'public, max-age=31536000, immutable',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `inline; filename="${row.id}.webp"`,
  });

  if (request.method === 'HEAD') {
    return new Response(null, { status: 200, headers });
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Response(copy.buffer, { status: 200, headers });
}

export async function onRequestGet(context: {
  request: Request;
  env: AdminEnv;
  params?: { id?: string };
}): Promise<Response> {
  const id =
    context.params?.id ||
    new URL(context.request.url).pathname.replace(/^\/media\/blog\//, '');
  return serveBlogMediaById(id, context.request, context.env);
}

export async function onRequestHead(context: {
  request: Request;
  env: AdminEnv;
  params?: { id?: string };
}): Promise<Response> {
  const id =
    context.params?.id ||
    new URL(context.request.url).pathname.replace(/^\/media\/blog\//, '');
  return serveBlogMediaById(id, context.request, context.env);
}
