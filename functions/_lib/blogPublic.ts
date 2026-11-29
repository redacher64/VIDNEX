import {
  BLOG_ARTICLES,
  BLOG_AUTHORS,
  BLOG_CATEGORY_KEYS,
  getBlogArticlePath,
  isBlogHubLocale,
  type BlogArticle,
  type BlogArticleTranslation,
  type BlogCategoryKey,
  type BlogContentSection,
  type BlogExternalSource,
  type BlogFaqItem,
  type BlogFeaturedIllustration,
  type BlogFeaturedPhoto,
  type BlogInternalLink,
  type BlogLocale,
  type BlogTocItem,
  type DynamicBlogOverlayPayload,
} from '../../src/data/blogArticles.ts';
import {
  getAllIndexableRoutes,
  SUPPORTED_LOCALES,
  type PlatformPageKey,
  type SupportedLocale,
} from '../../src/i18n/config.ts';
import {
  buildHreflangCluster,
  type RouteHeadMetadata,
} from '../../src/i18n/hreflang.ts';
import { ensureD1Schema, type D1Database } from './db.ts';

interface D1PublicArticleRow {
  id: string;
  category: string;
  tool_route: string | null;
  secondary_tool_route: string | null;
  status: string;
  created_by: string;
  published_at: string | null;
  updated_at: number;
  featured_photo?: string | null;
  featured_image_json?: string | null;
  primary_platform?: string | null;
  featured?: number | null;
  related_article_ids?: string | null;
}

interface D1PublicTranslationRow {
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
  status: string;
  created_at: number;
  updated_at: number;
}

interface D1RedirectRow {
  locale: string;
  old_slug: string;
  new_slug: string;
  status_code: number;
}

