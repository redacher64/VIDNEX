import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOG_ARTICLES,
  BLOG_HUB_LOCALES,
  clearDynamicBlogData,
  getPublishedArticleBySlug,
  getPublishedArticlesForLocale,
  mergeStaticAndD1BlogArticles,
  setDynamicBlogData,
} from '../src/data/blogArticles.ts';
import {
  isValidSameOriginBlogImageSrc,
  parseRestrictedBlogMarkdown,
  sectionsToRestrictedMarkdown,
  validateBlogTranslationInput,
} from '../src/utils/blogValidation.ts';
import { computeBlogImageCropAndTarget } from '../src/utils/blogImageUpload.ts';
import {
  buildHeadMetadataForRoute,
  buildHreflangCluster,
} from '../src/i18n/hreflang.ts';
import {
  buildEditorStateFromSource,
  buildFullArticleSavePayload,
  buildPreviewResolvedArticle,
  buildUnifiedAdminBlogArticles,
  canEditSpecificBlogArticle,
  computePerLocaleBlogStats,
  filterAdminBlogArticles,
  resolveToolRouteForLocale,
} from '../src/pages/admin/blogAdminLogic.ts';
import {
  createMemoryD1Database,
  ensureD1Schema,
  type AdminEnv,
} from '../functions/_lib/db.ts';
import {
  ADMIN_COOKIE_NAME,
  createSignedSessionToken,
  hashPasswordPbkdf2,
} from '../functions/_lib/auth.ts';
import { onRequestPost as adminBlogPost } from '../functions/api/admin/blog.ts';
import { onRequestPost as adminBlogUploadPost } from '../functions/api/admin/blog-upload.ts';
import { serveBlogMediaById } from '../functions/media/blog/[id].ts';
import {
  buildDynamicLocaleSitemapXml,
  loadPublicD1BlogOverlay,
} from '../functions/_lib/blogPublic.ts';
import worker from '../worker.ts';

/**
 * Builds a minimal valid RIFF/WEBP VP8X binary header for testing magic-byte & dimension validation.
 */
function buildMinimalValidWebp(width = 1200, height = 630, extraBytes = 16): Uint8Array {
  const payloadSize = 10 + extraBytes;
  const totalSize = 12 + 8 + payloadSize;
  const buf = new Uint8Array(totalSize);
  const view = new DataView(buf.buffer);
  // "RIFF"
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, totalSize - 8, true);
  // "WEBP"
  buf.set([0x57, 0x45, 0x42, 0x50], 8);
  // "VP8X"
  buf.set([0x56, 0x50, 0x38, 0x58], 12);
  view.setUint32(16, payloadSize, true);
  // flags (4 bytes)
  buf.set([0, 0, 0, 0], 20);
  // canvas width - 1 (24-bit LE) at offset 24
  const wMinus1 = width - 1;
  buf[24] = wMinus1 & 0xff;
  buf[25] = (wMinus1 >> 8) & 0xff;
  buf[26] = (wMinus1 >> 16) & 0xff;
  // canvas height - 1 (24-bit LE) at offset 27
  const hMinus1 = height - 1;
  buf[27] = hMinus1 & 0xff;
  buf[28] = (hMinus1 >> 8) & 0xff;
  buf[29] = (hMinus1 >> 16) & 0xff;
  return buf;
}

