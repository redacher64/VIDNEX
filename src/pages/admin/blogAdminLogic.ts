import {
  BLOG_ARTICLES,
  BLOG_AUTHORS,
  BLOG_HUB_LOCALES,
  getBlogArticlePath,
  getBlogHomePath,
  type BlogArticle,
  type BlogCategoryId,
  type BlogCategoryKey,
  type BlogContentSection,
  type BlogFaqItem,
  type BlogFeaturedIllustration,
  type BlogFeaturedPhoto,
  type BlogInternalLink,
  type BlogLocale,
  type ResolvedBlogArticle,
} from '../../data/blogArticles.ts';
import {
  getLocalizedPagePath,
  isPlatformPageKey,
  LOCALES_CONFIG,
  type PageKey,
  type PlatformPageKey,
  type SupportedLocale,
} from '../../i18n/config.ts';
import {
  BLOG_META_DESCRIPTION_MAX_LENGTH,
  BLOG_META_DESCRIPTION_MIN_LENGTH,
  BLOG_META_TITLE_MAX_LENGTH,
  parseRestrictedBlogMarkdown,
  sectionsToRestrictedMarkdown,
  validateBlogTranslationInput,
  type BlogValidationIssue,
  type BlogValidationWarning,
} from '../../utils/blogValidation.ts';
import type { AdminPermission, AdminUserProfile } from './Login.tsx';

export type AdminTab =
  | 'dashboard'
  | 'extractions'
  | 'visitors'
  | 'health'
  | 'controls'
  | 'activity'
  | 'blog'
  | 'users'
  | 'account';

export type ExtractionsSubTabId = 'plateformes' | 'erreurs' | 'journal' | 'entonnoir';

export const BLOG_MODULE_ENABLED = true;

export const BLOG_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  'blog.write',
  'blog.edit_all',
  'blog.delete',
  'blog.publish',
];

export type AdminBlogStatusFilter = 'all' | 'published' | 'draft' | 'trashed';

export type BlogToolKey =
  | 'tiktok'
  | 'instagram'
  | 'x'
  | 'facebook'
  | 'linkedin'
  | 'split_image'
  | 'video_to_mp3';

export const ALL_BLOG_TOOL_OPTIONS: ReadonlyArray<{
  key: BlogToolKey;
  label: string;
}> = [
  { key: 'tiktok', label: 'Téléchargeur TikTok' },
  { key: 'instagram', label: 'Téléchargeur Instagram (Reels / Stories)' },
  { key: 'x', label: 'Téléchargeur X / Twitter' },
  { key: 'facebook', label: 'Téléchargeur Facebook' },
  { key: 'linkedin', label: 'Photo de profil LinkedIn' },
  { key: 'split_image', label: 'Découpeur d’image (Split Image)' },
  { key: 'video_to_mp3', label: 'Convertisseur Vidéo → MP3' },
] as const;

export const ALL_EDITOR_LOCALES: ReadonlyArray<{
  code: BlogLocale;
  label: string;
}> = BLOG_HUB_LOCALES.map((code) => ({
  code,
  label: `${LOCALES_CONFIG[code]?.nativeName || code.toUpperCase()} (${code.toUpperCase()})`,
}));

export function resolveToolRouteForLocale(
  toolKey: BlogToolKey,
  locale: SupportedLocale
): string {
  return getLocalizedPagePath(locale, toolKey as PageKey);
}

export function inferToolKeyFromRouteOrPlatform(
  primaryPlatform?: string | null,
  toolRoute?: string | null,
  category?: string | null
): BlogToolKey {
  if (
    primaryPlatform === 'tiktok' ||
    primaryPlatform === 'instagram' ||
    primaryPlatform === 'x' ||
    primaryPlatform === 'facebook' ||
    primaryPlatform === 'linkedin'
  ) {
    return primaryPlatform;
  }
  const route = (toolRoute || '').toLowerCase();
  if (route.includes('mp3')) return 'video_to_mp3';
  if (route.includes('split') || route.includes('decoup') || route.includes('divid') || route.includes('teilen')) {
    return 'split_image';
  }
  if (route.includes('linkedin')) return 'linkedin';
  if (route.includes('instagram') || route.includes('reel')) return 'instagram';
  if (route.includes('facebook')) return 'facebook';
  if (route.includes('twitter') || route.includes('-x-')) return 'x';
  if (route.includes('tiktok')) return 'tiktok';

  if (category === 'instagram-guides') return 'instagram';
  if (category === 'facebook-guides') return 'facebook';
  if (category === 'x-twitter-guides') return 'x';
  if (category === 'linkedin-guides') return 'linkedin';
  if (category === 'video-audio' || category === 'audio') return 'video_to_mp3';
  return 'tiktok';
}

export interface AdminBlogTranslationSummary {
  locale: string;
  slug: string;
  title: string;
  status: 'published' | 'draft' | 'in_review' | 'trashed';
  readingTimeMinutes: number;
}

export interface AdminBlogArticleItem {
  id: string;
  category: string;
  status: 'published' | 'draft' | 'in_review' | 'trashed';
  publishedAt: string;
  updatedAt: string;
  authorName: string;
  createdBy?: string;
  primaryToolRoute?: string;
  primaryPlatform?: PlatformPageKey;
  featured?: boolean;
  featuredPhotoSrc?: string;
  inD1: boolean;
  translations: AdminBlogTranslationSummary[];
}

