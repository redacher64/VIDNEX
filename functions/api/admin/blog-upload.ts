/**
 * Endpoint d'upload sécurisé des photos du blog VIDNEX :
 * POST /api/admin/blog/upload
 *
 * Règles strictes :
 * - Authentification admin requise : permission `blog.write` ou `blog.edit_all` (ou propriétaire)
 * - Protection CSRF / Origin obligatoire
 * - WebP uniquement vérifié côté serveur par magic bytes (`RIFF....WEBP` + flux VP8/VP8L/VP8X)
 * - Refus strict de SVG, HTML, JPEG/PNG non convertis, et tout fichier > 400 Ko
 * - Texte alternatif (`alt`) obligatoire et sans HTML brut
 * - Stockage dans Cloudflare D1 (`blog_media` BLOB), servi via `GET /media/blog/<id>`
 *   (aucun binding R2 payant requis).
 */

import {
  isValidCsrfOrigin,
  recordAuditLog,
  requirePermission,
} from '../../_lib/auth.ts';
import { ensureD1Schema, getDb, type AdminEnv } from '../../_lib/db.ts';
import { containsRawHtml } from '../../../src/utils/blogValidation.ts';

export const MAX_BLOG_IMAGE_BYTES = 400 * 1024; // 400 KB max after client WebP compression
const MAX_DIMENSION_PX = 4096;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * Inspecte les octets bruts d'un buffer pour valider qu'il s'agit strictement d'un
 * fichier WebP valide (RIFF....WEBP) et en extrait la largeur et hauteur réelles.
 * Rejette explicitement SVG/XML/HTML et tout autre format.
 */
export function inspectWebpBinary(bytes: Uint8Array): {
  ok: true;
  width: number;
  height: number;
} | {
  ok: false;
  code: string;
  message: string;
} {
  if (!bytes || bytes.byteLength < 30) {
    return {
      ok: false,
      code: 'INVALID_WEBP',
      message: 'Fichier image trop court ou corrompu. Seul le format WebP est accepté.',
    };
  }

  // Rejet explicite des payloads texte/SVG/XML/HTML déguisés
  const headText = readAscii(bytes, 0, Math.min(256, bytes.byteLength))
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.includes('<script') ||
    headText.includes('<svg')
  ) {
    return {
      ok: false,
      code: 'SVG_FORBIDDEN',
      message: 'Les fichiers SVG et contenus actifs sont strictement interdits.',
    };
  }

  const riff = readAscii(bytes, 0, 4);
  const webp = readAscii(bytes, 8, 12);
  if (riff !== 'RIFF' || webp !== 'WEBP') {
    return {
      ok: false,
      code: 'INVALID_WEBP_MAGIC',
      message:
        'Format non autorisé : seuls les fichiers WebP valides (signature RIFF/WEBP) sont acceptés.',
    };
  }

  const chunk = readAscii(bytes, 12, 16);
  let width = 0;
  let height = 0;

  if (chunk === 'VP8X') {
    if (bytes.byteLength < 30) {
      return {
        ok: false,
        code: 'INVALID_WEBP',
        message: 'En-tête WebP VP8X incomplet.',
      };
    }
    width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
    height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
  } else if (chunk === 'VP8L') {
    if (bytes.byteLength < 25 || bytes[20] !== 0x2f) {
      return {
        ok: false,
        code: 'INVALID_WEBP',
        message: 'En-tête WebP VP8L invalide.',
      };
    }
    const bits =
      bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
    width = (bits & 0x3fff) + 1;
    height = ((bits >>> 14) & 0x3fff) + 1;
  } else if (chunk === 'VP8 ') {
    if (
      bytes.byteLength < 30 ||
      bytes[23] !== 0x9d ||
      bytes[24] !== 0x01 ||
      bytes[25] !== 0x2a
    ) {
      return {
        ok: false,
        code: 'INVALID_WEBP',
        message: 'En-tête WebP VP8 invalide.',
      };
    }
    width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
    height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
  } else {
    return {
      ok: false,
      code: 'INVALID_WEBP_CHUNK',
      message: 'Sous-format WebP non reconnu.',
    };
  }

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    width > MAX_DIMENSION_PX ||
    height > MAX_DIMENSION_PX
  ) {
    return {
      ok: false,
      code: 'INVALID_DIMENSIONS',
      message: `Dimensions WebP hors limites (${width}×${height}).`,
    };
  }

  return { ok: true, width, height };
}