async function createTestUserWithToken(
  env: AdminEnv,
  secret: string,
  login: string,
  permissions: string[]
): Promise<{ userId: number; token: string }> {
  const db = env.DB!;
  await ensureD1Schema(db);
  const hash = await hashPasswordPbkdf2('TestPass#2026!');
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO users (login, display_name, role_label, password_hash, must_change_password, active, permissions, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(login, login, 'Test Role', hash, 0, 1, JSON.stringify(permissions), now)
    .run();
  const row = await db
    .prepare(`SELECT id FROM users WHERE LOWER(login) = LOWER(?)`)
    .bind(login)
    .first<{ id: number }>();
  const userId = Number(row!.id);
  const token = await createSignedSessionToken(secret, now, {
    type: 'user',
    userId,
    login,
    sessionVersion: 1,
  });
  return { userId, token };
}

test('Restricted Markdown images, ordered lists, and same-origin src validation', () => {
  assert.equal(isValidSameOriginBlogImageSrc('/blog/tiktok-guide.webp'), true);
  assert.equal(isValidSameOriginBlogImageSrc('/media/blog/a1b2c3d4e5f60718293a4b5c'), true);
  assert.equal(isValidSameOriginBlogImageSrc('https://evil.example/photo.webp'), false);
  assert.equal(isValidSameOriginBlogImageSrc('//cdn.example/photo.webp'), false);
  assert.equal(isValidSameOriginBlogImageSrc('data:image/webp;base64,AAAA'), false);
  assert.equal(isValidSameOriginBlogImageSrc('/blog/xss.svg'), false);
  assert.equal(isValidSameOriginBlogImageSrc('/blog/../etc/passwd.webp'), false);

  const md = [
    '## Étapes de vérification',
    '',
    'Vérifiez la source du flux vidéo avant d’archiver.',
    '',
    '1. Copier le lien public',
    '2. Coller dans VIDNEX',
    '3. Télécharger en MP4',
    '',
    '![Interface de téléchargement MP4](/media/blog/abcdef0123456789abcdef01 "Capture du flux MP4")',
  ].join('\n');

  const parsed = parseRestrictedBlogMarkdown(md);
  assert.equal(parsed.invalidImages.length, 0);
  assert.equal(parsed.content.length, 1);
  assert.deepEqual(parsed.content[0].orderedSteps, [
    'Copier le lien public',
    'Coller dans VIDNEX',
    'Télécharger en MP4',
  ]);
  assert.equal(parsed.content[0].image?.src, '/media/blog/abcdef0123456789abcdef01');
  assert.equal(parsed.content[0].image?.alt, 'Interface de téléchargement MP4');
  assert.equal(parsed.content[0].image?.caption, 'Capture du flux MP4');

  // Round-trip back to Markdown preserves image and ordered steps
  const roundTripped = sectionsToRestrictedMarkdown(parsed.content);
  const reparsed = parseRestrictedBlogMarkdown(roundTripped);
  assert.deepEqual(reparsed.content[0].orderedSteps, parsed.content[0].orderedSteps);
  assert.deepEqual(reparsed.content[0].image?.src, parsed.content[0].image?.src);
  assert.deepEqual(reparsed.content[0].image?.alt, parsed.content[0].image?.alt);
  assert.deepEqual(reparsed.content[0].image?.caption, parsed.content[0].image?.caption);

  // Reject external / SVG / missing alt in Markdown
  const badValidation = validateBlogTranslationInput({
    locale: 'fr',
    slug: 'test-bad-images',
    title: 'Test images invalides',
    excerpt: 'Extrait de test valide.',
    metaTitle: 'Test images invalides SEO',
    metaDescription:
      'Description SEO suffisamment longue pour passer la validation de longueur entre quatre-vingt-dix et cent cinquante caractères.',
    bodyMarkdown:
      '## Section\n\nTexte.\n\n![Externe](https://evil.com/a.webp)\n\n![](/blog/ok.webp)',
  });
  assert.equal(badValidation.valid, false);
  assert.ok(badValidation.errors.some((e) => e.code === 'INVALID_IMAGE_URL'));
  assert.ok(badValidation.errors.some((e) => e.code === 'MISSING_IMAGE_ALT'));
});

test('Client image crop/resize math produces centered 1200x630 featured crop and proportional <=1600px inline', () => {
  // Wide image -> centered horizontal crop to 1200x630
  const wide = computeBlogImageCropAndTarget(2400, 1000, 'featured');
  assert.equal(wide.dw, 1200);
  assert.equal(wide.dh, 630);
  assert.ok(wide.sx > 0 && wide.sy === 0);

  // Tall portrait image -> centered vertical crop to 1200x630
  const tall = computeBlogImageCropAndTarget(1000, 2000, 'featured');
  assert.equal(tall.dw, 1200);
  assert.equal(tall.dh, 630);
  assert.ok(tall.sy > 0 && tall.sx === 0);

  // Inline wide -> downscaled to 1600px wide
  const inlineBig = computeBlogImageCropAndTarget(3200, 1800, 'inline');
  assert.equal(inlineBig.dw, 1600);
  assert.equal(inlineBig.dh, 900);

  // Inline small -> never upscaled
  const inlineSmall = computeBlogImageCropAndTarget(800, 600, 'inline');
  assert.equal(inlineSmall.dw, 800);
  assert.equal(inlineSmall.dh, 600);
});

test('POST /api/admin/blog/upload & GET /media/blog/<id>: enforces RBAC, magic bytes, alt, 400KB limit, and immutable WebP serving', async () => {
  const db = createMemoryD1Database();
  const secret = 'test-upload-secret-2026';
  const env: AdminEnv = { DB: db, ADMIN_PASSWORD: 'owner', SESSION_SECRET: secret };
  const ownerToken = await createSignedSessionToken(secret, Date.now(), { type: 'owner' });
  const { token: viewerToken } = await createTestUserWithToken(env, secret, 'viewer', ['dashboard.view']);
  const { token: writerToken } = await createTestUserWithToken(env, secret, 'writer1', ['blog.write']);

  const validWebp = buildMinimalValidWebp(1200, 630);

  // 1. Forbidden without blog.write / blog.edit_all
  const fdForbidden = new FormData();
  fdForbidden.append('file', new Blob([validWebp], { type: 'image/webp' }), 'test.webp');
  fdForbidden.append('alt', 'Photo valide');
  const resForbidden = await adminBlogUploadPost({
    request: new Request('https://vidnex.space/api/admin/blog/upload', {
      method: 'POST',
      headers: { Origin: 'https://vidnex.space', Cookie: `${ADMIN_COOKIE_NAME}=${viewerToken}` },
      body: fdForbidden,
    }),
    env,
  });
  assert.equal(resForbidden.status, 403);

  // 2. Reject missing alt
  const fdNoAlt = new FormData();
  fdNoAlt.append('file', new Blob([validWebp], { type: 'image/webp' }), 'test.webp');
  const resNoAlt = await adminBlogUploadPost({
    request: new Request('https://vidnex.space/api/admin/blog/upload', {
      method: 'POST',
      headers: { Origin: 'https://vidnex.space', Cookie: `${ADMIN_COOKIE_NAME}=${writerToken}` },
      body: fdNoAlt,
    }),
    env,
  });
  assert.equal(resNoAlt.status, 400);

  // 3. Reject SVG disguised as WebP
  const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const fdSvg = new FormData();
  fdSvg.append('file', new Blob([svgBytes], { type: 'image/webp' }), 'fake.webp');
  fdSvg.append('alt', 'Tentative SVG');
  const resSvg = await adminBlogUploadPost({
    request: new Request('https://vidnex.space/api/admin/blog/upload', {
      method: 'POST',
      headers: { Origin: 'https://vidnex.space', Cookie: `${ADMIN_COOKIE_NAME}=${ownerToken}` },
      body: fdSvg,
    }),
    env,
  });
  assert.equal(resSvg.status, 400);

  // 4. Reject > 400 KB WebP
  const hugeWebp = buildMinimalValidWebp(1200, 630, 410 * 1024);
  const fdHuge = new FormData();
  fdHuge.append('file', new Blob([hugeWebp], { type: 'image/webp' }), 'huge.webp');
  fdHuge.append('alt', 'Image trop lourde');
  const resHuge = await adminBlogUploadPost({
    request: new Request('https://vidnex.space/api/admin/blog/upload', {
      method: 'POST',
      headers: { Origin: 'https://vidnex.space', Cookie: `${ADMIN_COOKIE_NAME}=${ownerToken}` },
      body: fdHuge,
    }),
    env,
  });
  assert.equal(resHuge.status, 413);

  // 5. Accept valid WebP from blog.write user
  const fdOk = new FormData();
  fdOk.append('file', new Blob([validWebp], { type: 'image/webp' }), 'hero.webp');
  fdOk.append('alt', 'Guide complet téléchargement vidéo MP4');
  const resOk = await adminBlogUploadPost({
    request: new Request('https://vidnex.space/api/admin/blog/upload', {
      method: 'POST',
      headers: { Origin: 'https://vidnex.space', Cookie: `${ADMIN_COOKIE_NAME}=${writerToken}` },
      body: fdOk,
    }),
    env,
  });
  assert.equal(resOk.status, 201);
  const uploaded: any = await resOk.json();
  assert.equal(uploaded.ok, true);
  assert.match(uploaded.src, /^\/media\/blog\/[a-f0-9]{24}$/);
  assert.equal(uploaded.width, 1200);
  assert.equal(uploaded.height, 630);

  // 6. Serve via GET /media/blog/<id> with immutable headers & ETag 304
  const mediaRes = await serveBlogMediaById(
    uploaded.id,
    new Request(`https://vidnex.space${uploaded.src}`),
    env
  );
  assert.equal(mediaRes.status, 200);
  assert.equal(mediaRes.headers.get('Content-Type'), 'image/webp');
  assert.equal(
    mediaRes.headers.get('Cache-Control'),
    'public, max-age=31536000, immutable'
  );
  assert.equal(mediaRes.headers.get('X-Content-Type-Options'), 'nosniff');
  const etag = mediaRes.headers.get('ETag');
  assert.ok(etag);
  const servedBytes = new Uint8Array(await mediaRes.arrayBuffer());
  assert.equal(servedBytes.byteLength, validWebp.byteLength);

  const notModifiedRes = await serveBlogMediaById(
    uploaded.id,
    new Request(`https://vidnex.space${uploaded.src}`, {
      headers: { 'If-None-Match': etag! },
    }),
    env
  );
  assert.equal(notModifiedRes.status, 304);
});

test('Lossless static -> D1 edit round-trip, RBAC update, slug lock after publish, datePublished immutability, and SEO OG featuredPhoto', async () => {
  const db = createMemoryD1Database();
  const secret = 'test-cms-roundtrip-2026';
  const env: AdminEnv = { DB: db, ADMIN_PASSWORD: 'owner', SESSION_SECRET: secret };
  const ownerToken = await createSignedSessionToken(secret, Date.now(), { type: 'owner' });
  const { token: writerToken } = await createTestUserWithToken(env, secret, 'writer2', ['blog.write']);
  const { token: editorAllToken } = await createTestUserWithToken(env, secret, 'editorall', ['blog.edit_all']);

  // Pick a rich published static article with FR translation, FAQ, sources, internalLinks, and tables
  const richStatic = BLOG_ARTICLES.find(
    (a) =>
      a.status === 'published' &&
      a.translations.fr &&
      a.translations.fr.faq.length > 0 &&
      a.translations.fr.sources.length > 0 &&
      a.translations.fr.content.some((s) => Boolean(s.table))
  );
  assert.ok(richStatic, 'Expected a rich static published article with FR table/FAQ/sources');
  const staticFr = richStatic!.translations.fr!;

  // Hydrate editor losslessly from static article
  const editorState = buildEditorStateFromSource({
    articleId: richStatic!.id,
    locale: 'fr',
    staticArticle: richStatic!,
    d1Article: null,
  });
  assert.equal(editorState.slugLocked, true);
  assert.equal(editorState.faq.length, staticFr.faq.length);
  assert.equal(editorState.sources.length, staticFr.sources.length);
  assert.equal(editorState.internalLinks.length, staticFr.internalLinks.length);

  // Add a featuredPhoto and edit title
  const updatedTitle = `${staticFr.title} (Mis à jour)`;
  editorState.title = updatedTitle;
  editorState.featuredPhoto = {
    src: '/media/blog/a1b2c3d4e5f60718293a4b5c',
    width: 1200,
    height: 630,
    alt: {
      fr: 'Photo éditoriale réelle du guide VIDNEX en français',
      en: 'Real editorial photo for VIDNEX guide in English',
    },
    caption: {
      fr: 'Légende de démonstration VIDNEX',
    },
  };

  // Preview builder works live with featuredPhoto
  const livePreview = buildPreviewResolvedArticle(editorState);
  assert.equal(livePreview.article.featuredPhoto?.src, '/media/blog/a1b2c3d4e5f60718293a4b5c');
  assert.equal(livePreview.translation.title, updatedTitle);

  const builtSave = buildFullArticleSavePayload(editorState, []);
  assert.equal(builtSave.valid, true, `Unexpected validation errors: ${JSON.stringify(builtSave.errors)}`);

  // RBAC: writer (blog.write only) CANNOT edit a static/foreign article -> 403
  const writerAttempt = await adminBlogPost({
    request: new Request('https://vidnex.space/api/admin/blog', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.space',
        Cookie: `${ADMIN_COOKIE_NAME}=${writerToken}`,
      },
      body: JSON.stringify(builtSave.payload),
    }),
    env,
  });
  assert.equal(writerAttempt.status, 403);

  // RBAC: editorAll (blog.edit_all) CAN edit & auto-import static article -> 200
  const editRes = await adminBlogPost({
    request: new Request('https://vidnex.space/api/admin/blog', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.space',
        Cookie: `${ADMIN_COOKIE_NAME}=${editorAllToken}`,
      },
      body: JSON.stringify(builtSave.payload),
    }),
    env,
  });
  assert.equal(editRes.status, 200, `Expected 200, got ${editRes.status}`);

  // Slug lock after publication: attempting to change slug on published article returns 400 SLUG_LOCKED_AFTER_PUBLISH
  const slugTamperPayload = structuredClone(builtSave.payload) as any;
  slugTamperPayload.translations.fr.slug = 'nouveau-slug-interdit';
  const slugTamperRes = await adminBlogPost({
    request: new Request('https://vidnex.space/api/admin/blog', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.space',
        Cookie: `${ADMIN_COOKIE_NAME}=${ownerToken}`,
      },
      body: JSON.stringify(slugTamperPayload),
    }),
    env,
  });
  assert.equal(slugTamperRes.status, 400);
  const slugTamperJson: any = await slugTamperRes.json();
  assert.equal(slugTamperJson.errorCode, 'SLUG_LOCKED_AFTER_PUBLISH');

  // Verify lossless round-trip in public overlay + SEO metadata
  const overlay = await loadPublicD1BlogOverlay(db);
  const merged = mergeStaticAndD1BlogArticles(BLOG_ARTICLES, overlay);
  const mergedArt = merged.find((a) => a.id === richStatic!.id)!;
  assert.ok(mergedArt);
  assert.equal(mergedArt.publishedAt, richStatic!.publishedAt, 'datePublished must never change');
  assert.equal(mergedArt.featuredPhoto?.src, '/media/blog/a1b2c3d4e5f60718293a4b5c');
  const mergedFr = mergedArt.translations.fr!;
  assert.equal(mergedFr.title, updatedTitle);
  assert.equal(mergedFr.faq.length, staticFr.faq.length, 'FAQ preserved without loss');
  assert.equal(mergedFr.sources.length, staticFr.sources.length, 'Sources preserved without loss');
  assert.equal(
    mergedFr.internalLinks.length,
    staticFr.internalLinks.length,
    'Internal links preserved without loss'
  );
  assert.ok(
    mergedFr.content.some((s) => Boolean(s.table && s.table.rows.length > 0)),
    'Tables preserved without loss'
  );

  // SEO head metadata uses featuredPhoto when present
  setDynamicBlogData(overlay);
  try {
    const headMeta = buildHeadMetadataForRoute('fr', 'blog_article', staticFr.localizedSlug);
    assert.equal(
      headMeta.ogImage,
      'https://vidnex.space/media/blog/a1b2c3d4e5f60718293a4b5c'
    );
    assert.equal(headMeta.twitterImage, headMeta.ogImage);
    assert.equal(headMeta.ogImageType, 'image/webp');
    assert.equal(
      headMeta.ogImageAlt,
      'Photo éditoriale réelle du guide VIDNEX en français'
    );
    const blogPosting = (headMeta.jsonLdGraph['@graph'] as any[]).find(
      (n) => n['@type'] === 'BlogPosting'
    );
    assert.equal(
      blogPosting.image,
      'https://vidnex.space/media/blog/a1b2c3d4e5f60718293a4b5c'
    );
  } finally {
    clearDynamicBlogData();
  }
});