export interface D1AdminArticleDetail {
  id: string;
  category: string;
  toolRoute?: string | null;
  secondaryToolRoute?: string | null;
  primaryPlatform?: string | null;
  featured?: boolean;
  relatedArticleIds?: string[];
  featuredPhoto?: BlogFeaturedPhoto | null;
  featuredImage?: BlogFeaturedIllustration | null;
  status: 'published' | 'draft' | 'in_review' | 'trashed';
  createdBy?: string;
  publishedAt?: string | null;
  updatedAt?: number;
  translations?: Record<
    string,
    {
      locale: string;
      slug: string;
      title: string;
      excerpt?: string;
      metaTitle?: string;
      metaDescription?: string;
      primaryKeyword?: string;
      secondaryKeywords?: string[];
      searchIntent?: string;
      readingTimeMinutes?: number;
      quickAnswer?: string;
      keyTakeaways?: string[];
      introduction?: string[];
      sections?: BlogContentSection[];
      faq?: BlogFaqItem[];
      ctaTitle?: string;
      ctaDescription?: string;
      ctaButtonLabel?: string;
      internalLinks?: BlogInternalLink[];
      sources?: Array<{ title?: string; label?: string; publisher?: string; url: string }>;
      bodyMarkdown?: string;
      status: 'published' | 'draft' | 'in_review' | 'trashed';
    }
  >;
}

export function hasBlogPermission(
  user: Pick<AdminUserProfile, 'isOwner' | 'permissions'> | null,
  permission?: AdminPermission
): boolean {
  if (!user) return false;
  if (user.isOwner) return true;
  const perms = user.permissions || [];
  if (permission) {
    return perms.includes(permission);
  }
  return BLOG_ADMIN_PERMISSIONS.some((p) => perms.includes(p));
}

export function getAuthorizedExtractionsSubTabs(
  user: Pick<AdminUserProfile, 'isOwner' | 'permissions'> | null
): ExtractionsSubTabId[] {
  if (!user) return [];
  if (user.isOwner) return ['plateformes', 'erreurs', 'journal', 'entonnoir'];
  const perms = user.permissions || [];
  const tabs: ExtractionsSubTabId[] = [];
  if (perms.includes('dashboard.view') || perms.includes('health.view')) {
    tabs.push('plateformes');
  }
  if (perms.includes('dashboard.view') || perms.includes('activity.view')) {
    tabs.push('erreurs');
  }
  if (perms.includes('activity.view')) {
    tabs.push('journal');
  }
  if (perms.includes('dashboard.view')) {
    tabs.push('entonnoir');
  }
  return tabs;
}

export function isTabAuthorizedForUser(
  tab: AdminTab,
  user: AdminUserProfile | null
): boolean {
  if (!user) return false;
  if (user.isOwner) return true;
  if (tab === 'account') return true;
  if (tab === 'controls' || tab === 'users' || tab === 'visitors') return false;
  if (tab === 'dashboard') return user.permissions.includes('dashboard.view');
  if (tab === 'extractions') return getAuthorizedExtractionsSubTabs(user).length > 0;
  if (tab === 'health') return user.permissions.includes('health.view');
  if (tab === 'activity') return user.permissions.includes('activity.view');
  if (tab === 'blog') return hasBlogPermission(user);
  return false;
}

export function getFirstAuthorizedTabForUser(
  user: AdminUserProfile | null
): AdminTab {
  if (!user) return 'dashboard';
  if (user.isOwner) return 'dashboard';
  if (user.permissions.includes('dashboard.view')) return 'dashboard';
  if (user.permissions.includes('health.view')) return 'health';
  if (user.permissions.includes('activity.view')) return 'activity';
  if (hasBlogPermission(user)) return 'blog';
  return 'account';
}

export function normalizeLegacyAdminTab(
  tab: AdminTab
): { tab: AdminTab; subTab?: ExtractionsSubTabId } {
  if (tab === 'health') {
    return { tab: 'extractions', subTab: 'plateformes' };
  }
  if (tab === 'activity') {
    return { tab: 'extractions', subTab: 'erreurs' };
  }
  return { tab };
}

export function canWriteBlogArticle(
  user: Pick<AdminUserProfile, 'isOwner' | 'permissions'> | null
): boolean {
  if (!user) return false;
  if (user.isOwner) return true;
  const perms = user.permissions || [];
  return perms.includes('blog.write') || perms.includes('blog.edit_all');
}

export function canEditAnyBlogArticle(
  user: Pick<AdminUserProfile, 'isOwner' | 'permissions'> | null
): boolean {
  if (!user) return false;
  if (user.isOwner) return true;
  return (user.permissions || []).includes('blog.edit_all');
}

export function canDeleteBlogArticle(
  user: Pick<AdminUserProfile, 'isOwner' | 'permissions'> | null
): boolean {
  if (!user) return false;
  if (user.isOwner) return true;
  return (user.permissions || []).includes('blog.delete');
}

export function canPublishBlogArticle(
  user: Pick<AdminUserProfile, 'isOwner' | 'permissions'> | null
): boolean {
  if (!user) return false;
  if (user.isOwner) return true;
  return (user.permissions || []).includes('blog.publish');
}