const VALID_CATEGORY_SET = new Set<string>(BLOG_CATEGORY_KEYS);
const STATIC_BY_ID = new Map<string, BlogArticle>(
  BLOG_ARTICLES.map((a) => [a.id, a])
);

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatDateYmd(msOrIso: number | string | null | undefined): string {
  if (typeof msOrIso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(msOrIso.trim())) {
    return msOrIso.trim().slice(0, 10);
  }
  const num = Number(msOrIso);
  if (Number.isFinite(num) && num > 0) {
    return new Date(num).toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function defaultFeaturedIllustration(titleFallback: string): BlogFeaturedIllustration {
  return {
    diagramType: 'tiktok-cdn-diagnostics',
    alt: {
      en: titleFallback || 'VIDNEX editorial technical diagram',
      fr: titleFallback || 'Schéma technique éditorial VIDNEX',
    },
    caption: {
      en: 'VIDNEX Technical Guide',
      fr: 'Guide technique VIDNEX',
    },
  };
}

/**
 * Loads ONLY public/published blog state + suppression tombstones from D1.
 * Draft or trashed content bodies are NEVER exposed in the returned payload.
 */
export async function loadPublicD1BlogOverlay(
  db: D1Database
): Promise<DynamicBlogOverlayPayload> {
  await ensureD1Schema(db);

  const [articlesRes, translationsRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, category, tool_route, secondary_tool_route, status, created_by,
                published_at, updated_at, featured_photo, featured_image_json,
                primary_platform, featured, related_article_ids
         FROM blog_articles`
      )
      .all<D1PublicArticleRow>(),
    db
      .prepare(
        `SELECT article_id, locale, slug, title, excerpt, meta_title, meta_description,
                primary_keyword, secondary_keywords, search_intent, reading_time_minutes,
                quick_answer, key_takeaways, introduction, table_of_contents, content_sections,
                faq, cta_title, cta_description, cta_button_label, internal_links, sources,
                status, created_at, updated_at
         FROM blog_translations`
      )
      .all<D1PublicTranslationRow>(),
  ]);

  const rows = articlesRes.results || [];
  const trRows = translationsRes.results || [];

  const translationsByArticle = new Map<string, D1PublicTranslationRow[]>();
  for (const tr of trRows) {
    const list = translationsByArticle.get(tr.article_id) || [];
    list.push(tr);
    translationsByArticle.set(tr.article_id, list);
  }

  const articles: BlogArticle[] = [];
  const suppressedArticleIds: string[] = [];
  const suppressedTranslations: Record<string, BlogLocale[]> = {};

  for (const row of rows) {
    const articleId = String(row.id);
    if (row.status !== 'published') {
      // Suppress any static article that is now draft/in_review/trashed in D1
      suppressedArticleIds.push(articleId);
      continue;
    }

    const staticFallback = STATIC_BY_ID.get(articleId);
    const articleTrRows = translationsByArticle.get(articleId) || [];
    const hydratedTranslations: Partial<Record<BlogLocale, BlogArticleTranslation>> = {};
    const suppressedLocs: BlogLocale[] = [];

    for (const tr of articleTrRows) {
      const loc = String(tr.locale || '').trim().toLowerCase();
      if (!isBlogHubLocale(loc)) continue;

      if (tr.status !== 'published') {
        suppressedLocs.push(loc);
        continue;
      }

      const rawSources = safeJsonParse<Array<Record<string, unknown>>>(
        tr.sources,
        []
      );
      const sources: BlogExternalSource[] = rawSources
        .map((s) => {
          const title = String(s.title || s.label || '').trim();
          const url = String(s.url || '').trim();
          if (!title || !url) return null;
          return {
            title,
            publisher: String(s.publisher || '').trim() || 'Reference',
            url,
          };
        })
        .filter((x): x is BlogExternalSource => x !== null);

      const trUpdatedAt = formatDateYmd(tr.updated_at || row.updated_at);
      const trPublishedAt = row.published_at
        ? formatDateYmd(row.published_at)
        : staticFallback?.translations[loc]?.publishedAt ||
          staticFallback?.publishedAt ||
          formatDateYmd(tr.created_at);

      hydratedTranslations[loc] = {
        locale: loc,
        localizedSlug: String(tr.slug),
        translationStatus: 'published',
        publishedAt: trPublishedAt,
        updatedAt: trUpdatedAt,
        title: String(tr.title),
        excerpt: String(tr.excerpt),
        metaTitle: String(tr.meta_title),
        metaDescription: String(tr.meta_description),
        primaryKeyword: String(tr.primary_keyword || ''),
        secondaryKeywords: safeJsonParse<string[]>(tr.secondary_keywords, []),
        searchIntent: String(tr.search_intent || ''),
        readingTimeMinutes: Number(tr.reading_time_minutes) || 5,
        quickAnswer: tr.quick_answer ? String(tr.quick_answer) : undefined,
        keyTakeaways: safeJsonParse<string[]>(tr.key_takeaways, []),
        introduction: safeJsonParse<string[]>(tr.introduction, []),
        tableOfContents: safeJsonParse<BlogTocItem[]>(tr.table_of_contents, []),
        content: safeJsonParse<BlogContentSection[]>(tr.content_sections, []),
        faq: safeJsonParse<BlogFaqItem[]>(tr.faq, []),
        ctaTitle: tr.cta_title ? String(tr.cta_title) : undefined,
        ctaDescription: tr.cta_description ? String(tr.cta_description) : undefined,
        ctaButtonLabel: tr.cta_button_label ? String(tr.cta_button_label) : undefined,
        internalLinks: safeJsonParse<BlogInternalLink[]>(tr.internal_links, []),
        sources,
      };
    }

    if (suppressedLocs.length > 0) {
      suppressedTranslations[articleId] = suppressedLocs;
    }

    const firstTitle =
      hydratedTranslations.en?.title ||
      hydratedTranslations.fr?.title ||
      Object.values(hydratedTranslations)[0]?.title ||
      articleId;

    const category: BlogCategoryKey = VALID_CATEGORY_SET.has(row.category)
      ? (row.category as BlogCategoryKey)
      : staticFallback?.category || 'tutorials';

    const parsedFeaturedPhoto = safeJsonParse<BlogFeaturedPhoto | null>(
      row.featured_photo,
      null
    );
    const parsedFeaturedImage = safeJsonParse<BlogFeaturedIllustration | null>(
      row.featured_image_json,
      null
    );
    const relatedArticleIds = safeJsonParse<string[]>(
      row.related_article_ids,
      staticFallback?.relatedArticleIds || []
    );

    const hydratedArticle: BlogArticle = {
      id: articleId,
      status: 'published',
      featured:
        row.featured !== null && row.featured !== undefined
          ? Boolean(row.featured)
          : Boolean(staticFallback?.featured),
      category,
      primaryPlatform:
        (row.primary_platform as PlatformPageKey | null) ||
        staticFallback?.primaryPlatform,
      primaryToolRoute: row.tool_route || staticFallback?.primaryToolRoute,
      secondaryToolRoute:
        row.secondary_tool_route || staticFallback?.secondaryToolRoute,
      author: staticFallback?.author || BLOG_AUTHORS.editorialTeam,
      featuredImage:
        parsedFeaturedImage ||
        staticFallback?.featuredImage ||
        defaultFeaturedIllustration(firstTitle),
      featuredPhoto: parsedFeaturedPhoto || undefined,
      publishedAt: row.published_at
        ? formatDateYmd(row.published_at)
        : staticFallback?.publishedAt || formatDateYmd(row.updated_at),
      updatedAt: formatDateYmd(row.updated_at),
      relatedArticleIds,
      translations: hydratedTranslations,
    };

    articles.push(hydratedArticle);
  }

  return {
    articles,
    suppressedArticleIds,
    suppressedTranslations,
  };
}

export function hasD1OverlayChanges(
  overlay: DynamicBlogOverlayPayload | null | undefined
): boolean {
  if (!overlay) return false;
  return (
    (overlay.articles?.length || 0) > 0 ||
    (overlay.suppressedArticleIds?.length || 0) > 0 ||
    Object.keys(overlay.suppressedTranslations || {}).length > 0
  );
}

/**
 * Looks up a 301 slug redirect in D1 `blog_redirects` for `(locale, old_slug)`.
 */
export async function lookupD1BlogRedirect(
  db: D1Database,
  locale: BlogLocale,
  slug: string
): Promise<{ targetPath: string; statusCode: number } | null> {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!cleanSlug) return null;
  await ensureD1Schema(db);
  const row = await db
    .prepare(
      `SELECT locale, old_slug, new_slug, status_code
       FROM blog_redirects WHERE locale = ? AND old_slug = ? LIMIT 1`
    )
    .bind(locale, cleanSlug)
    .first<D1RedirectRow>();
  if (!row || !row.new_slug || row.new_slug === cleanSlug) return null;
  return {
    targetPath: getBlogArticlePath(locale, String(row.new_slug)),
    statusCode: Number(row.status_code) || 301,
  };
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeHtmlAttr(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Builds a single locale sitemap (`sitemap-{locale}.xml`) matching the exact format
 * of `scripts/prerender.mjs`, using the currently active dynamic blog overlay.
 */
export function buildDynamicLocaleSitemapXml(
  siteUrl: string,
  locale: SupportedLocale,
  defaultLastmod = new Date().toISOString().split('T')[0]
): string {
  const allRoutes = getAllIndexableRoutes();
  const localeRoutes = allRoutes.filter((r) => r.locale === locale);
  const urlBlocks: string[] = [];

  for (const r of localeRoutes) {
    const loc = r.path === '/' ? `${siteUrl}/` : `${siteUrl}${r.path}`;
    const hreflangs = buildHreflangCluster(r.pageKey, r.blogArticleId);
    const lastmod = r.lastmod || defaultLastmod;

    const xhtmlLinks = hreflangs
      .map(
        (hl) =>
          `    <xhtml:link rel="alternate" hreflang="${escapeXml(
            hl.hreflang
          )}" href="${escapeXml(hl.href)}" />`
      )
      .join('\n');

    urlBlocks.push(
      [
        '  <url>',
        `    <loc>${escapeXml(loc)}</loc>`,
        `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
        `    <changefreq>${r.changefreq}</changefreq>`,
        `    <priority>${r.priority}</priority>`,
        ...(xhtmlLinks ? [xhtmlLinks] : []),
        '  </url>',
      ].join('\n')
    );
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?xml-stylesheet type="text/css" href="/sitemap.css"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urlBlocks,
    '</urlset>',
    '',
  ].join('\n');
}

/**
 * Builds `sitemap-index.xml` / `sitemap.xml` dynamically reflecting the latest `lastmod` per locale.
 */
export function buildDynamicSitemapIndexXml(
  siteUrl: string,
  defaultLastmod = new Date().toISOString().split('T')[0]
): string {
  const allRoutes = getAllIndexableRoutes();
  const sitemapBlocks: string[] = [];

  for (const locale of SUPPORTED_LOCALES) {
    const localeRoutes = allRoutes.filter((r) => r.locale === locale);
    const latestLastmod = localeRoutes.reduce((acc, r) => {
      const d = r.lastmod || defaultLastmod;
      return d > acc ? d : acc;
    }, '2000-01-01');
    const lastmod =
      latestLastmod === '2000-01-01' ? defaultLastmod : latestLastmod;

    sitemapBlocks.push(
      [
        '  <sitemap>',
        `    <loc>${escapeXml(`${siteUrl}/sitemap-${locale}.xml`)}</loc>`,
        `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
        '  </sitemap>',
      ].join('\n')
    );
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?xml-stylesheet type="text/css" href="/sitemap.css"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...sitemapBlocks,
    '</sitemapindex>',
    '',
  ].join('\n');
}