test('Trash & Restore: excludes trashed article from public site (404), sitemaps, and hreflang, and restores cleanly', async () => {
  const db = createMemoryD1Database();
  const secret = 'test-trash-secret-2026';
  const env: AdminEnv = { DB: db, ADMIN_PASSWORD: 'owner', SESSION_SECRET: secret };
  const ownerToken = await createSignedSessionToken(secret, Date.now(), { type: 'owner' });
  const { token: writerOnlyToken } = await createTestUserWithToken(env, secret, 'writer3', ['blog.write']);

  const targetArticle = BLOG_ARTICLES.find(
    (a) => a.status === 'published' && a.translations.fr?.translationStatus === 'published'
  )!;
  const frSlug = targetArticle.translations.fr!.localizedSlug;

  // Without blog.delete -> 403
  const forbiddenTrash = await adminBlogPost({
    request: new Request('https://vidnex.space/api/admin/blog', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.space',
        Cookie: `${ADMIN_COOKIE_NAME}=${writerOnlyToken}`,
      },
      body: JSON.stringify({ action: 'trash', id: targetArticle.id }),
    }),
    env,
  });
  assert.equal(forbiddenTrash.status, 403);

  // Owner trashes static article (auto-imported to D1 as status = 'trashed')
  const trashRes = await adminBlogPost({
    request: new Request('https://vidnex.space/api/admin/blog', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.space',
        Cookie: `${ADMIN_COOKIE_NAME}=${ownerToken}`,
      },
      body: JSON.stringify({ action: 'trash', id: targetArticle.id }),
    }),
    env,
  });
  assert.equal(trashRes.status, 200);

  const trashedOverlay = await loadPublicD1BlogOverlay(db);
  assert.ok(trashedOverlay.suppressedArticleIds.includes(targetArticle.id));

  setDynamicBlogData(trashedOverlay);
  try {
    assert.equal(getPublishedArticleBySlug('fr', frSlug), null);
    assert.equal(
      getPublishedArticlesForLocale('fr').some((r) => r.article.id === targetArticle.id),
      false
    );
    assert.equal(buildHreflangCluster('blog_article', targetArticle.id).length, 0);
    const frSitemap = buildDynamicLocaleSitemapXml('https://vidnex.space', 'fr');
    assert.equal(frSitemap.includes(`/fr/blog/${frSlug}`), false);
  } finally {
    clearDynamicBlogData();
  }

  // Worker returns true HTTP 404 even when mock ASSETS still has the pre-rendered static HTML
  const mockAssets = {
    fetch: async (req: Request) => {
      const p = new URL(req.url).pathname;
      if (p === '/404.html') {
        return new Response('<html><head><title>404</title></head><body>Not found</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return new Response(
        '<html><head><title>Static</title><link rel="canonical" href="https://vidnex.space/" /></head><body><div id="root"></div></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    },
  };

  const worker404 = await worker.fetch(
    new Request(`https://vidnex.space/fr/blog/${frSlug}`),
    { ...env, ASSETS: mockAssets }
  );
  assert.equal(worker404.status, 404);
  assert.equal(worker404.headers.get('X-Robots-Tag'), 'noindex, nofollow');

  // Restore article -> returns 200 again
  const restoreRes = await adminBlogPost({
    request: new Request('https://vidnex.space/api/admin/blog', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.space',
        Cookie: `${ADMIN_COOKIE_NAME}=${ownerToken}`,
      },
      body: JSON.stringify({ action: 'restore', id: targetArticle.id }),
    }),
    env,
  });
  assert.equal(restoreRes.status, 200);

  const worker200 = await worker.fetch(
    new Request(`https://vidnex.space/fr/blog/${frSlug}`),
    { ...env, ASSETS: mockAssets }
  );
  assert.equal(worker200.status, 200);
  const restoredHtml = await worker200.text();
  assert.ok(restoredHtml.includes('window.__VIDNEX_BLOG_D1__='));
});