export function canEditSpecificBlogArticle(
  user: Pick<AdminUserProfile, 'isOwner' | 'permissions' | 'login'> | null,
  article: Pick<AdminBlogArticleItem, 'inD1' | 'createdBy'>
): boolean {
  if (!user) return false;
  if (user.isOwner) return true;
  const perms = user.permissions || [];
  if (perms.includes('blog.edit_all')) return true;
  if (
    perms.includes('blog.write') &&
    article.inD1 &&
    article.createdBy &&
    article.createdBy.toLowerCase() === user.login.toLowerCase()
  ) {
    return true;
  }
  return false;
}

export function buildUnifiedAdminBlogArticles(
  staticArticles: readonly BlogArticle[] = BLOG_ARTICLES,
  d1Articles: D1AdminArticleDetail[] = []
): AdminBlogArticleItem[] {
  const d1Map = new Map(d1Articles.map((a) => [a.id, a]));
  const result: AdminBlogArticleItem[] = [];
  const seenIds = new Set<string>();

  for (const staticArt of staticArticles) {
    seenIds.add(staticArt.id);
    const d1Art = d1Map.get(staticArt.id);
    const translations: AdminBlogTranslationSummary[] = [];
    const seenLocales = new Set<string>();

    for (const [loc, tr] of Object.entries(staticArt.translations)) {
      if (!tr) continue;
      seenLocales.add(loc);
      const d1Tr = d1Art?.translations?.[loc];
      translations.push({
        locale: loc,
        slug: d1Tr?.slug || tr.localizedSlug,
        title: d1Tr?.title || tr.title,
        status: d1Tr?.status || tr.translationStatus,
        readingTimeMinutes: d1Tr?.readingTimeMinutes || tr.readingTimeMinutes,
      });
    }

    if (d1Art?.translations) {
      for (const [loc, d1Tr] of Object.entries(d1Art.translations)) {
        if (seenLocales.has(loc) || !d1Tr) continue;
        translations.push({
          locale: loc,
          slug: d1Tr.slug,
          title: d1Tr.title,
          status: d1Tr.status,
          readingTimeMinutes: d1Tr.readingTimeMinutes || 5,
        });
      }
    }

    const effectivePhotoSrc =
      d1Art && 'featuredPhoto' in d1Art
        ? d1Art.featuredPhoto?.src
        : staticArt.featuredPhoto?.src;

    result.push({
      id: staticArt.id,
      category: d1Art?.category || staticArt.category,
      status: d1Art?.status || staticArt.status,
      publishedAt: d1Art?.publishedAt || staticArt.publishedAt,
      updatedAt: d1Art?.updatedAt
        ? new Date(d1Art.updatedAt).toISOString().slice(0, 10)
        : staticArt.updatedAt,
      authorName: staticArt.author.name,
      createdBy: d1Art?.createdBy,
      primaryToolRoute: d1Art?.toolRoute || staticArt.primaryToolRoute,
      primaryPlatform:
        (d1Art?.primaryPlatform as PlatformPageKey | undefined) ||
        staticArt.primaryPlatform,
      featured:
        d1Art?.featured !== undefined ? d1Art.featured : staticArt.featured,
      featuredPhotoSrc: effectivePhotoSrc || undefined,
      inD1: Boolean(d1Art),
      translations,
    });
  }

  for (const d1Art of d1Articles) {
    if (seenIds.has(d1Art.id)) continue;
    const translations: AdminBlogTranslationSummary[] = Object.values(
      d1Art.translations || {}
    ).map((t) => ({
      locale: t.locale,
      slug: t.slug,
      title: t.title,
      status: t.status,
      readingTimeMinutes: t.readingTimeMinutes || 5,
    }));

    result.push({
      id: d1Art.id,
      category: d1Art.category,
      status: d1Art.status,
      publishedAt: d1Art.publishedAt || '—',
      updatedAt: d1Art.updatedAt
        ? new Date(d1Art.updatedAt).toISOString().slice(0, 10)
        : '—',
      authorName: d1Art.createdBy || 'VIDNEX Editorial',
      createdBy: d1Art.createdBy,
      primaryToolRoute: d1Art.toolRoute || undefined,
      primaryPlatform: d1Art.primaryPlatform as PlatformPageKey | undefined,
      featured: Boolean(d1Art.featured),
      featuredPhotoSrc: d1Art.featuredPhoto?.src || undefined,
      inD1: true,
      translations,
    });
  }

  return result;
}

export function filterAdminBlogArticles(
  articles: readonly AdminBlogArticleItem[],
  options: {
    statusFilter?: AdminBlogStatusFilter;
    categoryFilter?: string;
    searchQuery?: string;
  }
): AdminBlogArticleItem[] {
  const statusFilter = options.statusFilter || 'all';
  const categoryFilter = (options.categoryFilter || 'all').trim();
  const q = (options.searchQuery || '').trim().toLowerCase();

  return articles.filter((art) => {
    if (statusFilter === 'trashed') {
      if (art.status !== 'trashed') return false;
    } else {
      if (art.status === 'trashed') return false;
      if (statusFilter === 'published' && art.status !== 'published') {
        return false;
      }
      if (
        statusFilter === 'draft' &&
        art.status !== 'draft' &&
        art.status !== 'in_review'
      ) {
        return false;
      }
    }

    if (
      categoryFilter !== 'all' &&
      categoryFilter !== '' &&
      art.category !== categoryFilter
    ) {
      return false;
    }
    if (!q) return true;

    if (art.id.toLowerCase().includes(q)) return true;
    if (art.category.toLowerCase().includes(q)) return true;
    return art.translations.some(
      (tr) =>
        tr.title.toLowerCase().includes(q) || tr.slug.toLowerCase().includes(q)
    );
  });
}

