import {
  BLOG_ARTICLES,
  type BlogArticle,
  type BlogCategoryId,
  type BlogContentSection,
  type BlogFaqItem,
  type BlogFeaturedIllustration,
  type BlogFeaturedPhoto,
  type BlogInternalLink,
  type BlogLocale,
  type BlogTocItem,
} from '../../../src/data/blogArticles.ts';
import type { Locale, PlatformPageKey } from '../../../src/i18n/config.ts';
import {
  isValidSameOriginBlogImageSrc,
  parseRestrictedBlogMarkdown,
  sectionsToRestrictedMarkdown,
  validateBlogTranslationInput,
  type BlogValidationIssue,
  type BlogValidationWarning,
} from '../../../src/utils/blogValidation.ts';
import {
  BLOG_PERMISSIONS,
  recordAuditLog,
  requirePermission,
  verifyCsrfAndJson,
  type AdminPrincipal,
} from '../../_lib/auth.ts';
import {
  ensureD1Schema,
  getDb,
  type AdminEnv,
  type D1Database,
} from '../../_lib/db.ts';

export interface BlogSourceLink {
  title: string;
  label: string;
  url: string;
  publisher?: string;
  rel?: string;
  target?: string;
}

export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 jours
export const MAX_REVISIONS_PER_TRANSLATION = 10;

export type BlogStatus = 'draft' | 'in_review' | 'published' | 'trashed';

const VALID_BLOG_STATUSES = new Set<BlogStatus>([
  'draft',
  'in_review',
  'published',
  'trashed',
]);

const VALID_CATEGORIES = new Set<BlogCategoryId>([
  'tiktok-guides',
  'instagram-guides',
  'facebook-guides',
  'x-twitter-guides',
  'linkedin-guides',
  'video-audio',
  'troubleshooting',
  'privacy-safety',
  'tutorials',
  'comparisons',
  'audio',
  'news',
]);

export interface D1BlogArticleRow {
  id: string;
  category: string;
  tool_route: string | null;
  secondary_tool_route: string | null;
  status: BlogStatus;
  previous_status: string | null;
  trashed_at: number | null;
  created_by: string;
  updated_by: string;
  published_at: string | null;
  created_at: number;
  updated_at: number;
  featured_photo?: string | null;
  featured_image_json?: string | null;
  primary_platform?: string | null;
  featured?: number | null;
  related_article_ids?: string | null;
}

export interface D1BlogTranslationRow {
  id: number;
  article_id: string;
  locale: string;
  slug: string;
  title: string;
  excerpt: string;
  meta_title: string;
  meta_description: string;
  primary_keyword: string;
  secondary_keywords: string;
  search_intent: string;
  reading_time_minutes: number;
  quick_answer: string | null;
  key_takeaways: string;
  introduction: string;
  table_of_contents: string;
  content_sections: string;
  faq: string;
  cta_title: string | null;
  cta_description: string | null;
  cta_button_label: string | null;
  internal_links: string;
  sources: string;
  body_markdown: string;
  status: BlogStatus;
  updated_by: string;
  created_at: number;
  updated_at: number;
}

export interface D1BlogRevisionRow {
  id: number;
  article_id: string;
  locale: string;
  slug: string;
  title: string;
  meta_title: string;
  meta_description: string;
  body_markdown: string;
  snapshot_json: string;
  status: BlogStatus;
  edited_by: string;
  created_at: number;
}

export interface D1BlogRedirectRow {
  id: number;
  locale: string;
  old_slug: string;
  new_slug: string;
  article_id: string;
  status_code: number;
  created_at: number;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function hasPublishPermission(principal: AdminPrincipal): boolean {
  return principal.isOwner || principal.permissions.includes('blog.publish');
}

function canEditArticle(
  principal: AdminPrincipal,
  articleCreatedBy: string
): boolean {
  if (principal.isOwner) return true;
  if (principal.permissions.includes('blog.edit_all')) return true;
  if (
    principal.permissions.includes('blog.write') &&
    articleCreatedBy.toLowerCase() === principal.login.toLowerCase()
  ) {
    return true;
  }
  return false;
}

function sanitizeFeaturedPhoto(
  raw: unknown
): BlogFeaturedPhoto | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const src = typeof obj.src === 'string' ? obj.src.trim() : '';
  if (!src) return null;
  const width = Number(obj.width) || 1200;
  const height = Number(obj.height) || 630;
  const alt: Partial<Record<BlogLocale, string>> = {};
  if (obj.alt && typeof obj.alt === 'object') {
    for (const [k, v] of Object.entries(obj.alt as Record<string, unknown>)) {
      const clean = typeof v === 'string' ? v.trim() : '';
      if (clean) alt[k as BlogLocale] = clean;
    }
  }
  const caption: Partial<Record<BlogLocale, string>> = {};
  if (obj.caption && typeof obj.caption === 'object') {
    for (const [k, v] of Object.entries(
      obj.caption as Record<string, unknown>
    )) {
      const clean = typeof v === 'string' ? v.trim() : '';
      if (clean) caption[k as BlogLocale] = clean;
    }
  }
  return {
    src,
    width,
    height,
    alt,
    ...(Object.keys(caption).length > 0 ? { caption } : {}),
  };
}