/**
 * Rewrites HTML `<head>` tags (title, description, canonical, OG, Twitter, hreflang, JSON-LD)
 * for a live D1-backed blog route and injects `window.__VIDNEX_BLOG_D1__` safely so
 * crawlers and React hydration both immediately see D1 edits/photos/publishes without redeploy.
 */
export function rewriteHtmlHeadForBlogRoute(
  htmlInput: string,
  meta: RouteHeadMetadata,
  overlay: DynamicBlogOverlayPayload
): string {
  let html = htmlInput;

  html = html.replace(
    /<html[^>]*>/i,
    `<html lang="${escapeHtmlAttr(meta.lang)}" dir="${escapeHtmlAttr(meta.dir)}" class="light">`
  );
  html = html.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtmlAttr(meta.title)}</title>`
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtmlAttr(meta.canonicalUrl)}" />`
  );
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeHtmlAttr(meta.robots)}" />`
  );
  html = html.replace(
    /<meta\s+name="description"[\s\S]*?\/>/i,
    `<meta name="description" content="${escapeHtmlAttr(meta.description)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtmlAttr(meta.ogType)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtmlAttr(meta.ogTitle)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"[\s\S]*?\/>/i,
    `<meta property="og:description" content="${escapeHtmlAttr(meta.ogDescription)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtmlAttr(meta.ogUrl)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtmlAttr(meta.ogImage)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image:secure_url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:secure_url" content="${escapeHtmlAttr(meta.ogImageSecureUrl)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:type" content="${escapeHtmlAttr(meta.ogImageType)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image:width"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:width" content="${escapeHtmlAttr(meta.ogImageWidth)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image:height"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:height" content="${escapeHtmlAttr(meta.ogImageHeight)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image:alt"[\s\S]*?\/>/i,
    `<meta property="og:image:alt" content="${escapeHtmlAttr(meta.ogImageAlt)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:locale"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:locale" content="${escapeHtmlAttr(meta.ogLocale)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:card"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:card" content="${escapeHtmlAttr(meta.twitterCard)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtmlAttr(meta.twitterTitle)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"[\s\S]*?\/>/i,
    `<meta name="twitter:description" content="${escapeHtmlAttr(meta.twitterDescription)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtmlAttr(meta.twitterImage)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:image:alt"[\s\S]*?\/>/i,
    `<meta name="twitter:image:alt" content="${escapeHtmlAttr(meta.twitterImageAlt)}" />`
  );

  // Remove stale pre-rendered alternate/json-ld/d1-overlay tags before injecting fresh ones
  html = html.replace(
    /\s*<meta\s+property="og:locale:alternate"\s+content="[^"]*"\s*\/?>/gi,
    ''
  );
  html = html.replace(
    /\s*<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"(?:\s+data-vidnex-hreflang="true")?\s*\/?>/gi,
    ''
  );
  html = html.replace(
    /\s*<script\s+id="vidnex-jsonld-schema"\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi,
    ''
  );
  html = html.replace(
    /\s*<script\s+id="vidnex-blog-d1-overlay">[\s\S]*?<\/script>/gi,
    ''
  );

  const injected: string[] = [];
  for (const altLoc of meta.ogLocaleAlternates) {
    injected.push(
      `    <meta property="og:locale:alternate" content="${escapeHtmlAttr(altLoc)}" />`
    );
  }
  for (const hl of meta.hreflangs) {
    injected.push(
      `    <link rel="alternate" hreflang="${escapeHtmlAttr(hl.hreflang)}" href="${escapeHtmlAttr(hl.href)}" data-vidnex-hreflang="true" />`
    );
  }

  const safeJsonLd = JSON.stringify(meta.jsonLdGraph).replace(/</g, '\\u003c');
  injected.push(
    `    <script id="vidnex-jsonld-schema" type="application/ld+json">${safeJsonLd}</script>`
  );

  const safeOverlay = JSON.stringify(overlay).replace(/</g, '\\u003c');
  injected.push(
    `    <script id="vidnex-blog-d1-overlay">window.__VIDNEX_BLOG_D1__=${safeOverlay};</script>`
  );

  html = html.replace('</head>', `${injected.join('\n')}\n  </head>`);
  return html;
}
