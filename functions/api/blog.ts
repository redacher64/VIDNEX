import { getDb, type AdminEnv } from '../_lib/db.ts';
import { loadPublicD1BlogOverlay } from '../_lib/blogPublic.ts';

/**
 * GET /api/blog
 * Public read-only endpoint returning published D1 blog articles and suppression tombstones
 * so client-side navigation reflects admin edits, photos, publishes, and trashes without redeploy.
 * Draft and trashed content bodies are never exposed.
 */
export async function onRequestGet(context: {
  request: Request;
  env: AdminEnv;
}): Promise<Response> {
  const { env } = context;
  const db = getDb(env);

  if (!db) {
    return new Response(
      JSON.stringify({
        ok: true,
        articles: [],
        suppressedArticleIds: [],
        suppressedTranslations: {},
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      }
    );
  }

  try {
    const overlay = await loadPublicD1BlogOverlay(db);
    return new Response(
      JSON.stringify({
        ok: true,
        ...overlay,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      }
    );
  } catch {
    return new Response(
      JSON.stringify({
        ok: false,
        articles: [],
        suppressedArticleIds: [],
        suppressedTranslations: {},
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