function generateRandomMediaId(): string {
  const randomBytes = new Uint8Array(12);
  crypto.getRandomValues(randomBytes);
  return Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequestPost(context: {
  request: Request;
  env: AdminEnv;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requirePermission(request, env, [
    'blog.write',
    'blog.edit_all',
  ]);
  if (!auth.ok) return auth.response;

  if (!isValidCsrfOrigin(request)) {
    return jsonResponse(
      { ok: false, code: 'CSRF_REJECTED', message: 'Origine de requête invalide.' },
      403
    );
  }

  const db = getDb(env);
  if (!db) {
    return jsonResponse(
      {
        ok: false,
        code: 'DB_UNAVAILABLE',
        message: 'Base de données D1 indisponible pour stocker l’image.',
      },
      503
    );
  }
  await ensureD1Schema(db);

  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    return jsonResponse(
      {
        ok: false,
        code: 'INVALID_CONTENT_TYPE',
        message: 'Envoi multipart/form-data requis.',
      },
      400
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonResponse(
      {
        ok: false,
        code: 'INVALID_FORM_DATA',
        message: 'Formulaire multipart illisible.',
      },
      400
    );
  }

  const fileEntry = formData.get('file');
  const altRaw = formData.get('alt');
  const alt = typeof altRaw === 'string' ? altRaw.trim() : '';

  if (!alt || alt.length < 2) {
    return jsonResponse(
      {
        ok: false,
        code: 'MISSING_IMAGE_ALT',
        message: 'Le texte alternatif (alt) est obligatoire pour chaque image.',
      },
      400
    );
  }
  if (alt.length > 300 || containsRawHtml(alt)) {
    return jsonResponse(
      {
        ok: false,
        code: 'INVALID_IMAGE_ALT',
        message: 'Le texte alternatif (alt) est invalide ou contient du HTML brut.',
      },
      400
    );
  }

  if (
    !fileEntry ||
    typeof fileEntry === 'string' ||
    typeof (fileEntry as Blob).arrayBuffer !== 'function'
  ) {
    return jsonResponse(
      {
        ok: false,
        code: 'MISSING_FILE',
        message: 'Aucun fichier image fourni.',
      },
      400
    );
  }

  const blob = fileEntry as File;
  const declaredType = (blob.type || '').toLowerCase().trim();
  const declaredName = (typeof blob.name === 'string' ? blob.name : '').toLowerCase();

  if (
    declaredType.includes('svg') ||
    declaredName.endsWith('.svg') ||
    declaredName.endsWith('.svgz')
  ) {
    return jsonResponse(
      {
        ok: false,
        code: 'SVG_FORBIDDEN',
        message: 'Les images SVG sont strictement interdites.',
      },
      400
    );
  }

  if (declaredType && declaredType !== 'image/webp') {
    return jsonResponse(
      {
        ok: false,
        code: 'INVALID_MIME_TYPE',
        message: `Format MIME "${declaredType}" non autorisé : convertissez l'image en WebP avant l'envoi.`,
      },
      400
    );
  }

  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  if (bytes.byteLength === 0) {
    return jsonResponse(
      { ok: false, code: 'EMPTY_FILE', message: 'Le fichier image est vide.' },
      400
    );
  }

  if (bytes.byteLength > MAX_BLOG_IMAGE_BYTES) {
    return jsonResponse(
      {
        ok: false,
        code: 'FILE_TOO_LARGE',
        message: `L'image compressée dépasse la limite de 400 Ko (${Math.ceil(
          bytes.byteLength / 1024
        )} Ko).`,
      },
      413
    );
  }

  const inspected = inspectWebpBinary(bytes);
  if (!inspected.ok) {
    return jsonResponse(
      { ok: false, code: inspected.code, message: inspected.message },
      400
    );
  }

  const id = generateRandomMediaId();
  const now = Date.now();
  const actor = auth.principal.login || 'owner';

  try {
    await db
      .prepare(
        `INSERT INTO blog_media (id, mime_type, width, height, size_bytes, alt, data, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        'image/webp',
        inspected.width,
        inspected.height,
        bytes.byteLength,
        alt,
        bytes,
        actor,
        now
      )
      .run();

    await recordAuditLog(
      env,
      actor,
      'blog.media_upload',
      `${id} (${inspected.width}x${inspected.height}, ${bytes.byteLength}B)`,
      now
    );
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        code: 'STORAGE_ERROR',
        message: `Impossible d'enregistrer l'image dans D1 : ${
          err instanceof Error ? err.message : String(err)
        }`,
      },
      500
    );
  }

  return jsonResponse(
    {
      ok: true,
      id,
      src: `/media/blog/${id}`,
      width: inspected.width,
      height: inspected.height,
      sizeBytes: bytes.byteLength,
      mimeType: 'image/webp',
      alt,
    },
    201
  );
}