test('Admin blog logic: 10-locale stats, tool routing across locales, trashed filter, and per-article RBAC', () => {
  const unified = buildUnifiedAdminBlogArticles(BLOG_ARTICLES, [
    {
      id: 'trashed-demo',
      category: 'tutorials',
      status: 'trashed',
      createdBy: 'owner',
      translations: {
        fr: { locale: 'fr', slug: 'trashed-demo', title: 'Trashed', status: 'trashed' },
      },
    },
  ]);

  const activeAll = filterAdminBlogArticles(unified, { statusFilter: 'all' });
  const trashedOnly = filterAdminBlogArticles(unified, { statusFilter: 'trashed' });
  assert.equal(trashedOnly.length, 1);
  assert.equal(activeAll.some((a) => a.id === 'trashed-demo'), false);

  const localeStats = computePerLocaleBlogStats(unified);
  assert.equal(localeStats.length, BLOG_HUB_LOCALES.length);
  assert.ok(localeStats.every((s) => s.published > 0));

  assert.equal(resolveToolRouteForLocale('linkedin', 'fr'), '/telecharger-photo-profil-linkedin');
  assert.equal(resolveToolRouteForLocale('linkedin', 'en'), '/en/linkedin-profile-picture-downloader');
  assert.equal(resolveToolRouteForLocale('video_to_mp3', 'es'), '/es/tools/video/video-to-mp3');

  const ownD1Article = { inD1: true, createdBy: 'alice' };
  const otherD1Article = { inD1: true, createdBy: 'bob' };
  const staticArticle = { inD1: false, createdBy: undefined };
  const aliceWriter = { login: 'alice', isOwner: false, permissions: ['blog.write' as const] };
  const editorAll = { login: 'carol', isOwner: false, permissions: ['blog.edit_all' as const] };

  assert.equal(canEditSpecificBlogArticle(aliceWriter, ownD1Article), true);
  assert.equal(canEditSpecificBlogArticle(aliceWriter, otherD1Article), false);
  assert.equal(canEditSpecificBlogArticle(aliceWriter, staticArticle), false);
  assert.equal(canEditSpecificBlogArticle(editorAll, staticArticle), true);
});