export interface PerLocaleBlogStats {
  locale: BlogLocale;
  published: number;
  draft: number;
  total: number;
}

/**
 * Computes real per-locale published/draft translation counts across all 10 blog languages,
 * excluding trashed articles.
 */
export function computePerLocaleBlogStats(
  articles: readonly AdminBlogArticleItem[]
): PerLocaleBlogStats[] {
  const counts = new Map<BlogLocale, { published: number; draft: number }>();
  for (const loc of BLOG_HUB_LOCALES) {
    counts.set(loc, { published: 0, draft: 0 });
  }

  for (const art of articles) {
    if (art.status === 'trashed') continue;
    for (const tr of art.translations) {
      const bucket = counts.get(tr.locale as BlogLocale);
      if (!bucket) continue;
      if (art.status === 'published' && tr.status === 'published') {
        bucket.published++;
      } else if (tr.status !== 'trashed') {
        bucket.draft++;
      }
    }
  }

  return BLOG_HUB_LOCALES.map((loc) => {
    const b = counts.get(loc) || { published: 0, draft: 0 };
    return {
      locale: loc,
      published: b.published,
      draft: b.draft,
      total: b.published + b.draft,
    };
  });
}

export function slugifyBlogIdentifier(input: string): string {
  const normalized = (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  const withoutYears = normalized
    .split('-')
    .filter((token) => !/^(?:202[4-9]|203[0-5])$/.test(token))
    .join('-');

  return withoutYears;
}

export function countBlogWords(text: string): number {
  const clean = (text || '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

export interface BlogDraftEditorFormInput {
  articleId: string;
  category: BlogCategoryId;
  toolRoute?: string;
  locale: string;
  slug: string;
  title: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  primaryKeyword: string;
  bodyMarkdown: string;
  existingSlugsInLocale?: string[];
}

export function buildDraftCreatePayload(form: BlogDraftEditorFormInput): {
  valid: boolean;
  errors: BlogValidationIssue[];
  warnings: BlogValidationWarning[];
  wordCount: number;
  payload: {
    action: 'create';
    id: string;
    category: BlogCategoryId;
    toolRoute: string | null;
    status: 'draft';
    translations: Record<
      string,
      {
        locale: string;
        slug: string;
        title: string;
        excerpt: string;
        metaTitle: string;
        metaDescription: string;
        primaryKeyword: string;
        bodyMarkdown: string;
        status: 'draft';
      }
    >;
  };
} {
  const id = (form.articleId || '').trim().toLowerCase();
  const locale = (form.locale || 'fr').trim().toLowerCase();
  const slug = (form.slug || '').trim().toLowerCase();
  const title = (form.title || '').trim();
  const excerpt = (form.excerpt || '').trim();
  const metaTitle = (form.metaTitle || '').trim();
  const metaDescription = (form.metaDescription || '').trim();
  const primaryKeyword = (form.primaryKeyword || '').trim();
  const bodyMarkdown = (form.bodyMarkdown || '').trim();

  const validation = validateBlogTranslationInput({
    locale,
    slug,
    title,
    excerpt,
    metaTitle,
    metaDescription,
    bodyMarkdown,
    existingSlugsInLocale: form.existingSlugsInLocale || [],
  });

  const errors: BlogValidationIssue[] = [...validation.errors];
  if (!id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
    errors.unshift({
      code: 'INVALID_SLUG_FORMAT',
      field: 'id',
      message:
        "L'identifiant de l'article doit contenir uniquement des lettres latines minuscules, chiffres et tirets.",
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings: validation.warnings,
    wordCount: validation.parsedMarkdown?.wordCount || 0,
    payload: {
      action: 'create',
      id,
      category: form.category || 'tutorials',
      toolRoute: form.toolRoute ? form.toolRoute.trim() : null,
      status: 'draft',
      translations: {
        [locale]: {
          locale,
          slug,
          title,
          excerpt,
          metaTitle,
          metaDescription,
          primaryKeyword,
          bodyMarkdown,
          status: 'draft',
        },
      },
    },
  };
}

export interface BlogFullEditorFormState {
  mode: 'create' | 'edit';
  articleId: string;
  category: BlogCategoryId;
  toolKey: BlogToolKey;
  featured: boolean;
  featuredPhoto: BlogFeaturedPhoto | null;
  featuredImage: BlogFeaturedIllustration | null;
  relatedArticleIds: string[];
  articleStatus: 'published' | 'draft' | 'in_review' | 'trashed';
  publishedAt: string | null;
  locale: BlogLocale;
  slug: string;
  slugLocked: boolean;
  translationStatus: 'published' | 'draft' | 'in_review' | 'trashed';
  title: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  primaryKeyword: string;
  secondaryKeywordsText: string;
  searchIntent: string;
  quickAnswer: string;
  keyTakeawaysText: string;
  introductionText: string;
  bodyMarkdown: string;
  faq: BlogFaqItem[];
  internalLinks: BlogInternalLink[];
  sources: Array<{ title: string; publisher: string; url: string }>;
  ctaTitle: string;
  ctaDescription: string;
  ctaButtonLabel: string;
}

export function createEmptyBlogEditorState(
  locale: BlogLocale = 'fr'
): BlogFullEditorFormState {
  return {
    mode: 'create',
    articleId: '',
    category: 'tiktok-guides',
    toolKey: 'tiktok',
    featured: false,
    featuredPhoto: null,
    featuredImage: null,
    relatedArticleIds: [],
    articleStatus: 'draft',
    publishedAt: null,
    locale,
    slug: '',
    slugLocked: false,
    translationStatus: 'draft',
    title: '',
    excerpt: '',
    metaTitle: '',
    metaDescription: '',
    primaryKeyword: '',
    secondaryKeywordsText: '',
    searchIntent: 'informational',
    quickAnswer: '',
    keyTakeawaysText: '',
    introductionText: '',
    bodyMarkdown:
      '## Pourquoi vérifier le format avant le téléchargement\n\nExpliquez ici les étapes techniques pour récupérer un flux public en haute définition.\n\n1. Copier le lien public de la publication\n2. Coller le lien dans VIDNEX\n3. Enregistrer le fichier MP4 original\n\n:::conseil\nTestez toujours la lecture audio avant d’archiver votre fichier MP4.\n:::',
    faq: [],
    internalLinks: [],
    sources: [],
    ctaTitle: '',
    ctaDescription: '',
    ctaButtonLabel: '',
  };
}

/**
 * Losslessly hydrates the full editor state from either a D1 article detail or a static BlogArticle
 * (or a merge of both when editing a static article already partially imported in D1).
 */
export function buildEditorStateFromSource(params: {
  articleId: string;
  locale: BlogLocale;
  staticArticle?: BlogArticle | null;
  d1Article?: D1AdminArticleDetail | null;
}): BlogFullEditorFormState {
  const { articleId, locale, staticArticle, d1Article } = params;
  const staticTr = staticArticle?.translations[locale];
  const d1Tr = d1Article?.translations?.[locale];

  const category = (d1Article?.category ||
    staticArticle?.category ||
    'tutorials') as BlogCategoryId;
  const toolKey = inferToolKeyFromRouteOrPlatform(
    d1Article?.primaryPlatform || staticArticle?.primaryPlatform,
    d1Article?.toolRoute || staticArticle?.primaryToolRoute,
    category
  );

  const articleStatus = (d1Article?.status ||
    staticArticle?.status ||
    'draft') as BlogFullEditorFormState['articleStatus'];

  const translationStatus = (d1Tr?.status ||
    staticTr?.translationStatus ||
    (articleStatus === 'published' ? 'published' : 'draft')) as BlogFullEditorFormState['translationStatus'];

  const slug = d1Tr?.slug || staticTr?.localizedSlug || '';
  const isAlreadyPublished =
    Boolean(slug) &&
    (articleStatus === 'published' || translationStatus === 'published');

  const bodyMarkdown =
    d1Tr?.bodyMarkdown?.trim() ||
    (d1Tr?.sections && d1Tr.sections.length > 0
      ? sectionsToRestrictedMarkdown(d1Tr.sections)
      : '') ||
    (staticTr?.content && staticTr.content.length > 0
      ? sectionsToRestrictedMarkdown(staticTr.content)
      : '');

  const rawSources = d1Tr?.sources ?? staticTr?.sources ?? [];
  const sources = rawSources.map((s) => ({
    title: String(s.title || ('label' in s ? s.label : '') || '').trim(),
    publisher: String(s.publisher || '').trim(),
    url: String(s.url || '').trim(),
  }));

  const featuredPhoto =
    d1Article && 'featuredPhoto' in d1Article
      ? d1Article.featuredPhoto ?? null
      : staticArticle?.featuredPhoto ?? null;

  const featuredImage =
    d1Article?.featuredImage ?? staticArticle?.featuredImage ?? null;

  const introduction = d1Tr?.introduction ?? staticTr?.introduction ?? [];
  const secondaryKeywords =
    d1Tr?.secondaryKeywords ?? staticTr?.secondaryKeywords ?? [];
  const keyTakeaways = d1Tr?.keyTakeaways ?? staticTr?.keyTakeaways ?? [];

  return {
    mode: 'edit',
    articleId,
    category,
    toolKey,
    featured:
      d1Article?.featured !== undefined
        ? Boolean(d1Article.featured)
        : Boolean(staticArticle?.featured),
    featuredPhoto: featuredPhoto
      ? {
          src: featuredPhoto.src,
          width: featuredPhoto.width,
          height: featuredPhoto.height,
          alt: { ...(featuredPhoto.alt || {}) },
          ...(featuredPhoto.caption
            ? { caption: { ...featuredPhoto.caption } }
            : {}),
        }
      : null,
    featuredImage,
    relatedArticleIds:
      d1Article?.relatedArticleIds && d1Article.relatedArticleIds.length > 0
        ? [...d1Article.relatedArticleIds]
        : [...(staticArticle?.relatedArticleIds || [])],
    articleStatus,
    publishedAt: d1Article?.publishedAt || staticArticle?.publishedAt || null,
    locale,
    slug,
    slugLocked: isAlreadyPublished,
    translationStatus,
    title: d1Tr?.title ?? staticTr?.title ?? '',
    excerpt: d1Tr?.excerpt ?? staticTr?.excerpt ?? '',
    metaTitle: d1Tr?.metaTitle ?? staticTr?.metaTitle ?? '',
    metaDescription: d1Tr?.metaDescription ?? staticTr?.metaDescription ?? '',
    primaryKeyword: d1Tr?.primaryKeyword ?? staticTr?.primaryKeyword ?? '',
    secondaryKeywordsText: secondaryKeywords.join(', '),
    searchIntent: d1Tr?.searchIntent ?? staticTr?.searchIntent ?? 'informational',
    quickAnswer: d1Tr?.quickAnswer ?? staticTr?.quickAnswer ?? '',
    keyTakeawaysText: keyTakeaways.join('\n'),
    introductionText: introduction.join('\n\n'),
    bodyMarkdown,
    faq: (d1Tr?.faq ?? staticTr?.faq ?? []).map((item) => ({
      question: item.question,
      answer: item.answer,
    })),
    internalLinks: (d1Tr?.internalLinks ?? staticTr?.internalLinks ?? []).map(
      (l) => ({ ...l })
    ),
    sources,
    ctaTitle: d1Tr?.ctaTitle ?? staticTr?.ctaTitle ?? '',
    ctaDescription: d1Tr?.ctaDescription ?? staticTr?.ctaDescription ?? '',
    ctaButtonLabel: d1Tr?.ctaButtonLabel ?? staticTr?.ctaButtonLabel ?? '',
  };
}

/**
 * Validates all fields and builds the complete `POST /api/admin/blog` create/update payload.
 */
export function buildFullArticleSavePayload(
  form: BlogFullEditorFormState,
  existingSlugsInLocale: string[] = []
): {
  valid: boolean;
  errors: BlogValidationIssue[];
  warnings: BlogValidationWarning[];
  wordCount: number;
  payload: Record<string, unknown>;
} {
  const id = form.articleId.trim().toLowerCase();
  const locale = form.locale;
  const slug = form.slug.trim().toLowerCase();
  const title = form.title.trim();
  const excerpt = form.excerpt.trim();
  const metaTitle = form.metaTitle.trim();
  const metaDescription = form.metaDescription.trim();
  const primaryKeyword = form.primaryKeyword.trim();
  const secondaryKeywords = form.secondaryKeywordsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const searchIntent = form.searchIntent.trim();
  const quickAnswer = form.quickAnswer.trim();
  const keyTakeaways = form.keyTakeawaysText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const introduction = form.introductionText
    .split(/\r?\n\s*\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const bodyMarkdown = form.bodyMarkdown.trim();

  const faq = form.faq
    .map((item) => ({
      question: (item.question || '').trim(),
      answer: (item.answer || '').trim(),
    }))
    .filter((item) => item.question && item.answer);

  const internalLinks = form.internalLinks
    .map((item) => ({
      ...item,
      label: (item.label || '').trim(),
      description: item.description ? item.description.trim() : undefined,
      route: item.route ? item.route.trim() : undefined,
    }))
    .filter((item) => item.label && (item.route || item.targetType));

  const sources = form.sources
    .map((s) => ({
      title: (s.title || '').trim(),
      label: (s.title || '').trim(),
      publisher: (s.publisher || '').trim(),
      url: (s.url || '').trim(),
    }))
    .filter((s) => s.title && s.url);

  const validation = validateBlogTranslationInput({
    locale,
    slug,
    title,
    excerpt,
    metaTitle,
    metaDescription,
    bodyMarkdown,
    faq,
    sources,
    internalLinks,
    featuredPhoto: form.featuredPhoto,
    existingSlugsInLocale,
  });

  const errors: BlogValidationIssue[] = [...validation.errors];
  if (!id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
    errors.unshift({
      code: 'INVALID_SLUG_FORMAT',
      field: 'id',
      message:
        "L'identifiant de l'article doit contenir uniquement des lettres latines minuscules, chiffres et tirets.",
    });
  }

  const toolRoute = resolveToolRouteForLocale(form.toolKey, locale);
  const primaryPlatform: PlatformPageKey | null = isPlatformPageKey(form.toolKey)
    ? form.toolKey
    : null;

  const payload: Record<string, unknown> = {
    action: form.mode === 'edit' ? 'update' : 'create',
    id,
    category: form.category || 'tutorials',
    toolRoute,
    primaryPlatform,
    featured: form.featured,
    featuredPhoto: form.featuredPhoto,
    featuredImage: form.featuredImage,
    relatedArticleIds: form.relatedArticleIds,
    ...(form.mode === 'create' ? { status: 'draft' } : {}),
    translations: {
      [locale]: {
        locale,
        slug,
        title,
        excerpt,
        metaTitle,
        metaDescription,
        primaryKeyword,
        secondaryKeywords,
        searchIntent,
        quickAnswer: quickAnswer || null,
        keyTakeaways,
        introduction,
        bodyMarkdown,
        faq,
        internalLinks,
        sources,
        ctaTitle: form.ctaTitle.trim() || null,
        ctaDescription: form.ctaDescription.trim() || null,
        ctaButtonLabel: form.ctaButtonLabel.trim() || null,
        ...(form.mode === 'create'
          ? { status: 'draft' }
          : { status: form.translationStatus }),
      },
    },
  };

  return {
    valid: errors.length === 0,
    errors,
    warnings: validation.warnings,
    wordCount: validation.parsedMarkdown?.wordCount || 0,
    payload,
  };
}

/**
 * Builds a real-time `ResolvedBlogArticle` from the current editor form state
 * for live side-by-side preview using `<BlogArticleView overrideResolved={...} />`.
 */
export function buildPreviewResolvedArticle(
  form: BlogFullEditorFormState
): ResolvedBlogArticle {
  const parsed = parseRestrictedBlogMarkdown(form.bodyMarkdown || '');
  const nowDate = new Date().toISOString().slice(0, 10);
  const locale = form.locale;
  const slug = form.slug.trim() || form.articleId.trim() || 'apercu-article';
  const introduction = form.introductionText
    .split(/\r?\n\s*\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const secondaryKeywords = form.secondaryKeywordsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const keyTakeaways = form.keyTakeawaysText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const validCategory: BlogCategoryKey = (
    [
      'tiktok-guides',
      'instagram-guides',
      'facebook-guides',
      'x-twitter-guides',
      'linkedin-guides',
      'video-audio',
      'troubleshooting',
      'privacy-safety',
      'tutorials',
    ].includes(form.category)
      ? form.category
      : 'tutorials'
  ) as BlogCategoryKey;

  const fallbackDiagram: BlogFeaturedIllustration = form.featuredImage || {
    diagramType: 'tiktok-cdn-diagnostics',
    alt: {
      en: form.title.trim() || 'VIDNEX preview illustration',
      fr: form.title.trim() || 'Illustration d’aperçu VIDNEX',
    },
    caption: {
      en: 'VIDNEX Editorial Guide',
      fr: 'Guide éditorial VIDNEX',
    },
  };

  const article: BlogArticle = {
    id: form.articleId.trim() || 'preview-article',
    status: 'published',
    featured: form.featured,
    category: validCategory,
    primaryPlatform: isPlatformPageKey(form.toolKey) ? form.toolKey : undefined,
    primaryToolRoute: resolveToolRouteForLocale(form.toolKey, locale),
    author: BLOG_AUTHORS.editorialTeam,
    featuredImage: fallbackDiagram,
    featuredPhoto: form.featuredPhoto || undefined,
    publishedAt: form.publishedAt || nowDate,
    updatedAt: nowDate,
    relatedArticleIds: form.relatedArticleIds,
    translations: {},
  };

  const translation = {
    locale,
    localizedSlug: slug,
    translationStatus: 'published' as const,
    publishedAt: form.publishedAt || nowDate,
    updatedAt: nowDate,
    title: form.title.trim() || 'Titre de l’article (aperçu en direct)',
    excerpt: form.excerpt.trim() || 'Extrait affiché sur les cartes du blog.',
    metaTitle: form.metaTitle.trim() || form.title.trim(),
    metaDescription: form.metaDescription.trim() || form.excerpt.trim(),
    primaryKeyword: form.primaryKeyword.trim(),
    secondaryKeywords,
    searchIntent: form.searchIntent.trim(),
    readingTimeMinutes: Math.max(1, Math.ceil((parsed.wordCount || 120) / 200)),
    quickAnswer: form.quickAnswer.trim() || undefined,
    keyTakeaways,
    introduction,
    tableOfContents: parsed.tableOfContents,
    content: parsed.content,
    faq: form.faq.filter((f) => f.question.trim() && f.answer.trim()),
    ctaTitle: form.ctaTitle.trim() || undefined,
    ctaDescription: form.ctaDescription.trim() || undefined,
    ctaButtonLabel: form.ctaButtonLabel.trim() || undefined,
    internalLinks: form.internalLinks.filter(
      (l) => l.label.trim() && (l.route || l.targetType)
    ),
    sources: form.sources
      .filter((s) => s.title.trim() && s.url.trim())
      .map((s) => ({
        title: s.title.trim(),
        publisher: s.publisher.trim() || 'Source',
        url: s.url.trim(),
      })),
  };

  article.translations[locale] = translation;

  return {
    article,
    translation,
    canonicalPath: getBlogArticlePath(locale, slug),
  };
}

/**
 * Maps a validation error field name to the DOM element id in `BlogEditor`.
 */
export function getEditorFieldElementId(field: string): string {
  switch (field) {
    case 'id':
      return 'admin-blog-editor-id';
    case 'slug':
      return 'admin-blog-editor-slug';
    case 'title':
      return 'admin-blog-editor-title';
    case 'metaTitle':
      return 'admin-blog-editor-meta-title';
    case 'metaDescription':
      return 'admin-blog-editor-meta-desc';
    case 'excerpt':
      return 'admin-blog-editor-excerpt';
    case 'quickAnswer':
      return 'admin-blog-editor-quick-answer';
    case 'introduction':
      return 'admin-blog-editor-intro';
    case 'body_markdown':
      return 'admin-blog-editor-body';
    case 'featuredPhoto':
      return 'admin-blog-featured-alt';
    case 'faq':
      return 'admin-blog-editor-faq';
    case 'sources':
      return 'admin-blog-editor-sources';
    default:
      return 'admin-blog-editor-title';
  }
}

export interface ResolvedInternalLinkDisplay {
  isByArticleId: boolean;
  targetArticleId: string | null;
  resolvedPath: string;
  targetArticleFound: boolean;
  targetLocaleMatched: boolean;
}

/**
 * Resolves how an internal link should be displayed in the editor for the active locale,
 * mirroring `BlogArticleView`'s resolution for `targetArticleId` links.
 */
export function resolveInternalLinkDisplay(
  link: BlogInternalLink,
  locale: BlogLocale,
  existingArticles: readonly AdminBlogArticleItem[] = []
): ResolvedInternalLinkDisplay {
  const targetArticleId = (link.targetArticleId || '').trim();
  const isByArticleId =
    Boolean(targetArticleId) &&
    (!link.targetType || link.targetType === 'blog_article');

  if (isByArticleId) {
    const unifiedMatch = existingArticles.find((a) => a.id === targetArticleId);
    if (unifiedMatch) {
      const localTr = unifiedMatch.translations.find((t) => t.locale === locale);
      if (localTr && localTr.slug) {
        return {
          isByArticleId: true,
          targetArticleId,
          resolvedPath: getBlogArticlePath(locale, localTr.slug),
          targetArticleFound: true,
          targetLocaleMatched: true,
        };
      }
    }

    const staticMatch = BLOG_ARTICLES.find((a) => a.id === targetArticleId);
    if (staticMatch) {
      const localTr = staticMatch.translations[locale];
      if (localTr && localTr.localizedSlug) {
        return {
          isByArticleId: true,
          targetArticleId,
          resolvedPath: getBlogArticlePath(locale, localTr.localizedSlug),
          targetArticleFound: true,
          targetLocaleMatched: true,
        };
      }
      return {
        isByArticleId: true,
        targetArticleId,
        resolvedPath: link.route || getBlogHomePath(locale),
        targetArticleFound: true,
        targetLocaleMatched: false,
      };
    }

    return {
      isByArticleId: true,
      targetArticleId,
      resolvedPath: link.route || getBlogHomePath(locale),
      targetArticleFound: Boolean(unifiedMatch),
      targetLocaleMatched: false,
    };
  }

  if (link.targetType === 'home') {
    return {
      isByArticleId: false,
      targetArticleId: null,
      resolvedPath: getLocalizedPagePath(locale, 'home'),
      targetArticleFound: false,
      targetLocaleMatched: false,
    };
  }

  if (link.targetType === 'platform' && link.platformKey) {
    return {
      isByArticleId: false,
      targetArticleId: null,
      resolvedPath: getLocalizedPagePath(locale, link.platformKey),
      targetArticleFound: false,
      targetLocaleMatched: false,
    };
  }

  return {
    isByArticleId: false,
    targetArticleId: null,
    resolvedPath: link.route || '',
    targetArticleFound: false,
    targetLocaleMatched: false,
  };
}

export interface BlogEditorSeoQualityReport {
  wordCount: number;
  bodyWordCount: number;
  wordsTarget: number;
  wordsOk: boolean;
  quickAnswerWords: number;
  quickAnswerOk: boolean;
  faqCount: number;
  faqValidCount: number;
  faqOk: boolean;
  hasPhoto: boolean;
  hasPhotoAltInLocale: boolean;
  photoOk: boolean;
  metaTitleLen: number;
  metaTitleOk: boolean;
  metaDescLen: number;
  metaDescOk: boolean;
  metaOk: boolean;
  passedCount: number;
  totalChecks: number;
}

/**
 * Evaluates informative, non-blocking SEO quality signals for the Blog editor top panel.
 */
export function evaluateBlogEditorSeoQuality(
  form: BlogFullEditorFormState
): BlogEditorSeoQualityReport {
  const parsed = parseRestrictedBlogMarkdown(form.bodyMarkdown || '');
  const bodyWordCount = parsed.wordCount || 0;
  const quickAnswerWords = countBlogWords(form.quickAnswer);
  const introWords = countBlogWords(form.introductionText);
  const takeawaysWords = countBlogWords(form.keyTakeawaysText);

  const filledFaq = form.faq.filter(
    (item) => item.question.trim().length > 0 && item.answer.trim().length > 0
  );
  const faqWords = filledFaq.reduce(
    (sum, item) => sum + countBlogWords(item.question) + countBlogWords(item.answer),
    0
  );
  const faqValidCount = filledFaq.filter((item) => {
    const wc = countBlogWords(item.answer);
    return wc >= 40 && wc <= 60;
  }).length;

  const wordCount =
    bodyWordCount + quickAnswerWords + introWords + takeawaysWords + faqWords;
  const wordsTarget = 1200;
  const wordsOk = wordCount >= wordsTarget;

  const quickAnswerOk = quickAnswerWords >= 40 && quickAnswerWords <= 60;
  const faqCount = filledFaq.length;
  const faqOk = faqCount >= 4 && faqCount <= 5 && faqValidCount === faqCount;

  const hasPhoto = Boolean(form.featuredPhoto?.src);
  const hasPhotoAltInLocale = Boolean(
    form.featuredPhoto?.src &&
      String(form.featuredPhoto.alt?.[form.locale] || '').trim().length > 0
  );
  const photoOk = hasPhoto && hasPhotoAltInLocale;

  const metaTitleLen = [...form.metaTitle.trim()].length;
  const metaTitleOk = metaTitleLen > 0 && metaTitleLen <= BLOG_META_TITLE_MAX_LENGTH;
  const metaDescLen = [...form.metaDescription.trim()].length;
  const metaDescOk =
    metaDescLen >= BLOG_META_DESCRIPTION_MIN_LENGTH &&
    metaDescLen <= BLOG_META_DESCRIPTION_MAX_LENGTH;
  const metaOk = metaTitleOk && metaDescOk;

  const passedCount = [wordsOk, quickAnswerOk, faqOk, photoOk, metaOk].filter(
    Boolean
  ).length;

  return {
    wordCount,
    bodyWordCount,
    wordsTarget,
    wordsOk,
    quickAnswerWords,
    quickAnswerOk,
    faqCount,
    faqValidCount,
    faqOk,
    hasPhoto,
    hasPhotoAltInLocale,
    photoOk,
    metaTitleLen,
    metaTitleOk,
    metaDescLen,
    metaDescOk,
    metaOk,
    passedCount,
    totalChecks: 5,
  };
}