function hydrateArticleMeta(row: D1BlogArticleRow) {
  return {
    id: String(row.id),
    category: String(row.category),
    toolRoute: row.tool_route,
    secondaryToolRoute: row.secondary_tool_route,
    primaryPlatform: row.primary_platform || null,
    featured: Boolean(row.featured),
    relatedArticleIds: safeJsonParse<string[]>(row.related_article_ids, []),
    featuredPhoto: safeJsonParse<BlogFeaturedPhoto | null>(
      row.featured_photo,
      null
    ),
    featuredImage: safeJsonParse<BlogFeaturedIllustration | null>(
      row.featured_image_json,
      null
    ),
    status: row.status,
    previousStatus: row.previous_status,
    trashedAt: row.trashed_at,
    createdBy: String(row.created_by),
    updatedBy: String(row.updated_by),
    publishedAt: row.published_at,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

async function invalidateBlogEdgeCache(
  requestUrl: string,
  localesAndSlugs: Array<{ locale: string; slug?: string }> = []
): Promise<void> {
  try {
    const cacheStorage = (globalThis as unknown as { caches?: { default?: Cache } })
      .caches;
    const edgeCache = cacheStorage?.default;
    if (!edgeCache || typeof edgeCache.delete !== 'function') return;
    const origin = new URL(requestUrl).origin;
    const urls = new Set<string>([
      `${origin}/api/blog`,
      `${origin}/sitemap.xml`,
      `${origin}/sitemap-index.xml`,
      `${origin}/llms.txt`,
    ]);
    for (const item of localesAndSlugs) {
      const loc = item.locale.toLowerCase();
      urls.add(`${origin}/sitemap-${loc}.xml`);
      urls.add(loc === 'en' ? `${origin}/blog` : `${origin}/${loc}/blog`);
      if (item.slug) {
        urls.add(
          loc === 'en'
            ? `${origin}/blog/${item.slug}`
            : `${origin}/${loc}/blog/${item.slug}`
        );
      }
    }
    await Promise.all(
      Array.from(urls).map((u) => edgeCache.delete(new Request(u)).catch(() => false))
    );
  } catch {
    // Non-blocking in Node/test environments
  }
}

async function importSingleStaticArticleToD1(
  db: D1Database,
  staticArticle: BlogArticle,
  actor: string,
  nowMs: number
): Promise<{
  articleRow: D1BlogArticleRow;
  importedArticle: boolean;
  importedTranslations: number;
  skippedTranslations: number;
}> {
  let existingArt = await db
    .prepare(`SELECT * FROM blog_articles WHERE id = ?`)
    .bind(staticArticle.id)
    .first<D1BlogArticleRow>();
  let importedArticle = false;

  if (!existingArt) {
    const publishedAt = staticArticle.publishedAt || new Date(nowMs).toISOString().slice(0, 10);
    await db
      .prepare(
        `INSERT INTO blog_articles (
          id, category, tool_route, secondary_tool_route, status,
          previous_status, trashed_at, created_by, updated_by,
          published_at, created_at, updated_at,
          featured_photo, featured_image_json, primary_platform, featured, related_article_ids
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        staticArticle.id,
        staticArticle.category,
        staticArticle.primaryToolRoute ?? null,
        staticArticle.secondaryToolRoute ?? null,
        staticArticle.status === 'published' ? 'published' : 'draft',
        staticArticle.status === 'published' ? 'published' : 'draft',
        actor,
        actor,
        publishedAt,
        nowMs,
        nowMs,
        staticArticle.featuredPhoto ? JSON.stringify(staticArticle.featuredPhoto) : null,
        staticArticle.featuredImage ? JSON.stringify(staticArticle.featuredImage) : null,
        staticArticle.primaryPlatform ?? null,
        staticArticle.featured ? 1 : 0,
        JSON.stringify(staticArticle.relatedArticleIds || [])
      )
      .run();
    importedArticle = true;
    existingArt = {
      id: staticArticle.id,
      category: staticArticle.category,
      tool_route: staticArticle.primaryToolRoute ?? null,
      secondary_tool_route: staticArticle.secondaryToolRoute ?? null,
      status: staticArticle.status === 'published' ? 'published' : 'draft',
      previous_status: staticArticle.status === 'published' ? 'published' : 'draft',
      trashed_at: null,
      created_by: actor,
      updated_by: actor,
      published_at: publishedAt,
      created_at: nowMs,
      updated_at: nowMs,
      featured_photo: staticArticle.featuredPhoto ? JSON.stringify(staticArticle.featuredPhoto) : null,
      featured_image_json: staticArticle.featuredImage ? JSON.stringify(staticArticle.featuredImage) : null,
      primary_platform: staticArticle.primaryPlatform ?? null,
      featured: staticArticle.featured ? 1 : 0,
      related_article_ids: JSON.stringify(staticArticle.relatedArticleIds || []),
    };
  }

  let importedTranslations = 0;
  let skippedTranslations = 0;

  for (const [locale, tr] of Object.entries(staticArticle.translations)) {
    if (!tr) continue;
    const existingTr = await db
      .prepare(
        `SELECT * FROM blog_translations WHERE article_id = ? AND locale = ?`
      )
      .bind(staticArticle.id, locale)
      .first<D1BlogTranslationRow>();

    const existingSlug = await db
      .prepare(
        `SELECT * FROM blog_translations WHERE locale = ? AND slug = ?`
      )
      .bind(locale, tr.localizedSlug)
      .first<D1BlogTranslationRow>();

    if (existingTr || existingSlug) {
      skippedTranslations++;
      continue;
    }

    const bodyMarkdown = sectionsToRestrictedMarkdown(tr.content);
    const parsedMd = parseRestrictedBlogMarkdown(bodyMarkdown);
    const hasErrors =
      parsedMd.hasH1 ||
      parsedMd.hasRawHtml ||
      parsedMd.insecureExternalLinks.length > 0 ||
      parsedMd.invalidImages.length > 0;
    const sections =
      !hasErrors && parsedMd.content.length > 0 ? parsedMd.content : tr.content;
    const toc =
      !hasErrors && parsedMd.tableOfContents.length > 0
        ? parsedMd.tableOfContents
        : tr.tableOfContents;
    const sanitizedSources = (tr.sources || []).map((s) => ({
      title: s.title,
      label: s.title,
      url: s.url,
      publisher: s.publisher,
      rel: 'noopener noreferrer',
      target: '_blank',
    }));
    const trStatus: BlogStatus =
      tr.translationStatus === 'published' ? 'published' : 'draft';

    await db
      .prepare(
        `INSERT INTO blog_translations (
          article_id, locale, slug, title, excerpt, meta_title, meta_description,
          primary_keyword, secondary_keywords, search_intent, reading_time_minutes,
          quick_answer, key_takeaways, introduction, table_of_contents, content_sections,
          faq, cta_title, cta_description, cta_button_label, internal_links, sources,
          body_markdown, status, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        staticArticle.id,
        locale,
        tr.localizedSlug,
        tr.title,
        tr.excerpt,
        tr.metaTitle,
        tr.metaDescription,
        tr.primaryKeyword,
        JSON.stringify(tr.secondaryKeywords || []),
        tr.searchIntent,
        tr.readingTimeMinutes,
        tr.quickAnswer ?? null,
        JSON.stringify(tr.keyTakeaways || []),
        JSON.stringify(tr.introduction || []),
        JSON.stringify(toc),
        JSON.stringify(sections),
        JSON.stringify(tr.faq || []),
        tr.ctaTitle ?? null,
        tr.ctaDescription ?? null,
        tr.ctaButtonLabel ?? null,
        JSON.stringify(tr.internalLinks || []),
        JSON.stringify(sanitizedSources),
        bodyMarkdown,
        trStatus,
        actor,
        nowMs,
        nowMs
      )
      .run();

    await recordTranslationRevision(
      db,
      {
        articleId: staticArticle.id,
        locale,
        slug: tr.localizedSlug,
        title: tr.title,
        metaTitle: tr.metaTitle,
        metaDescription: tr.metaDescription,
        bodyMarkdown,
        snapshot: {
          slug: tr.localizedSlug,
          title: tr.title,
          excerpt: tr.excerpt,
          metaTitle: tr.metaTitle,
          metaDescription: tr.metaDescription,
          primaryKeyword: tr.primaryKeyword,
          secondaryKeywords: tr.secondaryKeywords || [],
          searchIntent: tr.searchIntent,
          readingTimeMinutes: tr.readingTimeMinutes,
          quickAnswer: tr.quickAnswer ?? null,
          keyTakeaways: tr.keyTakeaways || [],
          introduction: tr.introduction || [],
          tableOfContents: toc,
          sections,
          faq: tr.faq || [],
          ctaTitle: tr.ctaTitle ?? null,
          ctaDescription: tr.ctaDescription ?? null,
          ctaButtonLabel: tr.ctaButtonLabel ?? null,
          internalLinks: tr.internalLinks || [],
          sources: sanitizedSources,
          bodyMarkdown,
          status: trStatus,
        },
        status: trStatus,
        editedBy: actor,
      },
      nowMs
    );

    importedTranslations++;
  }

  return {
    articleRow: existingArt,
    importedArticle,
    importedTranslations,
    skippedTranslations,
  };
}

/**
 * Hydrate une ligne `blog_translations` D1 vers la structure `BlogArticleTranslation`
 * attendue par le front (`BlogArticleView`) + métadonnées CMS (`bodyMarkdown`, `status`, dates).
 */
export function hydrateTranslationRow(row: D1BlogTranslationRow) {
  const rawSources = safeJsonParse<Array<Record<string, unknown>>>(row.sources, []);
  const normalizedSources: BlogSourceLink[] = rawSources
    .map((s): BlogSourceLink | null => {
      const title = String(s.title || s.label || '').trim();
      const url = String(s.url || '').trim();
      if (!title || !url) return null;
      return {
        title,
        label: title,
        url,
        ...(s.publisher ? { publisher: String(s.publisher).trim() } : {}),
        rel: 'noopener noreferrer',
        target: '_blank',
      };
    })
    .filter((x): x is BlogSourceLink => x !== null);

  return {
    id: Number(row.id),
    articleId: String(row.article_id),
    locale: String(row.locale) as Locale,
    slug: String(row.slug),
    title: String(row.title),
    excerpt: String(row.excerpt),
    metaTitle: String(row.meta_title),
    metaDescription: String(row.meta_description),
    primaryKeyword: String(row.primary_keyword || ''),
    secondaryKeywords: safeJsonParse<string[]>(row.secondary_keywords, []),
    searchIntent: String(row.search_intent || ''),
    readingTimeMinutes: Number(row.reading_time_minutes) || 5,
    quickAnswer: row.quick_answer ? String(row.quick_answer) : undefined,
    keyTakeaways: safeJsonParse<string[]>(row.key_takeaways, []),
    introduction: safeJsonParse<string[]>(row.introduction, []),
    tableOfContents: safeJsonParse<BlogTocItem[]>(row.table_of_contents, []),
    sections: safeJsonParse<BlogContentSection[]>(row.content_sections, []),
    faq: safeJsonParse<BlogFaqItem[]>(row.faq, []),
    ctaTitle: row.cta_title ? String(row.cta_title) : undefined,
    ctaDescription: row.cta_description
      ? String(row.cta_description)
      : undefined,
    ctaButtonLabel: row.cta_button_label
      ? String(row.cta_button_label)
      : undefined,
    internalLinks: safeJsonParse<BlogInternalLink[]>(row.internal_links, []),
    sources: normalizedSources,
    bodyMarkdown: String(row.body_markdown || ''),
    status: (row.status || 'draft') as BlogStatus,
    updatedBy: String(row.updated_by || 'admin'),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

/**
 * Purge automatiquement les articles mis à la corbeille depuis plus de 30 jours.
 */
async function purgeExpiredTrashedArticles(
  db: D1Database,
  nowMs = Date.now()
): Promise<void> {
  const cutoff = nowMs - TRASH_RETENTION_MS;
  try {
    await db
      .prepare(
        `DELETE FROM blog_articles WHERE status = 'trashed' AND trashed_at IS NOT NULL AND trashed_at < ?`
      )
      .bind(cutoff)
      .run();
  } catch {
    // Non-bloquant
  }
}

/**
 * Enregistre une révision pour une traduction `(article_id, locale)` et ne conserve
 * que les 10 versions les plus récentes.
 */
async function recordTranslationRevision(
  db: D1Database,
  translation: {
    articleId: string;
    locale: string;
    slug: string;
    title: string;
    metaTitle: string;
    metaDescription: string;
    bodyMarkdown: string;
    snapshot: Record<string, unknown>;
    status: BlogStatus;
    editedBy: string;
  },
  nowMs = Date.now()
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO blog_revisions (
        article_id, locale, slug, title, meta_title, meta_description,
        body_markdown, snapshot_json, status, edited_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      translation.articleId,
      translation.locale,
      translation.slug,
      translation.title,
      translation.metaTitle,
      translation.metaDescription,
      translation.bodyMarkdown,
      JSON.stringify(translation.snapshot),
      translation.status,
      translation.editedBy,
      nowMs
    )
    .run();

  await db
    .prepare(
      `DELETE FROM blog_revisions WHERE article_id = ? AND locale = ? AND id NOT IN (
        SELECT id FROM blog_revisions WHERE article_id = ? AND locale = ?
        ORDER BY created_at DESC, id DESC LIMIT 10
      )`
    )
    .bind(
      translation.articleId,
      translation.locale,
      translation.articleId,
      translation.locale
    )
    .run();
}

/**
 * Enregistre une redirection 301 automatique lorsqu'un slug d'article publié est modifié,
 * et met à jour les chaînes de redirection existantes (`A -> B -> C` devient `A -> C`).
 */
async function recordSlugRedirect301(
  db: D1Database,
  env: AdminEnv,
  actor: string,
  params: {
    articleId: string;
    locale: string;
    oldSlug: string;
    newSlug: string;
  },
  nowMs = Date.now()
): Promise<void> {
  const oldSlug = params.oldSlug.trim().toLowerCase();
  const newSlug = params.newSlug.trim().toLowerCase();
  if (!oldSlug || !newSlug || oldSlug === newSlug) return;

  // Éviter toute boucle si le nouveau slug était lui-même une ancienne redirection
  await db
    .prepare(`DELETE FROM blog_redirects WHERE locale = ? AND old_slug = ?`)
    .bind(params.locale, newSlug)
    .run();

  // Mettre à jour les redirections en chaîne qui pointaient vers oldSlug
  await db
    .prepare(
      `UPDATE blog_redirects SET new_slug = ? WHERE locale = ? AND new_slug = ?`
    )
    .bind(newSlug, params.locale, oldSlug)
    .run();

  // Insérer ou mettre à jour la redirection 301 oldSlug -> newSlug
  await db
    .prepare(
      `INSERT INTO blog_redirects (locale, old_slug, new_slug, article_id, status_code, created_at)
       VALUES (?, ?, ?, ?, 301, ?)
       ON CONFLICT(locale, old_slug) DO UPDATE SET
         new_slug = excluded.new_slug,
         article_id = excluded.article_id,
         created_at = excluded.created_at`
    )
    .bind(params.locale, oldSlug, newSlug, params.articleId, nowMs)
    .run();

  await recordAuditLog(
    env,
    actor,
    'blog.redirect_301',
    `${params.locale}: ${oldSlug} -> ${newSlug}`,
    nowMs
  );
}

interface NormalizedTranslationPayload {
  locale: string;
  slug: string;
  title: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  searchIntent: string;
  readingTimeMinutes: number;
  quickAnswer: string | null;
  keyTakeaways: string[];
  introduction: string[];
  tableOfContents: BlogTocItem[];
  sections: BlogContentSection[];
  faq: BlogFaqItem[];
  ctaTitle: string | null;
  ctaDescription: string | null;
  ctaButtonLabel: string | null;
  internalLinks: BlogInternalLink[];
  sources: BlogSourceLink[];
  bodyMarkdown: string;
  status: BlogStatus;
  warnings: BlogValidationWarning[];
}

/**
 * Valide et normalise une traduction d'article (Markdown restreint -> sections + TOC,
 * unicité du slug par langue, longueurs SEO, liens HTTPS externes avec rel="noopener noreferrer").
 */
async function validateAndNormalizeTranslation(
  db: D1Database,
  articleId: string,
  rawLocale: string,
  rawInput: Record<string, unknown>,
  defaultStatus: BlogStatus
): Promise<
  | { ok: true; data: NormalizedTranslationPayload }
  | {
      ok: false;
      errors: BlogValidationIssue[];
      warnings: BlogValidationWarning[];
    }
> {
  const locale = String(rawLocale || rawInput.locale || '')
    .trim()
    .toLowerCase();
  const slug = String(rawInput.slug || '')
    .trim()
    .toLowerCase();
  const title = String(rawInput.title || '').trim();
  const excerpt = String(rawInput.excerpt || '').trim();
  const metaTitle = String(rawInput.metaTitle ?? rawInput.meta_title ?? '').trim();
  const metaDescription = String(
    rawInput.metaDescription ?? rawInput.meta_description ?? ''
  ).trim();
  const primaryKeyword = String(
    rawInput.primaryKeyword ?? rawInput.primary_keyword ?? ''
  ).trim();
  const searchIntent = String(
    rawInput.searchIntent ?? rawInput.search_intent ?? ''
  ).trim();
  const quickAnswerRaw =
    rawInput.quickAnswer ?? rawInput.quick_answer ?? null;
  const quickAnswer =
    typeof quickAnswerRaw === 'string' && quickAnswerRaw.trim()
      ? quickAnswerRaw.trim()
      : null;

  const secondaryKeywords = Array.isArray(rawInput.secondaryKeywords)
    ? rawInput.secondaryKeywords.map((s) => String(s).trim()).filter(Boolean)
    : Array.isArray(rawInput.secondary_keywords)
      ? rawInput.secondary_keywords.map((s) => String(s).trim()).filter(Boolean)
      : [];

  const keyTakeaways = Array.isArray(rawInput.keyTakeaways)
    ? rawInput.keyTakeaways.map((s) => String(s).trim()).filter(Boolean)
    : Array.isArray(rawInput.key_takeaways)
      ? rawInput.key_takeaways.map((s) => String(s).trim()).filter(Boolean)
      : [];

  const introduction = Array.isArray(rawInput.introduction)
    ? rawInput.introduction.map((s) => String(s).trim()).filter(Boolean)
    : [];

  const faq: BlogFaqItem[] = Array.isArray(rawInput.faq)
    ? rawInput.faq
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const q = String(
            (item as Record<string, unknown>).question || ''
          ).trim();
          const a = String(
            (item as Record<string, unknown>).answer || ''
          ).trim();
          return q && a ? { question: q, answer: a } : null;
        })
        .filter((x): x is BlogFaqItem => x !== null)
    : [];

  const internalLinks: BlogInternalLink[] = Array.isArray(
    rawInput.internalLinks ?? rawInput.internal_links
  )
    ? (
        (rawInput.internalLinks ?? rawInput.internal_links) as Array<
          Record<string, unknown>
        >
      )
        .map((item): BlogInternalLink | null => {
          if (!item || typeof item !== 'object') return null;
          const label = String(item.label || '').trim();
          const route = item.route ? String(item.route).trim() : undefined;
          const targetType =
            item.targetType === 'home' ||
            item.targetType === 'platform' ||
            item.targetType === 'blog_article'
              ? item.targetType
              : undefined;
          const platformKey = item.platformKey
            ? (String(item.platformKey).trim() as PlatformPageKey)
            : undefined;
          const targetArticleId = item.targetArticleId
            ? String(item.targetArticleId).trim()
            : undefined;
          if (!label) return null;
          if (!route && !targetType) return null;
          return {
            label,
            ...(item.description
              ? { description: String(item.description).trim() }
              : {}),
            ...(targetType ? { targetType } : {}),
            ...(platformKey ? { platformKey } : {}),
            ...(targetArticleId ? { targetArticleId } : {}),
            ...(route ? { route } : {}),
          };
        })
        .filter((x): x is BlogInternalLink => x !== null)
    : [];

  const sources: BlogSourceLink[] = Array.isArray(rawInput.sources)
    ? (rawInput.sources as Array<Record<string, unknown>>)
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const title = String(item.title || item.label || '').trim();
          const url = String(item.url || '').trim();
          if (!title || !url) return null;
          return {
            title,
            label: title,
            url,
            publisher: item.publisher
              ? String(item.publisher).trim()
              : undefined,
            rel: 'noopener noreferrer',
            target: '_blank',
          } as BlogSourceLink;
        })
        .filter((x): x is BlogSourceLink => x !== null)
    : [];

  let bodyMarkdown = String(
    rawInput.bodyMarkdown ?? rawInput.body_markdown ?? ''
  ).trim();
  if (!bodyMarkdown && Array.isArray(rawInput.sections)) {
    bodyMarkdown = sectionsToRestrictedMarkdown(
      rawInput.sections as BlogContentSection[]
    );
  }

  // Récupérer les slugs déjà utilisés dans cette langue par d'autres articles
  const existingRows = await db
    .prepare(
      `SELECT article_id, slug FROM blog_translations WHERE locale = ?`
    )
    .bind(locale)
    .all<{ article_id: string; slug: string }>();

  const existingSlugsInLocale = (existingRows.results || [])
    .filter((r) => String(r.article_id) !== articleId)
    .map((r) => String(r.slug).toLowerCase());

  const validation = validateBlogTranslationInput({
    locale,
    slug,
    title,
    excerpt,
    metaTitle,
    metaDescription,
    bodyMarkdown,
    faq,
    sources: sources.map((s) => ({
      title: s.title,
      url: s.url,
      publisher: s.publisher || '',
    })),
    internalLinks,
    featuredPhoto: sanitizeFeaturedPhoto(rawInput.featuredPhoto),
    existingSlugsInLocale,
  });

  if (!validation.valid || !validation.parsedMarkdown) {
    return {
      ok: false,
      errors: validation.errors,
      warnings: validation.warnings,
    };
  }

  const requestedStatus = rawInput.status
    ? (String(rawInput.status).trim() as BlogStatus)
    : defaultStatus;
  const status: BlogStatus = VALID_BLOG_STATUSES.has(requestedStatus)
    ? requestedStatus
    : defaultStatus;

  const estimatedReadingTime =
    Number(rawInput.readingTimeMinutes ?? rawInput.reading_time_minutes) ||
    Math.max(1, Math.ceil(validation.parsedMarkdown.wordCount / 200));

  return {
    ok: true,
    data: {
      locale,
      slug,
      title,
      excerpt,
      metaTitle,
      metaDescription,
      primaryKeyword,
      secondaryKeywords,
      searchIntent,
      readingTimeMinutes: estimatedReadingTime,
      quickAnswer,
      keyTakeaways,
      introduction,
      tableOfContents: validation.parsedMarkdown.tableOfContents,
      sections: validation.parsedMarkdown.content,
      faq,
      ctaTitle:
        rawInput.ctaTitle != null || rawInput.cta_title != null
          ? String(rawInput.ctaTitle ?? rawInput.cta_title).trim() || null
          : null,
      ctaDescription:
        rawInput.ctaDescription != null || rawInput.cta_description != null
          ? String(rawInput.ctaDescription ?? rawInput.cta_description).trim() ||
            null
          : null,
      ctaButtonLabel:
        rawInput.ctaButtonLabel != null || rawInput.cta_button_label != null
          ? String(
              rawInput.ctaButtonLabel ?? rawInput.cta_button_label
            ).trim() || null
          : null,
      internalLinks,
      sources,
      bodyMarkdown,
      status,
      warnings: validation.warnings,
    },
  };
}

/**
 * Persiste une traduction validée dans `blog_translations`, gère la redirection 301
 * si le slug d'un article publié change, et enregistre une révision (max 10 par traduction).
 */
async function upsertValidatedTranslation(
  db: D1Database,
  env: AdminEnv,
  actor: string,
  article: D1BlogArticleRow,
  nextArticleStatus: BlogStatus,
  normalized: NormalizedTranslationPayload,
  nowMs = Date.now()
): Promise<void> {
  const existing = await db
    .prepare(
      `SELECT * FROM blog_translations WHERE article_id = ? AND locale = ?`
    )
    .bind(article.id, normalized.locale)
    .first<D1BlogTranslationRow>();

  const wasPublished =
    article.status === 'published' ||
    nextArticleStatus === 'published' ||
    existing?.status === 'published' ||
    normalized.status === 'published';

  if (existing) {
    const oldSlug = String(existing.slug).toLowerCase();
    const newSlug = normalized.slug.toLowerCase();

    await db
      .prepare(
        `UPDATE blog_translations SET
          slug = ?, title = ?, excerpt = ?, meta_title = ?, meta_description = ?,
          primary_keyword = ?, secondary_keywords = ?, search_intent = ?, reading_time_minutes = ?,
          quick_answer = ?, key_takeaways = ?, introduction = ?, table_of_contents = ?,
          content_sections = ?, faq = ?, cta_title = ?, cta_description = ?, cta_button_label = ?,
          internal_links = ?, sources = ?, body_markdown = ?, status = ?,
          updated_by = ?, updated_at = ?
        WHERE article_id = ? AND locale = ?`
      )
      .bind(
        normalized.slug,
        normalized.title,
        normalized.excerpt,
        normalized.metaTitle,
        normalized.metaDescription,
        normalized.primaryKeyword,
        JSON.stringify(normalized.secondaryKeywords),
        normalized.searchIntent,
        normalized.readingTimeMinutes,
        normalized.quickAnswer,
        JSON.stringify(normalized.keyTakeaways),
        JSON.stringify(normalized.introduction),
        JSON.stringify(normalized.tableOfContents),
        JSON.stringify(normalized.sections),
        JSON.stringify(normalized.faq),
        normalized.ctaTitle,
        normalized.ctaDescription,
        normalized.ctaButtonLabel,
        JSON.stringify(normalized.internalLinks),
        JSON.stringify(normalized.sources),
        normalized.bodyMarkdown,
        normalized.status,
        actor,
        nowMs,
        article.id,
        normalized.locale
      )
      .run();

    if (wasPublished && oldSlug !== newSlug) {
      await recordSlugRedirect301(
        db,
        env,
        actor,
        {
          articleId: article.id,
          locale: normalized.locale,
          oldSlug,
          newSlug,
        },
        nowMs
      );
    }
  } else {
    await db
      .prepare(
        `INSERT INTO blog_translations (
          article_id, locale, slug, title, excerpt, meta_title, meta_description,
          primary_keyword, secondary_keywords, search_intent, reading_time_minutes,
          quick_answer, key_takeaways, introduction, table_of_contents, content_sections,
          faq, cta_title, cta_description, cta_button_label, internal_links, sources,
          body_markdown, status, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        article.id,
        normalized.locale,
        normalized.slug,
        normalized.title,
        normalized.excerpt,
        normalized.metaTitle,
        normalized.metaDescription,
        normalized.primaryKeyword,
        JSON.stringify(normalized.secondaryKeywords),
        normalized.searchIntent,
        normalized.readingTimeMinutes,
        normalized.quickAnswer,
        JSON.stringify(normalized.keyTakeaways),
        JSON.stringify(normalized.introduction),
        JSON.stringify(normalized.tableOfContents),
        JSON.stringify(normalized.sections),
        JSON.stringify(normalized.faq),
        normalized.ctaTitle,
        normalized.ctaDescription,
        normalized.ctaButtonLabel,
        JSON.stringify(normalized.internalLinks),
        JSON.stringify(normalized.sources),
        normalized.bodyMarkdown,
        normalized.status,
        actor,
        nowMs,
        nowMs
      )
      .run();
  }

  await recordTranslationRevision(
    db,
    {
      articleId: article.id,
      locale: normalized.locale,
      slug: normalized.slug,
      title: normalized.title,
      metaTitle: normalized.metaTitle,
      metaDescription: normalized.metaDescription,
      bodyMarkdown: normalized.bodyMarkdown,
      snapshot: {
        slug: normalized.slug,
        title: normalized.title,
        excerpt: normalized.excerpt,
        metaTitle: normalized.metaTitle,
        metaDescription: normalized.metaDescription,
        primaryKeyword: normalized.primaryKeyword,
        secondaryKeywords: normalized.secondaryKeywords,
        searchIntent: normalized.searchIntent,
        readingTimeMinutes: normalized.readingTimeMinutes,
        quickAnswer: normalized.quickAnswer,
        keyTakeaways: normalized.keyTakeaways,
        introduction: normalized.introduction,
        tableOfContents: normalized.tableOfContents,
        sections: normalized.sections,
        faq: normalized.faq,
        ctaTitle: normalized.ctaTitle,
        ctaDescription: normalized.ctaDescription,
        ctaButtonLabel: normalized.ctaButtonLabel,
        internalLinks: normalized.internalLinks,
        sources: normalized.sources,
        bodyMarkdown: normalized.bodyMarkdown,
        status: normalized.status,
      },
      status: normalized.status,
      editedBy: actor,
    },
    nowMs
  );
}

/**
 * GET /api/admin/blog
 * - Nécessite au moins un droit `blog.*` (`blog.write`, `blog.edit_all`, `blog.delete`, `blog.publish`) ou le compte propriétaire.
 * - `?id=<articleId>` : retourne l'article détaillé, ses traductions, ses 10 dernières révisions par langue et ses redirections 301.
 * - Sans `id` : retourne la liste des articles, leurs traductions et la liste des redirections 301.
 */
export async function onRequestGet(context: {
  request: Request;
  env: AdminEnv;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requirePermission(request, env, BLOG_PERMISSIONS);
  if (!auth.ok) return auth.response;

  const db = getDb(env);
  if (!db) {
    return jsonResponse(
      { ok: false, errorCode: 'DB_UNAVAILABLE', message: 'Base D1 non configurée.' },
      503
    );
  }
  await ensureD1Schema(db);
  await purgeExpiredTrashedArticles(db);

  const url = new URL(request.url);
  const articleId = (url.searchParams.get('id') || '').trim();
  const localeFilter = (url.searchParams.get('locale') || '').trim().toLowerCase();

  if (articleId) {
    const article = await db
      .prepare(`SELECT * FROM blog_articles WHERE id = ?`)
      .bind(articleId)
      .first<D1BlogArticleRow>();

    if (!article) {
      return jsonResponse(
        { ok: false, errorCode: 'NOT_FOUND', message: 'Article introuvable.' },
        404
      );
    }

    const trRows = await db
      .prepare(`SELECT * FROM blog_translations WHERE article_id = ?`)
      .bind(articleId)
      .all<D1BlogTranslationRow>();

    const revRows = localeFilter
      ? await db
          .prepare(
            `SELECT * FROM blog_revisions WHERE article_id = ? AND locale = ? ORDER BY created_at DESC, id DESC LIMIT 10`
          )
          .bind(articleId, localeFilter)
          .all<D1BlogRevisionRow>()
      : await db
          .prepare(
            `SELECT * FROM blog_revisions WHERE article_id = ? ORDER BY created_at DESC, id DESC`
          )
          .bind(articleId)
          .all<D1BlogRevisionRow>();

    const allRedirects = await db
      .prepare(`SELECT * FROM blog_redirects`)
      .all<D1BlogRedirectRow>();

    const translations: Record<string, ReturnType<typeof hydrateTranslationRow>> = {};
    for (const row of trRows.results || []) {
      if (!localeFilter || row.locale === localeFilter) {
        translations[row.locale] = hydrateTranslationRow(row);
      }
    }

    const revisions = (revRows.results || []).map((r) => ({
      id: Number(r.id),
      articleId: String(r.article_id),
      locale: String(r.locale),
      slug: String(r.slug),
      title: String(r.title),
      metaTitle: String(r.meta_title),
      metaDescription: String(r.meta_description),
      bodyMarkdown: String(r.body_markdown),
      snapshot: safeJsonParse<Record<string, unknown>>(r.snapshot_json, {}),
      status: r.status as BlogStatus,
      editedBy: String(r.edited_by),
      createdAt: Number(r.created_at),
    }));

    const redirects = (allRedirects.results || [])
      .filter((r) => String(r.article_id) === articleId)
      .map((r) => ({
        id: Number(r.id),
        locale: String(r.locale),
        oldSlug: String(r.old_slug),
        newSlug: String(r.new_slug),
        articleId: String(r.article_id),
        statusCode: Number(r.status_code) || 301,
        createdAt: Number(r.created_at),
      }));

    return jsonResponse({
      ok: true,
      article: {
        ...hydrateArticleMeta(article),
        translations,
      },
      revisions,
      redirects,
    });
  }

  const [articlesRes, translationsRes, redirectsRes] = await Promise.all([
    db.prepare(`SELECT * FROM blog_articles`).all<D1BlogArticleRow>(),
    db.prepare(`SELECT * FROM blog_translations`).all<D1BlogTranslationRow>(),
    db.prepare(`SELECT * FROM blog_redirects`).all<D1BlogRedirectRow>(),
  ]);

  const translationsByArticle = new Map<
    string,
    Record<string, ReturnType<typeof hydrateTranslationRow>>
  >();
  for (const row of translationsRes.results || []) {
    if (localeFilter && row.locale !== localeFilter) continue;
    const map = translationsByArticle.get(row.article_id) || {};
    map[row.locale] = hydrateTranslationRow(row);
    translationsByArticle.set(row.article_id, map);
  }

  const statusFilter = (url.searchParams.get('status') || '').trim();
  const articles = (articlesRes.results || [])
    .filter((a) => (!statusFilter ? true : a.status === statusFilter))
    .map((a) => ({
      ...hydrateArticleMeta(a),
      translations: translationsByArticle.get(a.id) || {},
    }));

  const redirects = (redirectsRes.results || []).map((r) => ({
    id: Number(r.id),
    locale: String(r.locale),
    oldSlug: String(r.old_slug),
    newSlug: String(r.new_slug),
    articleId: String(r.article_id),
    statusCode: Number(r.status_code) || 301,
    createdAt: Number(r.created_at),
  }));

  return jsonResponse({
    ok: true,
    articles,
    redirects,
  });
}

/**
 * POST / PUT /api/admin/blog
 * Actions supportées :
 * - `create` : Création d'un article (`blog.write` ou `blog.edit_all` ou propriétaire)
 * - `update` : Modification d'un article (`blog.write` sur ses propres articles, `blog.edit_all` sur ceux d'autrui)
 * - `submit_review` : Passage en relecture `in_review` (`blog.write` sur ses propres articles, `blog.edit_all` sur ceux d'autrui)
 * - `trash` : Mise à la corbeille 30 j (`blog.delete` ou propriétaire)
 * - `restore` : Restauration depuis la corbeille (`blog.delete` ou propriétaire)
 * - `restore_revision` : Restauration d'une des 10 dernières révisions d'une traduction
 * - `publish` / `unpublish` : Publication / dépublication (`blog.publish` ou propriétaire exclusivement)
 * - `import_existing` : Import sans doublon de `src/data/blogArticles.ts` vers D1 (propriétaire exclusivement)
 */
export async function onRequestPost(context: {
  request: Request;
  env: AdminEnv;
}): Promise<Response> {
  const { request, env } = context;

  const csrf = verifyCsrfAndJson(request);
  if (!csrf.ok) {
    return jsonResponse(
      { ok: false, errorCode: 'CSRF_REJECTED', message: csrf.error },
      403
    );
  }

  const baseAuth = await requirePermission(request, env, BLOG_PERMISSIONS);
  if (!baseAuth.ok) return baseAuth.response;
  const principal = baseAuth.principal;

  const db = getDb(env);
  if (!db) {
    return jsonResponse(
      { ok: false, errorCode: 'DB_UNAVAILABLE', message: 'Base D1 non configurée.' },
      503
    );
  }
  await ensureD1Schema(db);
  await purgeExpiredTrashedArticles(db);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(
      { ok: false, errorCode: 'INVALID_JSON', message: 'Corps JSON invalide.' },
      400
    );
  }

  const action = String(
    body.action || (request.method === 'PUT' ? 'update' : 'create')
  )
    .trim()
    .toLowerCase();
  const nowMs = Date.now();

  // ---------------------------------------------------------------------------
  // ACTION 1 : Importer les articles existants (réservé au propriétaire)
  // ---------------------------------------------------------------------------
  if (action === 'import_existing') {
    const ownerCheck = await requirePermission(request, env, 'owner');
    if (!ownerCheck.ok) return ownerCheck.response;

    let importedArticles = 0;
    let skippedArticles = 0;
    let importedTranslations = 0;
    let skippedTranslations = 0;

    for (const staticArticle of BLOG_ARTICLES) {
      const res = await importSingleStaticArticleToD1(
        db,
        staticArticle,
        principal.login,
        nowMs
      );
      if (res.importedArticle) importedArticles++;
      else skippedArticles++;
      importedTranslations += res.importedTranslations;
      skippedTranslations += res.skippedTranslations;
    }

    await recordAuditLog(
      env,
      principal.login,
      'blog.import_existing',
      `articles=${importedArticles}, translations=${importedTranslations}`,
      nowMs
    );
    await invalidateBlogEdgeCache(request.url);

    return jsonResponse({
      ok: true,
      importedArticles,
      skippedArticles,
      importedTranslations,
      skippedTranslations,
    });
  }

  // ---------------------------------------------------------------------------
  // ACTION 2 : Création d'un article (`create`)
  // ---------------------------------------------------------------------------
  if (action === 'create') {
    const writeCheck = await requirePermission(request, env, [
      'blog.write',
      'blog.edit_all',
    ]);
    if (!writeCheck.ok) return writeCheck.response;

    const rawId = String(body.id || body.articleId || '')
      .trim()
      .toLowerCase();
    if (!rawId || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(rawId)) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'INVALID_ARTICLE_ID',
          message:
            "L'identifiant de l'article doit être en lettres latines minuscules, chiffres et tirets.",
        },
        400
      );
    }

    const existing = await db
      .prepare(`SELECT * FROM blog_articles WHERE id = ?`)
      .bind(rawId)
      .first<D1BlogArticleRow>();
    if (existing) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'ARTICLE_ALREADY_EXISTS',
          message: 'Un article avec cet identifiant existe déjà.',
        },
        409
      );
    }

    const requestedStatus = body.status
      ? (String(body.status).trim() as BlogStatus)
      : 'draft';

    // Règle stricte : un compte sans blog.publish ne peut jamais passer un article en published
    if (requestedStatus === 'published' && !hasPublishPermission(principal)) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'FORBIDDEN',
          message:
            'Accès refusé : le droit blog.publish est requis pour publier un article.',
        },
        403
      );
    }

    const rawTranslations = (body.translations || {}) as Record<
      string,
      Record<string, unknown>
    >;
    if (body.translation && typeof body.translation === 'object') {
      const trObj = body.translation as Record<string, unknown>;
      const loc = String(trObj.locale || body.locale || 'fr')
        .trim()
        .toLowerCase();
      rawTranslations[loc] = trObj;
    }

    const localeEntries = Object.entries(rawTranslations);
    if (localeEntries.length === 0) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'MISSING_TRANSLATION',
          message: 'Au moins une traduction est requise pour créer un article.',
        },
        400
      );
    }

    const normalizedTranslations: NormalizedTranslationPayload[] = [];
    const allErrors: BlogValidationIssue[] = [];
    const allWarnings: BlogValidationWarning[] = [];

    const sanitizedPhoto = sanitizeFeaturedPhoto(body.featuredPhoto);
    if (sanitizedPhoto && !isValidSameOriginBlogImageSrc(sanitizedPhoto.src)) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'INVALID_FEATURED_PHOTO',
          message:
            'La photo d’en-tête doit utiliser un chemin de même origine (/blog/* ou /media/blog/*) sans SVG.',
        },
        400
      );
    }

    for (const [loc, trInput] of localeEntries) {
      if (
        trInput &&
        trInput.status === 'published' &&
        !hasPublishPermission(principal)
      ) {
        return jsonResponse(
          {
            ok: false,
            errorCode: 'FORBIDDEN',
            message:
              'Accès refusé : le droit blog.publish est requis pour publier une traduction.',
          },
          403
        );
      }

      const norm = await validateAndNormalizeTranslation(
        db,
        rawId,
        loc,
        { ...(trInput || {}), featuredPhoto: sanitizedPhoto },
        VALID_BLOG_STATUSES.has(requestedStatus) ? requestedStatus : 'draft'
      );
      if (!norm.ok) {
        allErrors.push(...norm.errors);
        allWarnings.push(...norm.warnings);
      } else {
        normalizedTranslations.push(norm.data);
        allWarnings.push(...norm.data.warnings);
      }
    }

    if (allErrors.length > 0) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'VALIDATION_ERROR',
          message: allErrors[0].message,
          errors: allErrors,
          warnings: allWarnings,
        },
        400
      );
    }

    const categoryRaw = String(body.category || 'tutorials').trim() as BlogCategoryId;
    const category: BlogCategoryId = VALID_CATEGORIES.has(categoryRaw)
      ? categoryRaw
      : 'tutorials';
    const status: BlogStatus = VALID_BLOG_STATUSES.has(requestedStatus)
      ? requestedStatus
      : 'draft';
    const publishedAt =
      status === 'published'
        ? String(body.publishedAt || new Date(nowMs).toISOString().slice(0, 10))
        : null;
    const primaryPlatform = body.primaryPlatform
      ? String(body.primaryPlatform).trim()
      : null;
    const featuredFlag = body.featured ? 1 : 0;
    const relatedIds = Array.isArray(body.relatedArticleIds)
      ? body.relatedArticleIds.map((x) => String(x).trim()).filter(Boolean)
      : [];
    const featuredImageJson =
      body.featuredImage && typeof body.featuredImage === 'object'
        ? JSON.stringify(body.featuredImage)
        : null;

    const articleRow: D1BlogArticleRow = {
      id: rawId,
      category,
      tool_route: body.toolRoute ? String(body.toolRoute).trim() : null,
      secondary_tool_route: body.secondaryToolRoute
        ? String(body.secondaryToolRoute).trim()
        : null,
      status,
      previous_status: status,
      trashed_at: null,
      created_by: principal.login,
      updated_by: principal.login,
      published_at: publishedAt,
      created_at: nowMs,
      updated_at: nowMs,
      featured_photo: sanitizedPhoto ? JSON.stringify(sanitizedPhoto) : null,
      featured_image_json: featuredImageJson,
      primary_platform: primaryPlatform,
      featured: featuredFlag,
      related_article_ids: JSON.stringify(relatedIds),
    };

    await db
      .prepare(
        `INSERT INTO blog_articles (
          id, category, tool_route, secondary_tool_route, status,
          previous_status, trashed_at, created_by, updated_by,
          published_at, created_at, updated_at,
          featured_photo, featured_image_json, primary_platform, featured, related_article_ids
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        articleRow.id,
        articleRow.category,
        articleRow.tool_route,
        articleRow.secondary_tool_route,
        articleRow.status,
        articleRow.previous_status,
        articleRow.created_by,
        articleRow.updated_by,
        articleRow.published_at,
        articleRow.created_at,
        articleRow.updated_at,
        articleRow.featured_photo,
        articleRow.featured_image_json,
        articleRow.primary_platform,
        articleRow.featured,
        articleRow.related_article_ids
      )
      .run();

    for (const norm of normalizedTranslations) {
      await upsertValidatedTranslation(
        db,
        env,
        principal.login,
        articleRow,
        status,
        norm,
        nowMs
      );
    }

    await recordAuditLog(
      env,
      principal.login,
      'blog.create',
      `${rawId} (${status})`,
      nowMs
    );
    await invalidateBlogEdgeCache(
      request.url,
      normalizedTranslations.map((t) => ({ locale: t.locale, slug: t.slug }))
    );

    return jsonResponse(
      {
        ok: true,
        articleId: rawId,
        status,
        warnings: allWarnings,
      },
      201
    );
  }

  // Pour toutes les autres actions, un article existant est requis
  const articleId = String(body.id || body.articleId || '').trim();
  if (!articleId) {
    return jsonResponse(
      {
        ok: false,
        errorCode: 'MISSING_ARTICLE_ID',
        message: "Identifiant d'article manquant.",
      },
      400
    );
  }

  let existingArticle = await db
    .prepare(`SELECT * FROM blog_articles WHERE id = ?`)
    .bind(articleId)
    .first<D1BlogArticleRow>();

  // Auto-import d'un article statique vers D1 lors de sa première édition / corbeille / publication
  if (!existingArticle) {
    const staticMatch = BLOG_ARTICLES.find((a) => a.id === articleId);
    if (staticMatch) {
      if (
        (action === 'update' || action === 'submit_review') &&
        !principal.isOwner &&
        !principal.permissions.includes('blog.edit_all')
      ) {
        return jsonResponse(
          {
            ok: false,
            errorCode: 'FORBIDDEN',
            message:
              "Accès refusé : le droit blog.edit_all est requis pour modifier un article statique existant.",
          },
          403
        );
      }
      if (action === 'trash' || action === 'restore') {
        const delCheck = await requirePermission(request, env, 'blog.delete');
        if (!delCheck.ok) return delCheck.response;
      }
      if (action === 'publish' || action === 'unpublish') {
        const pubCheck = await requirePermission(request, env, 'blog.publish');
        if (!pubCheck.ok) return pubCheck.response;
      }
      const imported = await importSingleStaticArticleToD1(
        db,
        staticMatch,
        'vidnex-editorial',
        nowMs
      );
      existingArticle = imported.articleRow;
    }
  }

  if (!existingArticle) {
    return jsonResponse(
      { ok: false, errorCode: 'NOT_FOUND', message: 'Article introuvable.' },
      404
    );
  }

  // ---------------------------------------------------------------------------
  // ACTION 3 : Modification d'un article (`update`)
  // ---------------------------------------------------------------------------
  if (action === 'update') {
    if (!canEditArticle(principal, existingArticle.created_by)) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'FORBIDDEN',
          message:
            "Accès refusé : le droit blog.edit_all est requis pour modifier l'article d'un autre auteur.",
        },
        403
      );
    }

    const requestedStatus = body.status
      ? (String(body.status).trim() as BlogStatus)
      : undefined;

    if (
      requestedStatus === 'published' &&
      existingArticle.status !== 'published' &&
      !hasPublishPermission(principal)
    ) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'FORBIDDEN',
          message:
            'Accès refusé : le droit blog.publish est requis pour publier un article.',
        },
        403
      );
    }

    const nextStatus: BlogStatus =
      requestedStatus && VALID_BLOG_STATUSES.has(requestedStatus)
        ? requestedStatus
        : existingArticle.status;

    const existingPhoto = safeJsonParse<BlogFeaturedPhoto | null>(
      existingArticle.featured_photo,
      null
    );
    let nextFeaturedPhoto: BlogFeaturedPhoto | null = existingPhoto;
    if (body.featuredPhoto !== undefined) {
      if (body.featuredPhoto === null) {
        nextFeaturedPhoto = null;
      } else {
        const parsedPhoto = sanitizeFeaturedPhoto(body.featuredPhoto);
        if (parsedPhoto && !isValidSameOriginBlogImageSrc(parsedPhoto.src)) {
          return jsonResponse(
            {
              ok: false,
              errorCode: 'INVALID_FEATURED_PHOTO',
              message:
                'La photo d’en-tête doit utiliser un chemin de même origine (/blog/* ou /media/blog/*) sans SVG.',
            },
            400
          );
        }
        // Merge alt/caption locales with existing photo if same src
        if (parsedPhoto && existingPhoto && existingPhoto.src === parsedPhoto.src) {
          nextFeaturedPhoto = {
            ...parsedPhoto,
            alt: { ...(existingPhoto.alt || {}), ...(parsedPhoto.alt || {}) },
            caption: {
              ...(existingPhoto.caption || {}),
              ...(parsedPhoto.caption || {}),
            },
          };
        } else {
          nextFeaturedPhoto = parsedPhoto;
        }
      }
    }

    const rawTranslations = (body.translations || {}) as Record<
      string,
      Record<string, unknown>
    >;
    if (body.translation && typeof body.translation === 'object') {
      const trObj = body.translation as Record<string, unknown>;
      const loc = String(trObj.locale || body.locale || 'fr')
        .trim()
        .toLowerCase();
      rawTranslations[loc] = trObj;
    }

    const normalizedTranslations: NormalizedTranslationPayload[] = [];
    const allErrors: BlogValidationIssue[] = [];
    const allWarnings: BlogValidationWarning[] = [];

    for (const [loc, trInput] of Object.entries(rawTranslations)) {
      // Règle SEO : le slug est verrouillé dès que l'article ou la traduction a été publié(e)
      const existingTr = await db
        .prepare(
          `SELECT * FROM blog_translations WHERE article_id = ? AND locale = ?`
        )
        .bind(articleId, loc)
        .first<D1BlogTranslationRow>();

      const alreadyPublishedTr = existingTr?.status === 'published';
      if (
        trInput &&
        trInput.status === 'published' &&
        !alreadyPublishedTr &&
        !hasPublishPermission(principal)
      ) {
        return jsonResponse(
          {
            ok: false,
            errorCode: 'FORBIDDEN',
            message:
              'Accès refusé : le droit blog.publish est requis pour publier une traduction.',
          },
          403
        );
      }

      const incomingSlug = String((trInput || {}).slug || '')
        .trim()
        .toLowerCase();
      const isTranslationLocked =
        Boolean(existingTr) &&
        (existingTr!.status === 'published' ||
          existingArticle.status === 'published' ||
          Boolean(existingArticle.published_at));
      if (
        isTranslationLocked &&
        incomingSlug &&
        existingTr &&
        incomingSlug !== String(existingTr.slug).trim().toLowerCase()
      ) {
        return jsonResponse(
          {
            ok: false,
            errorCode: 'SLUG_LOCKED_AFTER_PUBLISH',
            message: `Le slug "${existingTr.slug}" est verrouillé après publication et ne peut plus être modifié.`,
          },
          400
        );
      }

      const norm = await validateAndNormalizeTranslation(
        db,
        articleId,
        loc,
        { ...(trInput || {}), featuredPhoto: nextFeaturedPhoto },
        existingTr ? existingTr.status : nextStatus
      );
      if (!norm.ok) {
        allErrors.push(...norm.errors);
        allWarnings.push(...norm.warnings);
      } else {
        if (
          norm.data.status === 'published' &&
          !alreadyPublishedTr &&
          !hasPublishPermission(principal)
        ) {
          norm.data.status = 'in_review';
        }
        normalizedTranslations.push(norm.data);
        allWarnings.push(...norm.data.warnings);
      }
    }

    if (allErrors.length > 0) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'VALIDATION_ERROR',
          message: allErrors[0].message,
          errors: allErrors,
          warnings: allWarnings,
        },
        400
      );
    }

    const nextCategory =
      body.category && VALID_CATEGORIES.has(String(body.category) as BlogCategoryId)
        ? String(body.category)
        : existingArticle.category;
    const nextToolRoute =
      body.toolRoute !== undefined
        ? body.toolRoute
          ? String(body.toolRoute).trim()
          : null
        : existingArticle.tool_route;
    const nextSecondaryToolRoute =
      body.secondaryToolRoute !== undefined
        ? body.secondaryToolRoute
          ? String(body.secondaryToolRoute).trim()
          : null
        : existingArticle.secondary_tool_route;
    const nextPrimaryPlatform =
      body.primaryPlatform !== undefined
        ? body.primaryPlatform
          ? String(body.primaryPlatform).trim()
          : null
        : existingArticle.primary_platform ?? null;
    const nextFeatured =
      body.featured !== undefined
        ? body.featured
          ? 1
          : 0
        : Number(existingArticle.featured || 0);
    const nextRelatedIds =
      body.relatedArticleIds !== undefined && Array.isArray(body.relatedArticleIds)
        ? JSON.stringify(
            body.relatedArticleIds.map((x) => String(x).trim()).filter(Boolean)
          )
        : existingArticle.related_article_ids ?? '[]';
    const nextFeaturedImageJson =
      body.featuredImage !== undefined
        ? body.featuredImage && typeof body.featuredImage === 'object'
          ? JSON.stringify(body.featuredImage)
          : null
        : existingArticle.featured_image_json ?? null;

    // Règle SEO : datePublished ne change JAMAIS après la première publication
    const nextPublishedAt = existingArticle.published_at
      ? existingArticle.published_at
      : nextStatus === 'published'
      ? new Date(nowMs).toISOString().slice(0, 10)
      : null;

    await db
      .prepare(
        `UPDATE blog_articles SET
          category = ?, tool_route = ?, secondary_tool_route = ?,
          status = ?, previous_status = ?, trashed_at = ?,
          updated_by = ?, published_at = ?, updated_at = ?,
          featured_photo = ?, featured_image_json = ?, primary_platform = ?,
          featured = ?, related_article_ids = ?
        WHERE id = ?`
      )
      .bind(
        nextCategory,
        nextToolRoute,
        nextSecondaryToolRoute,
        nextStatus,
        nextStatus !== 'trashed'
          ? nextStatus
          : existingArticle.previous_status,
        nextStatus === 'trashed' ? nowMs : null,
        principal.login,
        nextPublishedAt,
        nowMs,
        nextFeaturedPhoto ? JSON.stringify(nextFeaturedPhoto) : null,
        nextFeaturedImageJson,
        nextPrimaryPlatform,
        nextFeatured,
        nextRelatedIds,
        articleId
      )
      .run();

    for (const norm of normalizedTranslations) {
      await upsertValidatedTranslation(
        db,
        env,
        principal.login,
        existingArticle,
        nextStatus,
        norm,
        nowMs
      );
    }

    await recordAuditLog(
      env,
      principal.login,
      'blog.update',
      `${articleId} (${nextStatus})`,
      nowMs
    );
    await invalidateBlogEdgeCache(
      request.url,
      normalizedTranslations.map((t) => ({ locale: t.locale, slug: t.slug }))
    );

    return jsonResponse({
      ok: true,
      articleId,
      status: nextStatus,
      publishedAt: nextPublishedAt,
      updatedAt: nowMs,
      dateModified: new Date(nowMs).toISOString().slice(0, 10),
      warnings: allWarnings,
    });
  }

  // ---------------------------------------------------------------------------
  // ACTION 4 : Soumission en relecture (`submit_review` -> `in_review`)
  // ---------------------------------------------------------------------------
  if (action === 'submit_review') {
    if (!canEditArticle(principal, existingArticle.created_by)) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'FORBIDDEN',
          message: 'Accès refusé.',
        },
        403
      );
    }

    await db
      .prepare(
        `UPDATE blog_articles SET status = ?, previous_status = ?, trashed_at = ?, updated_by = ?, published_at = ?, updated_at = ? WHERE id = ?`
      )
      .bind(
        'in_review',
        'in_review',
        null,
        principal.login,
        existingArticle.published_at,
        nowMs,
        articleId
      )
      .run();

    if (body.locale) {
      await db
        .prepare(
          `UPDATE blog_translations SET status = ?, updated_by = ?, updated_at = ? WHERE article_id = ? AND locale = ?`
        )
        .bind(
          'in_review',
          principal.login,
          nowMs,
          articleId,
          String(body.locale).trim().toLowerCase()
        )
        .run();
    } else {
      await db
        .prepare(
          `UPDATE blog_translations SET status = ?, updated_by = ?, updated_at = ? WHERE article_id = ?`
        )
        .bind('in_review', principal.login, nowMs, articleId)
        .run();
    }

    await recordAuditLog(
      env,
      principal.login,
      'blog.submit_review',
      articleId,
      nowMs
    );

    return jsonResponse({
      ok: true,
      articleId,
      status: 'in_review',
    });
  }

  // ---------------------------------------------------------------------------
  // ACTION 5 : Mise à la corbeille / restauration 30 j (`trash` / `restore`)
  // ---------------------------------------------------------------------------
  if (action === 'trash') {
    const delCheck = await requirePermission(request, env, 'blog.delete');
    if (!delCheck.ok) return delCheck.response;

    const prevStatus =
      existingArticle.status !== 'trashed'
        ? existingArticle.status
        : existingArticle.previous_status || 'draft';

    await db
      .prepare(
        `UPDATE blog_articles SET status = ?, previous_status = ?, trashed_at = ?, updated_by = ?, published_at = ?, updated_at = ? WHERE id = ?`
      )
      .bind(
        'trashed',
        prevStatus,
        nowMs,
        principal.login,
        existingArticle.published_at,
        nowMs,
        articleId
      )
      .run();

    await db
      .prepare(
        `UPDATE blog_translations SET status = ?, updated_by = ?, updated_at = ? WHERE article_id = ?`
      )
      .bind('trashed', principal.login, nowMs, articleId)
      .run();

    await recordAuditLog(env, principal.login, 'blog.trash', articleId, nowMs);
    const trashedTrs = await db
      .prepare(`SELECT locale, slug FROM blog_translations WHERE article_id = ?`)
      .bind(articleId)
      .all<{ locale: string; slug: string }>();
    await invalidateBlogEdgeCache(
      request.url,
      (trashedTrs.results || []).map((r) => ({ locale: r.locale, slug: r.slug }))
    );

    return jsonResponse({
      ok: true,
      articleId,
      status: 'trashed',
      trashedAt: nowMs,
      retentionExpiresAt: nowMs + TRASH_RETENTION_MS,
    });
  }

  if (action === 'restore') {
    const delCheck = await requirePermission(request, env, 'blog.delete');
    if (!delCheck.ok) return delCheck.response;

    if (
      body.status === 'published' &&
      !hasPublishPermission(principal)
    ) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'FORBIDDEN',
          message:
            'Accès refusé : le droit blog.publish est requis pour restaurer directement en statut publié.',
        },
        403
      );
    }

    let restoredStatus: BlogStatus =
      (existingArticle.previous_status as BlogStatus) || 'draft';
    if (restoredStatus === 'trashed') restoredStatus = 'draft';
    if (restoredStatus === 'published' && !hasPublishPermission(principal)) {
      restoredStatus = 'draft';
    }

    await db
      .prepare(
        `UPDATE blog_articles SET status = ?, previous_status = ?, trashed_at = ?, updated_by = ?, published_at = ?, updated_at = ? WHERE id = ?`
      )
      .bind(
        restoredStatus,
        restoredStatus,
        null,
        principal.login,
        existingArticle.published_at,
        nowMs,
        articleId
      )
      .run();

    await db
      .prepare(
        `UPDATE blog_translations SET status = ?, updated_by = ?, updated_at = ? WHERE article_id = ?`
      )
      .bind(restoredStatus, principal.login, nowMs, articleId)
      .run();

    await recordAuditLog(
      env,
      principal.login,
      'blog.restore',
      `${articleId} (${restoredStatus})`,
      nowMs
    );
    const restoredTrs = await db
      .prepare(`SELECT locale, slug FROM blog_translations WHERE article_id = ?`)
      .bind(articleId)
      .all<{ locale: string; slug: string }>();
    await invalidateBlogEdgeCache(
      request.url,
      (restoredTrs.results || []).map((r) => ({ locale: r.locale, slug: r.slug }))
    );

    return jsonResponse({
      ok: true,
      articleId,
      status: restoredStatus,
    });
  }

  // ---------------------------------------------------------------------------
  // ACTION 6 : Restauration d'une révision (`restore_revision`)
  // ---------------------------------------------------------------------------
  if (action === 'restore_revision') {
    if (!canEditArticle(principal, existingArticle.created_by)) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'FORBIDDEN',
          message: 'Accès refusé.',
        },
        403
      );
    }

    const revisionId = Number(body.revisionId);
    if (!Number.isFinite(revisionId) || revisionId <= 0) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'INVALID_REVISION_ID',
          message: 'Identifiant de révision invalide.',
        },
        400
      );
    }

    const revRow = await db
      .prepare(`SELECT * FROM blog_revisions WHERE id = ?`)
      .bind(revisionId)
      .first<D1BlogRevisionRow>();

    if (!revRow || String(revRow.article_id) !== articleId) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'REVISION_NOT_FOUND',
          message: 'Révision introuvable pour cet article.',
        },
        404
      );
    }

    const snapshot = safeJsonParse<Record<string, unknown>>(
      revRow.snapshot_json,
      {}
    );
    const targetStatus: BlogStatus =
      revRow.status === 'published' && !hasPublishPermission(principal)
        ? 'draft'
        : (revRow.status as BlogStatus) || 'draft';

    const norm = await validateAndNormalizeTranslation(
      db,
      articleId,
      revRow.locale,
      {
        ...snapshot,
        slug: revRow.slug,
        title: revRow.title,
        metaTitle: revRow.meta_title,
        metaDescription: revRow.meta_description,
        bodyMarkdown: revRow.body_markdown,
        status: targetStatus,
      },
      targetStatus
    );

    if (!norm.ok) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'VALIDATION_ERROR',
          message: norm.errors[0]?.message || 'Révision invalide.',
          errors: norm.errors,
        },
        400
      );
    }

    await upsertValidatedTranslation(
      db,
      env,
      principal.login,
      existingArticle,
      existingArticle.status === 'published' && !hasPublishPermission(principal)
        ? 'in_review'
        : existingArticle.status,
      norm.data,
      nowMs
    );

    await recordAuditLog(
      env,
      principal.login,
      'blog.restore_revision',
      `${articleId}/${revRow.locale}#${revisionId}`,
      nowMs
    );

    return jsonResponse({
      ok: true,
      articleId,
      locale: revRow.locale,
      restoredRevisionId: revisionId,
    });
  }

  // ---------------------------------------------------------------------------
  // ACTION 7 : Publication / Dépublication (`publish` / `unpublish`)
  // ---------------------------------------------------------------------------
  if (action === 'publish' || action === 'unpublish') {
    const pubCheck = await requirePermission(request, env, 'blog.publish');
    if (!pubCheck.ok) return pubCheck.response;

    const targetStatus: BlogStatus =
      action === 'publish' ? 'published' : 'draft';

    if (targetStatus === 'published') {
      const trs = await db
        .prepare(`SELECT * FROM blog_translations WHERE article_id = ?`)
        .bind(articleId)
        .all<D1BlogTranslationRow>();

      if (!trs.results || trs.results.length === 0) {
        return jsonResponse(
          {
            ok: false,
            errorCode: 'MISSING_TRANSLATION',
            message:
              'Impossible de publier un article sans aucune traduction valide.',
          },
          400
        );
      }
    }

    const publishedAt =
      targetStatus === 'published'
        ? existingArticle.published_at ||
          new Date(nowMs).toISOString().slice(0, 10)
        : existingArticle.published_at;

    await db
      .prepare(
        `UPDATE blog_articles SET status = ?, previous_status = ?, trashed_at = ?, updated_by = ?, published_at = ?, updated_at = ? WHERE id = ?`
      )
      .bind(
        targetStatus,
        targetStatus,
        null,
        principal.login,
        publishedAt,
        nowMs,
        articleId
      )
      .run();

    if (body.locale) {
      await db
        .prepare(
          `UPDATE blog_translations SET status = ?, updated_by = ?, updated_at = ? WHERE article_id = ? AND locale = ?`
        )
        .bind(
          targetStatus,
          principal.login,
          nowMs,
          articleId,
          String(body.locale).trim().toLowerCase()
        )
        .run();
    } else {
      await db
        .prepare(
          `UPDATE blog_translations SET status = ?, updated_by = ?, updated_at = ? WHERE article_id = ?`
        )
        .bind(targetStatus, principal.login, nowMs, articleId)
        .run();
    }

    await recordAuditLog(
      env,
      principal.login,
      action === 'publish' ? 'blog.publish' : 'blog.unpublish',
      articleId,
      nowMs
    );
    const pubTrs = await db
      .prepare(`SELECT locale, slug FROM blog_translations WHERE article_id = ?`)
      .bind(articleId)
      .all<{ locale: string; slug: string }>();
    await invalidateBlogEdgeCache(
      request.url,
      (pubTrs.results || []).map((r) => ({ locale: r.locale, slug: r.slug }))
    );

    return jsonResponse({
      ok: true,
      articleId,
      status: targetStatus,
      publishedAt,
    });
  }

  return jsonResponse(
    {
      ok: false,
      errorCode: 'UNKNOWN_ACTION',
      message: `Action non prise en charge : ${action}`,
    },
    400
  );
}

export async function onRequestPut(context: {
  request: Request;
  env: AdminEnv;
}): Promise<Response> {
  return onRequestPost(context);
}

export async function onRequestDelete(context: {
  request: Request;
  env: AdminEnv;
}): Promise<Response> {
  const { request, env } = context;

  const csrf = verifyCsrfAndJson(request);
  if (!csrf.ok) {
    return jsonResponse(
      { ok: false, errorCode: 'CSRF_REJECTED', message: csrf.error },
      403
    );
  }

  const delCheck = await requirePermission(request, env, 'blog.delete');
  if (!delCheck.ok) return delCheck.response;

  const url = new URL(request.url);
  let articleId = (url.searchParams.get('id') || '').trim();
  if (!articleId) {
    try {
      const body = (await request.clone().json()) as Record<string, unknown>;
      articleId = String(body.id || body.articleId || '').trim();
    } catch {
      // Ignore
    }
  }

  const synthReq = new Request(request.url, {
    method: 'POST',
    headers: request.headers,
    body: JSON.stringify({ action: 'trash', id: articleId }),
  });

  return onRequestPost({ request: synthReq, env });
}
